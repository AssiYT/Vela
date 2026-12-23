import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {apps as a} from '../bench/apps.mjs'
import {apps as b} from '../bench/apps-more.mjs'
import {apps as blind} from '../bench/apps-holdout.mjs'
import sample from '../docs/apps-05.json' with {type:'json'}

test('paired app results use the same first drafts and require both independent viewport checks',()=>{
  const keys=new Set()
  const sha=s=>createHash('sha256').update(s).digest('hex')
  for(const r of sample){
    assert.ok([42,733].includes(r.seed))
    const entry={a,b,blind}[r.suite].find(t=>t.task===r.task)
    assert.equal(r.prompt,sha(entry.prompt))
    keys.add(r.seed+'-'+r.prompt)
    assert.equal(r.before.first,r.after.first)
    assert.match(r.after.first,/^[0-9a-f]{64}$/)
    for(const run of [r.before,r.after]){
      assert.deepEqual(run.grades.map(g=>g[0]),[390,1040])
      for(const [,count,total,outcome] of run.grades){
        assert.equal(total,entry.steps.length)
        assert.ok(count>=0&&count<=total)
        assert.equal(count===total,outcome==='pass')
      }
    }
  }
  assert.equal(keys.size,40)
  assert.equal(sample.length,40)
  const passed=run=>run.grades.every(g=>g[3]==='pass')
  const count=fn=>sample.filter(fn).length
  assert.equal(count(r=>passed(r.before)),30)
  assert.equal(count(r=>passed(r.after)),34)
  assert.equal(count(r=>passed(r.before)&&!passed(r.after)),0)
  assert.equal(count(r=>r.planned),38)
  assert.equal(count(r=>r.attempts.length),28)
  assert.equal(count(r=>r.attempts.length===2),5)
  assert.equal(count(r=>r.attempts.length===2&&r.replayed&&passed(r.after)),4)
  assert.equal(count(r=>r.replayed),25)
  assert.equal(count(r=>r.replayed&&!passed(r.after)),1)
  assert.deepEqual(['before','after'].map(key=>sample.reduce((s,r)=>s+r[key].ms,0)),[432320,510780])
})

