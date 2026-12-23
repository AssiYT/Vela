import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Workspace} from '../server/workspace.mjs'
import {exactEdit} from '../server/exact-edit.mjs'

// For these JS fixtures, provide static import metadata without launching
// a build process. Keep the actual graph lock, QuickJS and draft machinery.
const compiler='import {parse} from '+JSON.stringify(import.meta.resolve('acorn'))+
  ';export async function build({stdin}){if(stdin.loader!=="js")throw Error();'+
  'const body=parse(stdin.contents,{sourceType:"module",ecmaVersion:"latest"}).body;'+
  'const imports=body.filter(n=>n.source).map(n=>({kind:"import-statement",path:n.source.value}));'+
  'return {warnings:[],outputFiles:[{}],metafile:{outputs:{out:{imports}}}}}'
const hooks=registerHooks({resolve(spec,ctx,next){
  if(spec==='esbuild'&&ctx.parentURL.endsWith('/server/example-graph.mjs'))
    return {url:'data:text/javascript,'+encodeURIComponent(compiler),shortCircuit:true}
  return next(spec,ctx)
}})
let repairExamples,runLocalExamples
try{
  repairExamples=(await import('../server/repair-examples.mjs')).repairExamples
  runLocalExamples=(await import('../server/request-examples.mjs')).runLocalExamples
}finally{hooks.deregister()}

const file='ledger.js'
const credit='export const credit=(n,amount)=>n-amount'
const debit='export function debit(n,cost){return n+cost}'
const ledger='export function balance(op,n,m){return op==="in"?credit(n,m):op==="out"?debit(n,m):n}'
const local=[credit,debit,ledger].join('\n')
const split={
  [file]:'import {credit} from "./credit.js"\nimport {debit} from "./debit.js"\n'+ledger,
  'credit.js':credit,'debit.js':debit
}
const first={path:file,find:'n-amount',replace:'n+amount'}
const second={path:file,find:'n+cost',replace:'n-cost'}
const request='balance("in",10,2) -> 12\nbalance("out",10,2) -> 8'
const guard='\nbalance("hold",10,2) -> 10'

function planBatch(edits,read){
  const plan=new Map()
  for(const {path,find,replace} of edits){
    const original=plan.get(path)??read(path)
    const {content,error}=exactEdit(original,find,replace)
    if(error||content===original)throw Error('Rejected')
    plan.set(path,content)
  }
  return [...plan].map(([path,content])=>({path,content}))
}

