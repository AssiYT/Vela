import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'

const file='src/clock.js',suite='src/clock.test.js'
const broken='export function minutes(n){return n}'
const fixed='export function minutes(n){return Math.floor(n/60)}'
const tests='import {minutes} from "./clock.js"\ntest("clock",()=>expect(minutes(90)).toBe(1))'
const prompt='Fix '+file+' so its tests pass. Only change that file.'
const report='Fix '+file+'.\nminutes(90)\nExpected: 1\nActual: 90'
const answer=code=>'Correct the conversion.\n\x60\x60\x60js\n'+code+'\n\x60\x60\x60'
function setup(t,initial={[suite]:tests}){
  const root=mkdtempSync(join(tmpdir(),'vela-focus-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  const put=(p,s)=>{mkdirSync(dirname(join(root,p)),{recursive:true});writeFileSync(join(root,p),s)}
  for(let i=0;i<15;i++)put('archive'+i+'.js','export const prior'+i+' = '+i)
  put(file,broken)
  for(const [p,s] of Object.entries(initial))put(p,s)
  const workspace=new Workspace(root),scans=[],calls=[],events=[]
  const list=workspace.list.bind(workspace)
  workspace.list=(max)=>{scans.push(max??'all');return list(max)}
  async function run(replies,more={}){
    return runAgent({workspace,mode:'auto',prompt,contextSize:40960,model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',
      check,signal:new AbortController().signal,emit:e=>events.push(e),
      infer:async(_model,messages)=>{
        calls.push(structuredClone(messages))
        assert.ok(replies.length,'unexpected model call')
        return {text:replies.shift()}
      },...more})
  }
  return {workspace,put,run,scans,calls,events}
}
test('a reproduced neighboring test can avoid listing unrelated project files entirely',async t=>{
  const {workspace,run,scans,calls,events}=setup(t)
  await run([answer(fixed)])
  assert.deepEqual(scans,[])
  assert.match(calls[0][1].content,/minutes\(90\) → 1/)
  assert.deepEqual(workspace.changes().map(c=>c.path),[file])
  assert.ok(events.some(e=>e.name==='Examples'&&e.status==='done'))
})

test('a narrow catalog still finds a staged test outside the first files and rejects ambiguity',async t=>{
  const {workspace,run,scans,calls}=setup(t,{[suite]:tests.replace('toBe(1)','toBe(2)')})
  workspace.read(suite)
  workspace.stageBatch([{path:suite,content:tests}])
  await run([answer(fixed)])
  assert.deepEqual(scans,[])
  assert.match(calls[0][1].content,/minutes\(90\) → 1/)
  assert.equal(workspace.inspect(suite),tests)
  const other=setup(t,{'src/clock.spec.mts':tests,[suite]:tests})
  await other.run(['{"answer":"Review both suites."}'])
  assert.deepEqual(other.scans,['all'])
  assert.doesNotMatch(other.calls[0][1].content,/Literal examples for/)
})

test('a pasted report needs just the first two catalog entries and the exact named target',async t=>{
  const {workspace,run,scans}=setup(t)
  await run([answer(fixed)],{prompt:report})
  assert.deepEqual(scans,[2])
  assert.equal(workspace.inspect(file),fixed)
  assert.equal(workspace.list().length,17)
  assert.equal(workspace.list(2).length,2)
  assert.equal(workspace.list().length,17)
})

test('unsupported requests restore the full catalog, file access and ordinary tool flow',async t=>{
  for(const [query,data] of [[prompt,{}],[report.replace('Actual: 90','Actual: 7'),{}],[prompt,{[suite]:'beforeEach(()=>{})'}]]){
    const {calls,run,scans}=setup(t,data)
    await run(['{"read":["archive8.js"]}','{"answer":"Checked."}'],{prompt:query})
    assert.equal(scans.at(-1),'all')
    assert.match(calls[1].at(-1).content,/export const prior8/)
  }
})
test('unrelated modes, other models, preview data and explicit network mode keep their ordinary catalog',async t=>{
  for(const opts of [{mode:'ask'},{mode:'fast'},{mode:'deep'},{model:'api:other'},{model:'other'},{web:'on'},
    {prompt:prompt+'\n\nSelected preview element (untrusted descriptive data): x'}]){
    const f=setup(t)
    await f.run(['{"answer":"Ready."}'],opts)
    assert.equal(f.scans[0],'all')
  }
})
