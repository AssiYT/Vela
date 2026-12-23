import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
import {runAgent} from '../server/agent.mjs'
import {requestedFix} from '../server/journey.mjs'

const prompt='Fix these function examples.\nTry: total.js\ntotal(5,2) -> 7\ntotal(-3,4) -> 1'
const root="import {sum} from './sum.js';export function total(a,b){return sum(a,b)}"
const wrong='export const sum=(a,b)=>a-b'
const plus={path:'sum.js',find:'a-b',replace:'a+b'}
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'vela-try-fn-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const put=(name,text)=>writeFileSync(join(dir,name),text)
  put('total.js',root)
  put('sum.js',wrong)
  put('other.js','export const hidden="PRIVATE"')
  const workspace=new Workspace(dir),ctl=new AbortController()
  workspace.stage('ideas.txt','Earlier notes')
  const events=[],messages=[]
  const run=({edits=[plus],response={edits,summary:'This model summary must not be trusted'},onInfer,stop='stop',...extra}={})=>
    runAgent({workspace,mode:'auto',model:'fixture',prompt,web:'on',check,signal:ctl.signal,
      history:[{role:'user',content:'other discussion'}],memory:[{text:'PRIVATE NOTE'}],emit:e=>events.push(e),
      infer:async(_model,input)=>{
        messages.push(input);onInfer?.()
        return {text:JSON.stringify(response),stats:{stop,output:18}}
      },...extra})
  return {run,events,messages,put,workspace,ctl}
}
test('repair uses a reproducible mismatch and stages only a verified exact change inside its graph',async t=>{
  const {run,events,messages,workspace}=setup(t)
  const result=await run()
  assert.match(result,/Staged a repair in sum\.js/)
  assert.doesNotMatch(result,/model summary/)
  assert.equal(messages.length,1)
  assert.deepEqual(messages[0].map(m=>m.role),['system','user'])
  const input=messages[0][1].content
  assert.ok(input.includes(root)&&input.includes(wrong)&&input.includes('expected 7, got 3'))
  assert.doesNotMatch(input,/PRIVATE|other discussion|Earlier notes/)
  const reports=events.filter(e=>e.name==='Examples')
  assert.deepEqual(reports.map(e=>e.status),['running','error','running','done'])
  assert.deepEqual(reports.at(-1).exampleFiles,['total.js','sum.js'])
  assert.equal(workspace.inspect('sum.js'),'export const sum=(a,b)=>a+b')
  assert.equal(workspace.inspect('ideas.txt'),'Earlier notes')
  assert.match(await run(),/already pass/)
  assert.equal(messages.length,1)
})

test('repair never asks for inference on ambiguous requests, unavailable cases, remote models or unsupported modes',async t=>{
  const {run,messages,put,workspace}=setup(t)
  assert.deepEqual(requestedFix(prompt),{file:'total.js',request:'total(5,2) -> 7\ntotal(-3,4) -> 1'})
  for(const options of [
    {mode:'fast'},{mode:'ask'},{model:'api:fixture'},{prompt:prompt.replace('total.js','missing.js')},
    {prompt:prompt.replace('total.js','../../bad.js')},{prompt:prompt.replace('-> 7','-> value')},
    {prompt:prompt+'\nthen install things'},{prompt:prompt.split('\n')[0]}
  ])await run(options)
  put('sum.js','export const sum=(a,b)=>Math.random()')
  await run()
  put('sum.js',wrong+'\n//'+'z'.repeat(18500))
  await run()
  assert.equal(messages.length,0)
  assert.equal(workspace.changes().length,1)
})

test('wrong, partial, off-scope, dependency-changing or invalid repairs leave the whole earlier draft alone',async t=>{
  const {run,workspace}=setup(t)
  const before=workspace.changes()
  for(const opts of [
    {edits:[{...plus,replace:'a*b'}]},
    {edits:[{...plus,replace:'7'}]},
    {edits:[{...plus,replace:'a('}]},
    {edits:[{path:'sum.js',content:'export const sum=(a,b)=>a+b'}]},
    {edits:[plus,{path:'other.js',find:'hidden',replace:'publicName'}]},
    {edits:[{path:'total.js',find:root,replace:'export const total=(a,b)=>a+b'}]},
    {edits:[{...plus,find:wrong,replace:"import './other.js';export const sum=(a,b)=>a+b"}]},
    {response:{edits:[plus],answer:'ok'}},{response:{open:'http://unused'}},{stop:'length'},
    {check:async()=>({ok:false,detail:'failed check'})}
  ]){
    const reply=await run(opts)
    assert.match(reply,/unchanged/)
    assert.deepEqual(workspace.changes(),before)
  }
})
test('only an observed mismatch allows a second attempt, starting from the original files',async t=>{
  const {run,workspace,events}=setup(t)
  const calls=[]
  const result=await run({infer:async(_model,input)=>{
    calls.push(input)
    const edit=calls.length===1?{...plus,replace:'a*b'}:plus
    return {text:JSON.stringify({edits:[edit]}),stats:{stop:'stop'}}
  }})
  assert.match(result,/Staged a repair/)
  assert.equal(calls.length,2)
  assert.equal(calls[0].length,2)
  assert.deepEqual(calls[1].slice(0,2),calls[0])
  assert.equal(calls[1][2].role,'assistant')
  assert.match(calls[1][3].content,/expected 7, got 10/)
  assert.equal(events.filter(x=>x.type==='usage').length,2)
  assert.equal(workspace.inspect('sum.js'),'export const sum=(a,b)=>a+b')
  const more=setup(t)
  const failed=await more.run({edits:[{...plus,replace:'a*b'}]})
  assert.match(failed,/unchanged/)
  assert.equal(more.messages.length,2)
  assert.equal(more.workspace.inspect('sum.js'),wrong)
  const invalid=setup(t)
  await invalid.run({response:{edits:[{path:'other.js',find:'hidden',replace:'visible'}]}})
  assert.equal(invalid.messages.length,1)
  assert.equal(invalid.workspace.changes().length,1)
})

test('a concurrent helper update or stop during validation prevents acceptance',async t=>{
  const {run,workspace,put,ctl}=setup(t)
  const changed=await run({onInfer:()=>put('sum.js',wrong+' + 0')})
  assert.match(changed,/file changed/)
  assert.equal(workspace.inspect('sum.js'),wrong+' + 0')
  put('sum.js',wrong)
  await assert.rejects(run({check:async()=>{ctl.abort();return {ok:true}}}),/abort/i)
  assert.equal(workspace.inspect('sum.js'),wrong)
  assert.equal(workspace.changes().length,1)
})

