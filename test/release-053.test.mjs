import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as file} from 'node:fs'
import {createHash} from 'node:crypto'
import data from '../docs/inference-053.json' with {type:'json'}

const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0)
const calls=rows=>rows.flatMap(r=>r.timings)
const paired=rows=>rows.map(r=>[r.task??r.index,r.passed,r.draftHash,r.timings.map(t=>[t.promptHash,t.hash,t.decoded])])
const portfolio=arm=>{
  const sessions=data.portfolio.filter(s=>s.arm===arm)
  assert.deepEqual(sessions.map(s=>s.seed),[42,733])
  assert.ok(sessions.every(s=>s.rows.length===42&&s.loadMs>0))
  return sessions.flatMap(s=>s.rows)
}
function stats(rows){
  const t=calls(rows)
  for(const x of t){
    assert.match(x.hash,/^[a-f0-9]{64}$/)
    assert.match(x.promptHash,/^[a-f0-9]{64}$/)
    assert.ok(x.firstMs>=0&&x.decoded>0&&x.decodeTime>0&&x.cached>=0)
  }
  const tokens=sum(t,'decoded')-t.length
  return [rows.filter(x=>x.passed).length,t.length,tokens,+((tokens*1000)/sum(t,'decodeTime')).toFixed(2),sum(rows,'ms')]
}

test('the 0.5.3 slot patch and the recorded control use the documented GPU builds',()=>{
  const digest=name=>createHash('sha256').update(file(new URL('../engine-lab/'+name,import.meta.url))).digest('hex')
  assert.equal(digest('prefill-slots.patch'),'7629d23f90f37e2567f585496a1a97a429e94153d7ca620c1f31de322e22f86f')
  assert.deepEqual(data.engines,{old:'8836623f81af244608e2e07c1f983977e203e5eb3ba210797da2ab0bcd8235b9',new:'bd3cbd7dc0113edf18ee63e4436ef3a203529314d8ea7781bbe0ff753efed054'})
  assert.equal(data.context,40960)
})

test('placement leaves paired prompts, completions, cache counts and grades identical',()=>{
  const control=portfolio('control'),next=portfolio('placement'),release=portfolio('release')
  assert.deepEqual(stats(control),[62,91,51070,206.60,308766])
  assert.deepEqual(stats(next),[62,91,51070,205.04,280257])
  assert.deepEqual(stats(release),[62,91,51070,205.78,279756])
  assert.deepEqual([control,next,release].map(rows=>Math.round(sum(calls(rows),'prefillMs'))),[58858,28468,28817])
  for(const rows of [next,release]){
    assert.deepEqual(paired(rows),paired(control))
    assert.deepEqual(calls(rows).map(t=>t.cached),calls(control).map(t=>t.cached))
  }
})

test('compare local stacks only on the same initial requests and count both wins and losses',()=>{
  const base=portfolio('release'),ig=portfolio('ignis'),lower=portfolio('matchedK')
  const first=rows=>rows.map(r=>[r.task,r.timings[0].promptHash])
  assert.deepEqual(first(ig),first(base))
  assert.deepEqual(first(lower),first(base))
  assert.deepEqual(stats(ig),[45,97,45004,194.87,258134])
  assert.deepEqual(stats(lower),[62,91,51070,206.04,279435])
  assert.equal(ig.filter((r,i)=>r.passed&&!base[i].passed).length,4)
  assert.equal(ig.filter((r,i)=>!r.passed&&base[i].passed).length,21)
})

test('multi-turn runs preserve all recorded prompts, outputs, staged projects and grades',()=>{
  assert.equal(data.sessions.length,8)
  for(const [study,n,order,totals] of [
    ['original',20,'onno',[80474,74462]],
    ['varied',22,'noon',[80060,72169]]
  ]){
    const runs=data.sessions.filter(s=>s.study===study)
    assert.equal(runs.map(s=>s.arm[0]).join(''),order)
    for(const run of runs){
      assert.equal(run.seed,733)
      assert.equal(run.rows.length,n)
      assert.ok(run.rows.every(x=>x.passed&&x.timings.length===1))
      assert.deepEqual(paired(run.rows),paired(runs[0].rows))
    }
    assert.deepEqual(['old','new'].map(arm=>Math.round(sum(runs.filter(s=>s.arm===arm).flatMap(s=>s.rows),'agentMs'))),totals)
  }
})

