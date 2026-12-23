// Offline comparison of three post-release runs with identical task IDs and first prompts.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {tasks} from './fresh.mjs'
import {runAgent} from '../server/agent.mjs'
import {historicalPromptHash} from './historical-retry.mjs'
import {evaluate} from './projects.mjs'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
process.env.VELA_EXAMPLES='0'
process.env.VELA_CONTRACT='1'
process.env.VELA_GUIDANCE='0'
// Replay the original 0.3 checker. New state warnings can request a repair
// that was never part of these recorded conversations.
async function originalCheck(...args){
 const result=await check(...args)
 delete result.shapes
 return result
}
const cases=tasks.map(t=>t.task)
const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0)
const hash=s=>createHash('sha256').update(s).digest('hex')
const all=[]
for(const [id,engine,depth] of [['flyx','flyx','adaptive'],['prior','flyx',5],['tuned','tuned',5]]){
 const profile=JSON.parse(readFileSync(new URL('../docs/fresh-'+id+'.json',import.meta.url)))
 assert.equal(profile.suite,'fresh')
 assert.equal(profile.seed,1469)
 assert.equal(profile.contextSize,40960)
 assert.equal(profile.model,'Qwen3.8-27B-UD-Q3_K_XL.gguf')
 assert.deepEqual(profile.depths,[depth])
 const rows=profile.runs[0].rows
 assert.deepEqual(rows.map(r=>r.task),cases)
 const calls=rows.flatMap(r=>r.timings)
 for(const c of calls){
  assert.equal(c.engine.toLowerCase(),engine)
  assert.equal(String(c.depth),String(depth))
  assert.equal(hash(c.generated),c.hash)
  assert.equal(c.context,40960)
  assert.ok(c.decoded===c.output&&c.decoded>0&&c.decodeTime>0&&Number.isFinite(c.decodeTime))
 }
 const prompts=rows.map(r=>r.timings[0].promptHash)
 assert.equal(new Set(prompts).size,tasks.length)
 if(all.length)assert.deepEqual(prompts,all[0].prompts)
 if(process.argv.includes('--replay')){
  for(const [i,fixture] of tasks.entries()){
    const recorded=rows[i]
    let k=0
    const [replay]=await evaluate({tasks:[fixture],Workspace,check:originalCheck,model:profile.model,signal:AbortSignal.timeout(30000),
      runAgent:args=>runAgent({...args,contextSize:profile.contextSize,web:'off'}),
      infer:async(_model,messages)=>{
        const {generated,...stats}=recorded.timings[k++]
        assert.equal(historicalPromptHash(messages,stats.promptHash),stats.promptHash)
        return {text:generated,stats}
      }})
    assert.equal(k,recorded.timings.length,recorded.task)
    assert.deepEqual([replay.passed,replay.detail],[recorded.passed,recorded.detail],recorded.task)
  }
 }
 const tps=sum(calls,c=>c.decoded-1)*1000/sum(calls,c=>c.decodeTime)
 all.push({id,rows,prompts})
 console.log(id,rows.filter(r=>r.passed).length+'/'+tasks.length,tps.toFixed(1)+' decode tok/s',calls.length+' calls')
}
for(const [i,name] of cases.entries()){
 const [a,b,c]=all.map(p=>p.rows[i])
 const same=JSON.stringify(a.timings.map(t=>t.hash))===JSON.stringify(b.timings.map(t=>t.hash))
 console.log(name,...[a,b,c].map(r=>r.passed?'pass':r.detail),same?'same FLYX output':'different FLYX output')
}

