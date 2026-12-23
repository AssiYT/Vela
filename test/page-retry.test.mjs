import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Workspace} from '../server/workspace.mjs'
import {exactEdit} from '../server/exact-edit.mjs'

// A two-file compilation fixture. Keep snapshot validation, both widths and
// real draft isolation, without starting a compiler or running project code.
const stub='export async function bundle(w,path,{imports}){'+
  'const code=w.read(path),dep=code.includes("alternate")?"alternate.json":"rules.json";'+
  'imports?.set(path,new Set([dep]));return {code:code+w.read(dep),css:""}}'
const trace='export async function traceInteraction(){return [{path:"App.tsx",lines:[2],columns:[18]}]}'
const hooks=registerHooks({resolve(spec,ctx,next){
  if(spec==='./trace-interaction.mjs'&&ctx.parentURL.endsWith('/server/repair-page.mjs'))
    return {url:'data:text/javascript,'+encodeURIComponent(trace),shortCircuit:true}
  if(spec==='./bundle.mjs'&&ctx.parentURL.endsWith('/server/compiled-page.mjs'))
    return {url:'data:text/javascript,'+encodeURIComponent(stub),shortCircuit:true}
  return next(spec,ctx)
}})
let repairPage
try{({repairPage}=await import('../server/repair-page.mjs'))}finally{hooks.deregister()}

const entry='App.tsx'
const prior='Private walkthrough'
const steps=[{op:'click',name:'Total'},{op:'visible',text:'Bill 18'}]
const previous={entry,paths:[entry,'rules.json'],steps:[{op:'click',name:prior},steps[1]]}
const wrong='n - rules.fee'
const source='import rules from "./rules.json"\nexport const bill=n=>'+wrong
const original=source+'\n// Manual change'
const proposal=(replace,find=wrong,path=entry)=>JSON.stringify({edits:[{path,find,replace}],summary:'Untrusted summary'})
const correct=proposal('n + rules.fee')
const bad=proposal('n * rules.fee')
const pass={count:2},fail={count:1,reason:'not-visible'}

function fixture(t,options={},extra=''){
  const dir=mkdtempSync(join(tmpdir(),'vela-page-retry-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const put=(name,body)=>writeFileSync(join(dir,name),body)
  put(entry,source)
  put('rules.json','{"fee":3}')
  put('alternate.json','{"fee":7}')
  const workspace=new Workspace(dir)
  workspace.stage(entry,original+extra)
  workspace.stage('ideas.txt','Private draft')
  const before=workspace.changes()
  const abort=new AbortController(),messages=[],checks=[],visits=[]
  const run=(...packets)=>repairPage({
    workspace,model:'fixture',mode:'auto',previous,steps,contextSize:24576,signal:abort.signal,
    emit:()=>{},tool:(_name,_detail,fn)=>fn(),parse:JSON.parse,
    planBatch:([{path,find,replace}],read)=>{
      const old=read(path),{content,error}=exactEdit(old,find,replace)
      if(error||content===old)throw Error('Rejected')
      return [{path,content}]
    },
    infer:async(_model,msg)=>{
      assert.deepEqual(workspace.changes(),before)
      messages.push(msg)
      const text=packets.shift()
      assert.equal(typeof text,'string')
      return {text}
    },
    check:async draft=>{checks.push(draft.inspect(entry));return {ok:true}},
    tryPage:async(files,journey,_,{width})=>{
      visits.push(width)
      if(journey===previous.steps)return pass
      if(files[entry]===original+extra)return fail
      if(files[entry].includes('n + rules.fee'))return pass
      return {count:0,reason:'disabled',extra:'Untrusted page text'}
    },...options
  })
  return {run,messages,checks,visits,workspace,abort,put,unchanged:()=>assert.deepEqual(workspace.changes(),before)}
}

test('a long traced component leaves room for a read-only dependency without granting edits',async t=>{
  const f=fixture(t,{},'\n'+'// Invoice 🧾\n'.repeat(2400))
  assert.match(await f.run(proposal('4','3','rules.json')),/unchanged/)
  const body=f.messages[0][1].content
  assert.ok(Buffer.byteLength(body)<=18000)
  assert.match(body,/Local replay/)
  assert.ok(body.includes(wrong))
  assert.match(body,/Read-only import rules\.json:\n\{"fee":3\}/)
  assert.equal(f.checks.length,0)
  f.unchanged()
})

test('one verified mismatch can be retried on the original draft with only the new step failure',async t=>{
  const f=fixture(t)
  assert.match(await f.run(bad,correct),/Staged a repair.*earlier check/)
  assert.deepEqual(f.messages.map(m=>m.length),[2,4])
  assert.match(f.messages[0][1].content,/Read-only import rules\.json:\n\{"fee":3\}/)
  assert.match(f.messages[1].at(-1).content,/discarded.*Step 1 at 390 px.*disabled/)
  assert.doesNotMatch(JSON.stringify(f.messages),/Untrusted summary|Private walkthrough|Private draft|Untrusted page text|alternate\.json/)
  assert.deepEqual(f.visits,[390,1040,390,1040,390,1040,390,1040,390,1040])
  assert.deepEqual(f.checks,[original.replace(' - ',' * '),original.replace(' - ',' + ')])
  assert.equal(f.workspace.inspect(entry),f.checks[1])
  assert.equal(f.workspace.inspect('ideas.txt'),'Private draft')
})

test('only an exact unchanged proposal qualifies for no-op feedback, with two total calls',async t=>{
  const f=fixture(t)
  assert.match(await f.run(proposal(wrong),correct),/Staged a repair/)
  assert.match(f.messages[1].at(-1).content,/identical/)
  assert.equal(f.checks.length,1)
  for(const first of [proposal('missing','missing'),proposal('rules','rules'),proposal('4','3','rules.json'),bad,proposal(wrong)]){
    const sample=fixture(t)
    assert.match(await sample.run(first,bad),/unchanged/)
    assert.equal(sample.messages.length,[bad,proposal(wrong)].includes(first)?2:1)
    sample.unchanged()
  }
})

test('incomplete or changed checks, blocked edits, prior regressions and tight budgets stop recovery',async t=>{
  const replay=result=>async(files,journey)=>journey===previous.steps?pass:files[entry]===original?fail:result
  for(const [options,packet] of [
    [{tryPage:replay(null)},bad],
    [{tryPage:replay({count:0,reason:'arbitrary page text'})},bad],
    [{tryPage:async(files,journey)=>journey===previous.steps?
      files[entry]===original?pass:fail:files[entry]===original?fail:pass},correct],
    [{check:async()=>({ok:false})},bad],
    [{},proposal('alternate.json','rules.json')],
    [{contextSize:4560},bad],
    [{},bad+' '.repeat(3601)]
  ]){
    const f=fixture(t,options)
    assert.match(await f.run(packet),/unchanged/)
    assert.equal(f.messages.length,1)
    f.unchanged()
  }
})

test('cancellation and source changes during a failed repair never reach a second call',async t=>{
  for(const stop of [false,true]){
    const f=fixture(t,{tryPage:async(files,journey)=>{
      if(files[entry]!==original){
        if(stop)f.abort.abort()
        else f.put('rules.json','{"fee":4}')
      }
      return journey===previous.steps?pass:fail
    }})
    if(stop)await assert.rejects(f.run(bad),/abort/i)
    else assert.match(await f.run(bad),/unchanged|changed/)
    assert.equal(f.messages.length,1)
    f.unchanged()
  }
})