function fixture(t,source=local,examples=request){
  const dir=mkdtempSync(join(tmpdir(),'vela-combine-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const put=(p,body)=>writeFileSync(join(dir,p),body)
  const files=typeof source==='string'?{[file]:source}:source
  for(const [path,text] of Object.entries(files))put(path,text)
  put('other.js','export const hidden="out of scope"')
  const workspace=new Workspace(dir),abort=new AbortController()
  workspace.stage('ideas.txt','Private draft')
  workspace.stage(file,files[file]+'\n// Manual note')
  const previous=workspace.changes()
  const messages=[],events=[],checks=[]
  const run=(packets=[first,second],validate)=>repairExamples({
    workspace,trial:{file,request:examples},model:'fixture',mode:'auto',contextSize:24576,
    signal:abort.signal,emit:()=>{},parse:JSON.parse,planBatch,
    tool:async(name,detail,fn)=>{events.push(name);return fn()},
    infer:async(_model,msg)=>{
      assert.deepEqual(workspace.changes(),previous)
      const packet=packets[messages.length]
      messages.push(msg)
      assert.ok(packet&&messages.length<=2)
      return {text:JSON.stringify({edits:Array.isArray(packet)?packet:[packet]})}
    },
    check:async(draft,touched)=>{
      assert.deepEqual(workspace.changes(),previous)
      checks.push([...touched])
      return validate?validate(draft):{ok:true}
    }
  })
  return {run,workspace,abort,put,messages,events,checks,unchanged:()=>assert.deepEqual(workspace.changes(),previous),
    disk:()=>readFileSync(join(dir,file),'utf8')}
}

test('two independently useful body edits pass together on an isolated draft, including omitted failures',async t=>{
  const examples=request+'\nbalance("out",4,9) -> -5\nbalance("in",-1,7) -> 6'+guard
  const f=fixture(t,local,examples)
  assert.match(await f.run(),/Staged a repair.*5 requested examples passed.*Review/)
  assert.deepEqual(f.messages.map(m=>m.length),[2,4])
  assert.doesNotMatch(JSON.stringify(f.messages),/Private draft|out of scope/)
  assert.deepEqual(f.checks,[[file]])
  assert.equal(f.disk(),local)
  assert.equal(f.workspace.inspect(file),local.replace('n-amount','n+amount').replace('n+cost','n-cost')+'\n// Manual note')
  assert.equal(f.workspace.inspect('ideas.txt'),'Private draft')
  const extra={file,request:'balance("out",31,18) -> 13\nbalance("in",7,20) -> 27'}
  assert.equal((await runLocalExamples(f.workspace,extra,f.abort.signal)).ok,true)
})

const across=[{...second,path:'debit.js'},{...first,path:'credit.js'}]
test('a complete first or second proposal still stops immediately after verification',async t=>{
  for(const packets of [[[first,second]],[first,[first,second]]]){
    const f=fixture(t)
    const reply=await f.run(packets)
    assert.match(reply,/Staged a repair/)
    assert.doesNotMatch(reply,/two edits together/)
    assert.equal(f.messages.length,packets.length)
    assert.equal(f.events.filter(e=>e==='Edit').length,packets.length)
    assert.deepEqual(f.checks,[[file]])
  }
})

test('disjoint helpers can live in separate modules of the original graph',async t=>{
  const f=fixture(t,split,request+guard)
  assert.match(await f.run(across),/Staged a repair in debit\.js, credit\.js.*3 files/)
  assert.deepEqual(f.checks,[['debit.js','credit.js']])
  assert.equal(f.workspace.inspect(file),split[file]+'\n// Manual note')
  assert.equal(f.messages.length,2)
})

test('incomplete coverage, regressions, ambiguous or nonlocal edits cannot be combined',async t=>{
  const direct='export function balance(op,n,m){return op==="in"?n-m:n+m}'
  const cases=[
    [direct,request,[{path:file,find:'n-m',replace:'m+n'},{path:file,find:'n+m',replace:'n-m'}]],
    [local,request+'\nbalance("hold",10,2) -> 8'],
    [local.replace('n-amount','amount<0?n:n-amount'),request+'\nbalance("in",10,-2) -> 10',
      [{...first,find:'amount<0?n:n-amount'},second]],
    [local,request,[[first,{path:file,find:'Manual note',replace:'Unrelated'}],second]],
    [local,request,[first,{...second,path:'other.js'}]],
    [local,request,[first,{path:file,find:debit,replace:'import "./other.js"\n'+debit.replace('n+cost','n-cost')}]],
    [local,request,[{...first,find:credit,replace:credit.replace('n-amount','n+amount')},second]],
    [local.replaceAll('cost','amount'),request,[first,{...second,find:'n+amount',replace:'n-amount'}]]
  ]
  for(const [source,examples,edits] of cases){
    const f=fixture(t,source,examples)
    assert.match(await f.run(edits),/unchanged/)
    assert.ok(f.events.filter(e=>e==='Edit').length<=2)
    assert.equal(f.checks.length,0)
    f.unchanged()
  }
})

test('two individually safe changes can interact and must pass the full request together',async t=>{
  const f=fixture(t,local.replace(':n}',':credit(n,m)>debit(n,m)}'),request+'\nbalance("compare",10,2) -> false')
  assert.match(await f.run(),/expected false, got true.*unchanged/)
  assert.equal(f.events.filter(e=>e==='Edit').length,3)
  assert.equal(f.checks.length,0)
  f.unchanged()
})

test('project rejection, stale inputs and cancellation block the verified pair',async t=>{
  for(const cause of ['rejected','stale','cancelled']){
    const f=fixture(t,split)
    const answer=f.run(across,()=>{
      if(cause==='stale')f.put('credit.js',credit+'\n// External update')
      if(cause==='cancelled')f.abort.abort()
      return {ok:cause!=='rejected',detail:'Project rejected the edit'}
    })
    if(cause==='cancelled')await assert.rejects(answer,/abort/i)
    else assert.match(await answer,/unchanged|changed/)
    assert.equal(f.checks.length,1)
    f.unchanged()
  }
})
