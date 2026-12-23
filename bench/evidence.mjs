// Offline consistency check, with no network or model required.
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {compare} from './compare.mjs'
import {scorecard} from './scorecard.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../docs/'+name+'.json',import.meta.url)))
const suites=['small','fair','create']
const group=name=>suites.map(s=>read('v3-'+name+'-'+s))
const [plain,fast,tuned]=['plain','flyx','tuned'].map(group)
assert.deepEqual(scorecard(),JSON.parse(readFileSync(new URL('../ui/results.json',import.meta.url))))
const runs=compare([...plain,...fast,...tuned])
const [control,current,other]=runs.profiles
assert.equal(current.vsFirst.identicalResponseSequences,25)
assert.equal(control.overall.drafts.proposed,0)
assert.deepEqual(current.vsFirst.gained,[])
assert.deepEqual(current.vsFirst.lost,[])
assert.equal(current.firstPromptHashes,25)
const recount=read('v3-recount')
let count=0,tokens=0
for(const [i,s] of suites.entries()){
  const previous=read('release-flyx-'+(s==='fair'?'ui':s))
  for(const [j,row] of plain[i].runs[0].rows.entries()){
    const candidates=[fast[i],previous].map(r=>r.runs[0].rows[j])
    for(const result of candidates){
      assert.equal(result.task,row.task)
      assert.equal(result.passed,row.passed)
      assert.equal(result.timings.length,row.timings.length)
    }
    for(const [k,t] of row.timings.entries()){
      const hash=createHash('sha256').update(t.generated).digest('hex')
      assert.equal(hash,t.hash)
      for(const result of candidates)assert.equal(hash,result.timings[k].hash)
      assert.equal(t.promptHash,fast[i].runs[0].rows[j].timings[k].promptHash)
      const check=recount[count++]
      assert.deepEqual([check.suite,check.task,check.call,check.hash,check.recorded],[s,row.task,k+1,hash,t.decoded])
      assert.equal(check.recounted,t.decoded-1)
      tokens+=check.recounted
    }
  }
}
assert.equal(count,recount.length)
assert.equal(tokens,current.overall.decode.tokens)
console.log(count+' matching responses across both FLYX versions and the control. '+tokens+' tokens in the independent recount.')
for(const run of [control,current,other]){
  const r=run.overall
  console.log(run.engine,run.depth,r.passed+'/'+r.tasks,r.decode.tokensPerSecond+' engine tok/s',r.client.afterFirstTokensPerSecond+' client tok/s after first text')
}

