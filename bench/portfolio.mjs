// Offline comparison of alternating pairs. Use --replay to grade recorded edits
// in the same constrained interpreter, without running a model or opening a port.
import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { projects, evaluate } from './projects.mjs'
import { tasks as extra } from './holdout.mjs'
import { tasks as fair, evaluate as gradeUI } from './interface-fair.mjs'
import { tasks as create } from './create.mjs'
import { tasks as fresh } from './fresh.mjs'
import { tasks as transfer } from './transfer.mjs'
import { runAgent } from '../server/agent.mjs'
import { historicalPromptHash } from './historical-retry.mjs'
import { Workspace } from '../server/workspace.mjs'
import { check } from '../server/checks.mjs'

const catalog={small:[...projects,...extra],fair,create,fresh,transfer}
const sha=s=>createHash('sha256').update(s).digest('hex')
const sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0)
const round=n=>Math.round(n*100)/100
const count=n=>Number.isSafeInteger(n)&&n>0
const time=n=>Number.isFinite(n)&&n>=0
function profile(t,id){
 assert.equal(t.engine,'flyx',id+' engine')
 assert.equal(t.depth,'adaptive',id+' draft depth')
 assert.equal(t.context,40960,id+' context')
}
// Check each side as it is recorded too. A grader can catch an inference
// exception as a task failure even when earlier calls finished successfully.
export function validateRow(row,previous){
 const id=row.group+' / '+row.task+' / strategy '+row.strategy
 assert.equal(typeof row.passed,'boolean',id)
 assert.equal(typeof row.detail,'string',id)
 assert.doesNotMatch(row.detail,/\b(?:aborted|timed out|timeout)\b/i,id+' interrupted trial')
 assert.ok(Array.isArray(row.timings)&&count(row.calls)&&row.calls===row.timings.length,id+' incomplete call record')
 assert.ok(time(row.ms)&&row.ms>0,id+' elapsed time')
 for(const [i,t] of row.timings.entries()){
   const call=id+' call '+(i+1)
   profile(t,call)
   assert.ok(count(t.input)&&count(t.decoded)&&t.decoded===t.output,call+' token counts')
   assert.ok(time(t.ms)&&time(t.loadMs)&&time(t.firstMs)&&t.loadMs+t.firstMs<=t.ms+1,call+' client timing')
   assert.ok(time(t.decodeTime)&&(t.decoded===1||t.decodeTime>0)&&t.decodeTime<=t.ms+1,call+' decode timing')
   assert.ok(t.stop==='stop'||t.stop==='length',call+' missing completion')
   assert.match(t.promptHash,/^[a-f0-9]{64}$/,call+' prompt hash')
   assert.ok(typeof t.generated==='string'&&t.generated.trim(),call+' missing text, use --record-output')
   assert.equal(sha(t.generated),t.hash,call+' output hash')
 }
 assert.equal(sum(row.timings,t=>t.input),row.input,id+' input total')
 assert.equal(sum(row.timings,t=>t.output),row.output,id+' output total')
 // Each duration is separately rounded to the nearest millisecond.
 assert.ok(sum(row.timings,t=>t.ms)<=row.ms+row.calls,id+' task shorter than its calls')
 if(previous)assert.notEqual(row.timings[0].promptHash,previous.timings[0].promptHash,id+' identical strategy prompts')
}
export function stats(rows){
 const calls=rows.flatMap(r=>r.timings)
 const steps=sum(calls,c=>c.decoded-1),decode=sum(calls,c=>c.decodeTime)
 const elapsed=rows.map(r=>r.ms).sort((a,b)=>a-b),mid=(rows.length-1)/2
 return {passed:rows.filter(r=>r.passed).length,tasks:rows.length,calls:calls.length,steps,decodeMs:round(decode),
   tps:decode>0?round(1000*steps/decode):null,seconds:round(sum(rows,r=>r.ms)/1000),
   median:rows.length?round((elapsed[Math.floor(mid)]+elapsed[Math.ceil(mid)])/2000):null}
}
export async function analyze(data,{replay=false}={}){
 assert.equal(data.suite,'portfolio')
 assert.equal(data.runs.length,1)
 assert.equal(data.contextSize,40960)
 assert.equal(data.model,'Qwen3.8-27B-UD-Q3_K_XL.gguf')
 assert.ok(Number.isSafeInteger(data.seed))
 assert.equal(data.engine,'FLYX')
 assert.equal(data.kv,'fp8')
 assert.deepEqual(data.depths,['adaptive'])
 assert.equal(data.env?.VELA_CONTRACT??'1','1','paired trials require contract guidance')
 assert.equal(data.env?.VELA_GUIDANCE,undefined,'unexpected strategy override')
 const {rows,warm,depth}=data.runs[0]
 assert.equal(depth,'adaptive')
 assert.ok(Array.isArray(rows))
 profile(warm,'warm-up')
 const groups=[[],[]],gained=[],lost=[],bothFail=[]
 let cursor=0
 const prev=Object.fromEntries(['VELA_EXAMPLES','VELA_CONTRACT','VELA_GUIDANCE'].map(k=>[k,process.env[k]]))
 try{
   for(const [group,fixtures] of Object.entries(catalog))for(const fixture of fixtures){
     const order=(cursor/2)%2?[1,0]:[0,1]
     const pair=[]
     for(const arm of order){
       const row=rows[cursor++]
       const id=group+' / '+fixture.task
       assert.ok(row,'incomplete report at '+id)
       assert.deepEqual([row.group,row.task,row.strategy],[group,fixture.task,arm],id)
       validateRow(row,pair[1-arm])
       if(replay){
         Object.assign(process.env,{VELA_EXAMPLES:'0',VELA_CONTRACT:'1',VELA_GUIDANCE:String(arm)})
         let k=0,replayError,workspace
         const grade=group==='fair'?gradeUI:evaluate
         const [result]=await grade({tasks:[fixture],Workspace,check,model:data.model,signal:AbortSignal.timeout(20000),
           runAgent:args=>{workspace=args.workspace;return runAgent({...args,contextSize:data.contextSize,web:'off'})},
           infer:async(_model,messages)=>{
             if(!row.timings[k])replayError=new Error(id+' missing recorded call '+(k+1))
             else if(historicalPromptHash(messages,row.timings[k].promptHash,workspace)!==row.timings[k].promptHash)replayError=new Error(id+' changed prompt at call '+(k+1))
             if(replayError)throw replayError
             const {generated,...stats}=row.timings[k++]
             return {text:generated,stats}
           }})
         if(replayError)throw replayError
         assert.equal(k,row.calls,id+' unused calls')
         assert.deepEqual([result.passed,result.detail],[row.passed,row.detail],id)
       }
       pair[arm]=row
       groups[arm].push(row)
     }
     if(pair[0].passed!==pair[1].passed)(pair[1].passed?gained:lost).push(fixture.task)
     else if(!pair[0].passed)bothFail.push(fixture.task)
   }
   assert.equal(cursor,rows.length,'unexpected extra tasks')
 }finally{
   for(const [k,v] of Object.entries(prev))if(v===undefined)delete process.env[k];else process.env[k]=v
 }
 return {seed:data.seed,profiles:groups.map((group,strategy)=>({strategy,...stats(group),
   suites:Object.fromEntries(Object.keys(catalog).map(k=>[k,stats(group.filter(r=>r.group===k))]))})),gained,lost,bothFail}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const data=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''))
 const write=process.argv.includes('--write')
 const result=await analyze(data,{replay:write||process.argv.includes('--replay')})
 if(write){
   assert.equal(result.seed,42,'The release scorecard uses seed 42')
   const card=result.profiles.map(({strategy,passed,tasks,tps,median,seconds})=>({strategy,passed,tasks,tps,median,seconds}))
   writeFileSync(new URL('../ui/latest.json',import.meta.url),JSON.stringify(card,null,2)+'\n')
 }
 console.log(JSON.stringify(result,null,2))
}

