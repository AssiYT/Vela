import test from 'node:test'
import assert from 'node:assert/strict'
import { compare } from '../bench/compare.mjs'
import { projects } from '../bench/projects.mjs'
import { tasks as extra } from '../bench/holdout.mjs'
import { tasks as fair } from '../bench/interface-fair.mjs'
import { tasks as create } from '../bench/create.mjs'

const call=(index=0)=>({
  engine:'tuned',context:40960,depth:5,input:610+index,output:11,decoded:11,
  decodeTime:100,firstMs:15,ms:130,hash:'a'.repeat(64),tps:9999,drafted:400
})
function trio() {
  return Object.entries({small:[...projects,...extra],fair,create}).map(([suite,entries],i)=>({
    model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',seed:271,suite,contextSize:40960,depths:[5],
    env:i?{}:{VELA_CONTRACT:'1'},
    runs:[{depth:5,warm:{...call(),loadMs:5000+i*300,ms:7000},rows:entries.map(({task},j)=>({
      task,passed:true,ms:200+j*20,calls:1,input:610+j,output:11,timings:[call(j)]
    }))}]
  }))
}
const first=group=>group[0].runs[0].rows[0]

test('the client clock and first-call cache are separate from engine speed',()=>{
  const g=trio()
  for(const file of g)for(const r of file.runs[0].rows)Object.assign(r.timings[0],{accepted:8,cached:0,loadMs:5})
  first(g).timings[0].cached=40
  const report=compare(g).profiles[0].overall
  assert.equal(report.decode.tokensPerSecond,100)
  assert.equal(report.client.afterFirstTokensPerSecond,90.909)
  assert.equal(report.client.afterFirstMs,2750)
  assert.deepEqual(report.firstCallReused,{tasks:1,tokens:40})
  assert.deepEqual(report.drafts,{accepted:200,proposed:10000})
})

test('weights every after-first decode step by elapsed time, excluding warm-up and keeping failed retries',()=>{
  const group=trio()
  const row=first(group)
  row.timings.push({...call(),output:21,decoded:21,decodeTime:500.5,ms:550})
  Object.assign(row,{ms:800,calls:2,input:1220,output:32,passed:false})
  const {profiles:[p]}=compare(group.reverse())
  assert.equal(p.overall.tasks,25)
  assert.equal(p.overall.passed,24)
  assert.deepEqual(p.loadMs,{min:5000,median:5300,max:5600})
  assert.deepEqual(p.overall.decode,{calls:26,tokens:270,ms:3000.5,tokensPerSecond:89.985})
  assert.deepEqual(p.overall.passingTasksDecode,{calls:24,tokens:240,ms:2400,tokensPerSecond:100})
  assert.deepEqual(p.overall.callTokensPerSecond,{min:39.96,median:100,max:100})
  assert.equal(p.suites.small.passed,12)
  assert.deepEqual(p.suites.create.taskMs,{min:200,median:250,max:300})
  assert.equal(p.overall.taskMs.max,800)
  assert.equal(p.overall.totalMs,7760)
  assert.equal(p.overall.msPerPass,323.333)
})

test('joins by task independently of file and row order, compares whole responses and highlights inconsistent grades',()=>{
  const a=trio(),b=trio()
  first(a).passed=false
  const [one,two,three]=b[0].runs[0].rows
  two.passed=false
  two.timings[0].hash='b'.repeat(64)
  three.timings.push(call())
  Object.assign(three,{input:three.input+610,output:22,ms:300,calls:2})
  b[0].runs[0].rows.reverse()
  const {profiles:[,p],promptEvidence}=compare([...a,...b.reverse()])
  assert.match(promptEvidence,/cannot prove/)
  assert.deepEqual(p.vsFirst.gained,[one.task])
  assert.deepEqual(p.vsFirst.lost,[two.task])
  assert.deepEqual(p.vsFirst.sameHashDifferentOutcome,[one.task])
  assert.deepEqual(p.vsFirst.differentResponses,[two.task,three.task])
  assert.equal(p.vsFirst.commonPasses,23)
  assert.equal(p.vsFirst.commonPassDecode.candidate.calls,24)
})

test('rejects partial, repeated or mislabeled suites, tasks and profiles',()=>{
  assert.throws(()=>compare([]))
  assert.throws(()=>compare(trio().slice(1)))
  for(const corrupt of [
    b=>b[1]=b[0],
    b=>b[1].suite='interface',
    b=>b[2].runs.push(b[2].runs[0]),
    b=>b[1].runs[0].rows.pop(),
    b=>first(b).task='unrelated',
    b=>first(b).task=b[0].runs[0].rows[1].task,
    b=>b[1].model='other.gguf',
    b=>b[1].runs[0].warm.engine='flyx',
    b=>b[1].runs[0].warm.loadMs=-3,
    b=>b[1].runs[0].depth=4,
    b=>b[0].contextSize=65536,
    b=>b.forEach(r=>r.seed=42),
    b=>b.forEach(r=>r.env.VELA_CONTRACT='0'),
    b=>{first(b).input++; first(b).timings[0].input++}
  ]){
    const b=trio()
    corrupt(b)
    assert.throws(()=>compare([...trio(),...b]),Error,String(corrupt))
  }
})

test('rejects incomplete or inconsistent telemetry without estimating missing decode rates',()=>{
  for(const patch of [
    {hash:null},{decoded:5},{decodeTime:null},{decodeTime:0},{decodeTime:Infinity},
    {firstMs:-3},{engine:'flyx'},{depth:1},{context:2048},{input:9}
  ]) {
    const group=trio()
    Object.assign(first(group).timings[0],patch)
    assert.throws(()=>compare(group))
  }
  const group=trio()
  first(group).calls=2
  assert.throws(()=>compare(group))
})

test('supports complete first-prompt hashes and refuses partial or mismatching evidence',()=>{
  const a=trio()
  first(a).timings[0].promptHash='b'.repeat(64)
  assert.throws(()=>compare(a),/coverage/)
  let id=0
  for(const r of a)for(const row of r.runs[0].rows)row.timings[0].promptHash=(++id).toString(16).padStart(64,'0')
  const b=structuredClone(a)
  assert.equal(compare([...a,...b]).profiles[1].firstPromptHashes,25)
  first(b).timings[0].promptHash='c'.repeat(64)
  assert.throws(()=>compare([...a,...b]),/prompt/)
  first(b).timings[0].promptHash=b[0].runs[0].rows[1].timings[0].promptHash
  assert.throws(()=>compare(b),/Duplicate prompt/)
})

test('zero passes and first-token-only calls return null for undefined rates',()=>{
  const group=trio()
  for(const r of group)for(const row of r.runs[0].rows) {
    Object.assign(row,{passed:false,output:1})
    Object.assign(row.timings[0],{output:1,decoded:1,decodeTime:0})
  }
  const {profiles:[{overall}]}=compare(group)
  assert.equal(overall.decode.tokensPerSecond,null)
  assert.equal(overall.msPerPass,null)
  assert.equal(overall.passingTasksDecode.tokensPerSecond,null)
})

