import test from 'node:test'
import assert from 'node:assert/strict'
import data from '../docs/inference-052.json' with {type:'json'}
import baseline from '../docs/desktop-051.json' with {type:'json'}

function summarize(rows) {
  const calls=rows.flatMap(r=>r.timings)
  for(const t of calls) {
    for(const key of ['promptHash','hash'])assert.match(t[key],/^[a-f0-9]{64}$/)
    assert.ok(t.decoded>1&&t.decodeTime>0&&t.prefillMs>=0&&t.cached>=0)
  }
  const tokens=calls.reduce((n,t)=>n+t.decoded-1,0)
  return [rows.filter(r=>r.passed).length,calls.length,rows.reduce((n,r)=>n+r.ms,0),
    Math.round(1000*tokens/calls.reduce((n,t)=>n+t.decodeTime,0))]
}
const hashes=r=>r.timings.map(t=>t.hash).join()
const pair=r=>[r.task,r.timings[0].promptHash]
const select=(version,chunk)=>data.portfolio.filter(p=>p.version===version&&p.chunk===chunk).flatMap(p=>p.rows)

test('six trials use matching initial prompts across four draft and prompt settings',()=>{
  assert.equal(data.context,40960)
  assert.equal(data.six.length,4)
  assert.deepEqual(data.six.map(p=>[p.draft,p.chunk]),[['mtp','auto'],['mtp','192'],['mtp','224'],['dflash2','192']])
  for(const p of data.six){
    assert.equal(p.seed,42)
    assert.equal(new Set(p.rows.map(r=>r.task)).size,6)
    assert.deepEqual(p.rows.map(pair),data.six[0].rows.map(pair))
  }
  assert.deepEqual(data.six.map(p=>summarize(p.rows)),[[6,6,15675,208],[6,6,13178,211],[6,6,14603,211],[6,6,18706,139]])
})

test('the 192-token trial trades one gain for two losses on the held configuration',()=>{
  assert.equal(data.portfolio.length,6)
  for(const p of data.portfolio) {
    assert.equal(p.rows.length,42)
    const control=baseline.find(r=>r.seed===p.seed).rows
    assert.deepEqual(p.rows.map(r=>r.task),control.map(r=>r.task))
    if(p.version==='0.5.1'&&p.chunk==='auto')assert.deepEqual(p.rows.map(hashes),control.map(hashes))
  }
  const a=select('0.5.1','auto'), b=select('0.5.1',192)
  assert.deepEqual(b.map(pair),a.map(pair))
  assert.deepEqual(summarize(a),[62,91,292437,206])
  assert.deepEqual(summarize(b),[61,91,295225,207])
  assert.equal(b.filter((r,i)=>hashes(r)!==hashes(a[i])).length,32)
  assert.equal(b.filter((r,i)=>r.passed&&!a[i].passed).length,1)
  assert.equal(b.filter((r,i)=>!r.passed&&a[i].passed).length,2)
})

test('warm release candidate preserved all recorded pass and fail results',()=>{
  const a=select('0.5.1','auto'), b=select('0.5.2','auto')
  assert.deepEqual(b.map(pair),a.map(pair))
  assert.deepEqual(summarize(b),[62,91,311215,205])
  assert.deepEqual(b.map(r=>r.passed),a.map(r=>r.passed))
  assert.deepEqual(b.filter((r,i)=>hashes(r)!==hashes(a[i])).map(r=>r.task),['Canvas drag history','Canvas drag history'])
})

