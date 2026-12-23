import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {tasks,reference} from '../bench/js-boundaries.mjs'
import {evaluate} from '../bench/projects.mjs'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
import data from '../docs/inference-054.json' with {type:'json'}

const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const stats=rows=>[rows.filter(r=>r.passed).length,rows.reduce((n,r)=>n+r.ms,0)]
const rows=(corpus,web,arm)=>data.sessions.filter(r=>r.corpus===corpus&&r.web===web&&r.arm===arm).flatMap(r=>r.rows)
const comparisons=[
  ['portfolio','off',[42,733],42,{normal:[62,277711],lean:[60,227532],blocks:[58,320753],plan:[56,295841]}],
  ['fresh18','off',[181,759],30,{normal:[46,112002],system:[47,103036]}],
  ['fresh18','auto',[181,759],30,{normal:[44,121695],system:[46,109091],note:[48,123490]}],
  ['js19','off',[101,829],16,{normal:[24,34243],system:[31,43909],note:[26,45210]}],
  ['js19','auto',[101,829],16,{normal:[26,40694],system:[28,44617],note:[26,41100]}]
]

test('release trials retain both seeds, including every failed attempt',()=>{
  assert.equal(data.sessions.length,30)
  assert.equal(data.digest,'bd3cbd7dc0113edf18ee63e4436ef3a203529314d8ea7781bbe0ff753efed054')
  for(const [corpus,web,seeds,count,arms] of comparisons){
    const base=rows(corpus,web,'normal')
    const fixture=data.sessions.find(r=>r.corpus===corpus).fixture
    for(const [arm,expected] of Object.entries(arms)){
      const runs=data.sessions.filter(r=>r.corpus===corpus&&r.web===web&&r.arm===arm)
      assert.deepEqual(runs.map(r=>r.seed),seeds)
      assert.ok(runs.every(r=>r.rows.length===count&&r.fixture===fixture&&r.loadMs>0))
      const results=runs.flatMap(r=>r.rows)
      assert.deepEqual(stats(results),expected)
      results.forEach((r,i)=>{
        assert.equal(r.task,base[i].task)
        assert.ok(r.ms>0&&typeof r.passed==='boolean'&&r.timings.length>0)
        if(arm==='system'||arm==='note')assert.equal(!!r.topic,r.timings[0].promptHash!==base[i].timings[0].promptHash)
        for(const t of r.timings){
          assert.match(t.hash,/^[0-9a-f]{64}$/)
          assert.match(t.promptHash,/^[0-9a-f]{64}$/)
          assert.ok(t.firstMs>=0&&t.decoded>0&&t.decodeTime>0&&t.cached>=0)
        }
      })
    }
  }
})

test('16 boundary tasks fail on the originals, pass on the references and regrade all 192 archived drafts',async()=>{
  assert.equal(tasks.length,16)
  assert.equal(reference.size,16)
  assert.equal(sha(tasks),'e49d191efc415c463651f05858d439643d9f476a57ce0891dfaebc9dd222b766')
  const grade=async stage=>evaluate({tasks,Workspace,check,runAgent:async({workspace,prompt})=>{
    const i=tasks.findIndex(t=>t.prompt===prompt)
    for(const [path,body] of stage(i))workspace.stage(path,body)
  }})
  const base=await grade(i=>Object.entries(tasks[i].files).map(([name,s])=>[name,s+'\n']))
  assert.ok(base.every(r=>!r.passed&&/^case \d+$/.test(r.detail)))
  const correct=await grade(i=>Object.entries(reference.get(tasks[i].task)))
  assert.ok(correct.every(r=>r.passed))
  assert.equal(correct.reduce((n,r)=>n+parseInt(r.detail),0),68)
  for(const session of data.sessions.filter(r=>r.corpus==='js19')){
    assert.equal(session.fixture,sha(tasks))
    session.rows.forEach((r,i)=>{
      assert.equal(r.task,tasks[i].task)
      assert.equal(sha(r.stage),r.draftHash)
      for(const [path] of r.stage)assert.ok(Object.hasOwn(tasks[i].files,path))
    })
    const actual=await grade(i=>session.rows[i].stage)
    assert.deepEqual(actual.map(r=>r.passed),session.rows.map(r=>r.passed))
  }
})

