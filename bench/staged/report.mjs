import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {workflow} from './fixtures.mjs'
const sum=(list,get)=>list.reduce((s,v)=>s+get(v),0)
const round=value=>Math.round(value*100)/100
export function metrics(rows){
 const times=rows.flatMap(r=>r.timings)
 const total=k=>sum(times,r=>r[k])
 const emitted=sum(times,r=>Math.max(0,r.decoded-1))
 return {turns:rows.length,calls:times.length,input:total('input'),cached:total('cached'),cachePct:round(100*total('cached')/total('input')),
  firstMs:total('firstMs'),prefillMs:round(total('prefillMs')),decodeMs:round(total('decodeTime')),decodeTokens:emitted,
  tokenRate:round(1000*emitted/total('decodeTime')),inferenceMs:total('ms'),agentMs:round(sum(rows,r=>r.agentMs))}
}
export function compare(reports){
 const ref=reports.find(r=>r.mode==='98304+eos')
 const variant=reports.find(r=>r.mode!=='98304+eos')
 assert(ref&&variant)
 const arms=[ref.mode,variant.mode]
 assert(['98304+spare'].includes(variant.mode))
 assert.equal(reports.filter(r=>r.mode===ref.mode).length,reports.length/2)
 const issues=new Set()
 const expected=workflow()
 const groups=['all','open','repeat','question','switch','oneOff','return']
 for(const r of reports){
  assert(arms.includes(r.mode))
  assert.deepEqual(r.manifest,ref.manifest,'Different model, source, argument list, fixtures or inference profile')
  assert.equal(r.warm.hash,ref.warm.hash,'Warm response changed')
  assert.equal(r.rows.length,expected.length)
  for(const [i,row] of r.rows.entries()){
   const baseline=ref.rows[i]
   assert.equal(row.index,i)
   assert.equal(row.project,expected[i].id)
   for(const k of ['mode','prompt','group'])assert.equal(row[k],expected[i][k])
   if(!row.exact)issues.add(i+' staged bytes')
   if(!row.passed)issues.add(i+' '+r.mode+' '+row.reasons.join(', '))
   for(const k of ['draftHash','checked','passed','summary','exact'])if(baseline[k]!==row[k])issues.add(i+' '+k)
   if(baseline.timings.length!==row.timings.length)issues.add(i+' call count')
   for(const [j,t] of row.timings.entries()){
    for(const k of ['engine','input','promptHash','decoded','hash','stop'])if(baseline.timings[j]?.[k]!==t[k])issues.add(i+'.'+j+' '+k)
   }
  }
 }
 const data={}
 for(const g of groups){
  const pair=arms.map(arm=>metrics(reports.filter(r=>r.mode===arm).flatMap(r=>r.rows.filter(row=>g==='all'||row.group===g))))
  const pct=k=>pair[0][k]?round(100*(pair[1][k]/pair[0][k]-1)):null
  data[g]={control:pair[0],trial:pair[1],prefillPct:pct('prefillMs'),inferencePct:pct('inferenceMs'),agentPct:pct('agentMs')}
 }
 return {arms,issues:[...issues],eligible:issues.size===0,groups:data}
}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const columns=['input','cached','decoded','firstMs','prefillMs','decodeTime','ms','agentMs']
const modes=['98304+eos','98304+spare','98304+spare','98304+eos']
export function pack(reports){
 const paired=compare(reports)
 assert(paired.eligible,'Pair failed: '+paired.issues.join(', '))
 const runs=reports.map(r=>({
  mode:r.mode,
  pairedDigest:digest([r.warm.hash,...r.rows.map(row=>[
   row.project,row.group,row.passed,row.exact,row.checked,row.draftHash,row.summary,
   ...row.timings.map(t=>[t.engine,t.input,t.promptHash,t.decoded,t.hash,t.stop])])]),
  startupMs:r.warm.stats.ms,
  values:r.rows.map(row=>{
   assert.equal(row.timings.length,1,'This fixture requires exactly one inference call per turn')
   const t=row.timings[0]
   return columns.map(k=>k==='agentMs'?row.agentMs:t[k])
  })
 }))
 const result={manifest:reports[0].manifest,columns,runs}
 assert.deepEqual(score(result).groups,paired.groups,'Published and raw metrics must agree')
 return result
}
export function score({manifest,columns:layout,runs}){
 assert.deepEqual(layout,columns)
 assert.deepEqual(runs.map(r=>r.mode),modes)
 assert.equal(manifest.workflow,digest(workflow()))
 assert.equal(manifest.seed,733)
 assert.equal(manifest.exeSHA,'1c990c83a95da5e6c99c2f47a50d0b582b46ec28812cb6a09a0d80d3f6132b5b')
 assert.equal(manifest.arguments,'795d2b21ecdcd321579e8664e47c7d4eabf742d240ba79aea6543e1b06b73639')
 assert.equal(manifest.model,'Qwen3.8-27B-UD-Q3_K_XL.gguf')
 assert.equal(manifest.contextSize,40960)
 const tasks=workflow()
 const expanded=runs.map(r=>{
  assert.equal(r.pairedDigest,runs[0].pairedDigest,'Paired prompt, output or grade digest changed')
  assert.match(r.pairedDigest,/^[a-f0-9]{64}$/)
  assert(Number.isFinite(r.startupMs)&&r.startupMs>0)
  assert.equal(r.values.length,tasks.length)
  return r.values.map((v,i)=>{
   assert.equal(v.length,columns.length)
   assert(v.every(n=>Number.isFinite(n)&&n>=0))
   const t=Object.fromEntries(columns.map((k,j)=>[k,v[j]]))
   assert.equal(t.input,runs[0].values[i][0])
   assert.equal(t.decoded,runs[0].values[i][2])
   assert(t.cached<=t.input&&t.decoded>0&&t.decodeTime>0)
   return {...tasks[i],agentMs:t.agentMs,timings:[t]}
  })
 })
 const groups={}
 for(const g of ['all','open','repeat','question','switch','oneOff','return']){
  const [control,trial]=[0,1].map(n=>metrics(expanded.flatMap((rows,i)=>
   runs[i].mode===modes[n]?rows.filter(row=>g==='all'||row.group===g):[])))
  const pct=k=>control[k]?round(100*(trial[k]/control[k]-1)):null
  groups[g]={control,trial,prefillPct:pct('prefillMs'),inferencePct:pct('inferenceMs'),agentPct:pct('agentMs')}
 }
 const startupMs=[0,1].map(i=>sum(runs.filter(r=>r.mode===modes[i]),r=>r.startupMs))
 return {groups,startupMs}
}
export function print(result){
 const {groups,startupMs}=score(result)
 console.table(Object.entries(groups).map(([group,{control:a,trial:b,agentPct}])=>({
  group,pairedTurns:a.turns,eosMs:a.agentMs,spareMs:b.agentMs,changePct:agentPct,eosCached:a.cached,spareCached:b.cached
 })))
 const {control:a,trial:b}=groups.all
 console.log('Decode tokens/s',a.tokenRate,'to',b.tokenRate)
 console.log('Agent plus startup and warmup in seconds',round((a.agentMs+startupMs[0])/1000),'to',round((b.agentMs+startupMs[1])/1000))
}
