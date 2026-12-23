import test from 'node:test'
import assert from 'node:assert/strict'
import {compare} from '../bench/endings.mjs'
import sample from '../docs/endings-05.json' with {type:'json'}
import throughput from '../docs/throughput-05.json' with {type:'json'}
import desktop from '../docs/desktop-05.json' with {type:'json'}
import {stats} from '../bench/portfolio.mjs'
import patch from '../docs/desktop-051.json' with {type:'json'}

test('the 0.5.1 engine comparison matches every response and includes retries and failed tasks',()=>{
  const rows=patch.flatMap(r=>r.rows)
  const project=r=>[r.seed,r.rows.map(x=>[x.task,x.passed,x.timings.map(t=>[t.hash,t.input,t.output])])]
  assert.deepEqual(patch.map(project),desktop.map(project))
  const totals=stats(rows)
  assert.deepEqual([totals.tasks,totals.passed,totals.calls,totals.tps],[84,62,91,206.29])
  let accepted=0,rounds=0
  for(const t of rows.flatMap(r=>r.timings)){
    assert.equal(t.decoded,t.output)
    assert.ok(t.drafted>=t.accepted)
    const n=Math.round((t.decoded-1)/t.perRound)
    assert.equal(n+t.accepted,t.decoded-1)
    accepted+=t.accepted
    rounds+=n
  }
  assert.deepEqual([rounds,accepted],[9178,41573])
  const elapsed=rows.reduce((sum,r)=>sum+r.ms,0)
  const cold=elapsed+patch.reduce((sum,r)=>sum+r.warmMs,0)
  assert.deepEqual([elapsed,cold],[292437,314063])
  const rate=ms=>(1000*(totals.steps+totals.calls)/ms).toFixed(2)
  assert.deepEqual([rate(elapsed),rate(cold)],['173.86','161.88'])
})

test('release engine preserves task scores and counts accepted tokens on short prompts',()=>{
  assert.deepEqual(desktop.map(r=>r.seed),throughput.map(r=>r.seed))
  const rows=desktop.flatMap(r=>r.rows),prior=throughput.flatMap(r=>r.rows)
  const totals=stats(rows)
  assert.deepEqual([totals.tasks,totals.passed,totals.calls,totals.tps],[84,62,91,206.56])
  assert.deepEqual(rows.map(r=>[r.task,r.passed]),prior.map(r=>[r.task,r.passed]))
  const hashes=r=>r.timings.map(t=>t.hash).join()
  assert.equal(rows.filter((r,i)=>hashes(r)===hashes(prior[i])).length,80)
  let rounds=0,accepted=0
  for(const t of rows.flatMap(r=>r.timings)){
    assert.ok(t.input<1536&&t.drafted>=t.accepted)
    assert.equal(t.decoded,t.output)
    const n=Math.round((t.decoded-1)/t.perRound)
    assert.equal(n+t.accepted,t.decoded-1)
    rounds+=n
    accepted+=t.accepted
  }
  assert.deepEqual([rounds,accepted],[9173,41578])
  assert.equal((1000*(totals.steps+totals.calls)/rows.reduce((s,t)=>s+t.ms,0)).toFixed(2),'178.66')
})

test('desktop throughput counts committed tokens and retains the original task grades',()=>{
  const rows=throughput.flatMap(run=>run.rows)
  const times=rows.flatMap(r=>r.timings)
  let rounds=0,accepted=0,drafted=0
  for(const t of times){
    assert.equal(t.decoded,t.output)
    assert.ok(t.drafted>=t.accepted)
    const n=Math.round((t.decoded-1)/t.perRound)
    assert.equal(n+t.accepted,t.decoded-1)
    rounds+=n
    accepted+=t.accepted
    drafted+=t.drafted
  }
  assert.deepEqual([rounds,accepted,drafted],[9328,42659,69446])
  const totals=stats(rows)
  assert.deepEqual([totals.tasks,totals.passed,totals.calls,totals.tps],[84,62,91,205.83])
  assert.ok(rows.every(r=>r.passed===r.priorPass))
  assert.equal(rows.filter(r=>r.priorHashes.length===r.timings.length&&r.timings.every((t,i)=>t.hash===r.priorHashes[i])).length,67)
  const elapsed=rows.reduce((s,r)=>s+r.ms,0)
  const warmup=throughput.reduce((s,r)=>s+r.warmMs,0)
  const rate=ms=>(1000*(totals.steps+totals.calls)/ms).toFixed(2)
  assert.deepEqual([rate(elapsed),rate(elapsed+warmup)],['185.10','173.69'])
})

test('recorded app edits and short replies agree with the reported timings and hashes',()=>{
  for(const [name,matched,before,after,median] of [['short',48,6133,5071,25.5],['pages',12,30509,30015,43.5],['portfolio',91,280417,278061,20]]){
    const series=sample[name]
    assert.deepEqual(series.map(x=>x.mode),['98304','98304+eos','98304+eos','98304'])
    assert.equal(new Set(series.map(x=>x.model)).size,1)
    const [a,b,c,d]=series
    const r=compare([a,d],[b,c])
    assert.deepEqual(r.mismatch,[])
    assert.deepEqual([r.matched,r.control.elapsedMs,r.trial.elapsedMs,r.medianSavedMs],[matched,before,after,median])
  }
})

const p='a'.repeat(64),h='b'.repeat(64)
const log=(opts={})=>[{rows:[{kind:'tool',seed:42,max:30,context:40960,engine:'flyx',depth:'adaptive',promptHash:p,hash:h,ms:90,firstMs:50,
  decoded:5,output:5,decodeTime:40,stop:'stop',...opts}]}]
test('completion rates exclude first tokens and separate time to first token',()=>{
  const results=compare(log(),log({ms:70,decodeTime:20}))
  assert.equal(results.matched,1)
  assert.equal(results.control.decodePerSecond,100)
  assert.equal(results.trial.decodePerSecond,200)
  assert.equal(results.trial.firstMs,50)
  assert.equal(results.elapsedReductionPercent,22.22)
})
test('unmatched input or incomplete timings invalidate the comparison',()=>{
  for(const opts of [{seed:9},{promptHash:h},{ms:10},{output:99},{stop:'timeout'}])
    assert.throws(()=>compare(log(),log(opts)))
  for(const opts of [{hash:p},{stop:'length'},{decoded:4,output:4}])
    assert.deepEqual(compare(log(),log(opts)).mismatch,[0])
})
