import {writeFileSync} from 'node:fs'
import {runAgent} from '../server/agent.mjs'
import {infer, models, unload} from '../server/runtime.mjs'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
const holdout=process.argv.includes('--holdout')
const {evaluate}=await import(holdout?'./holdout.mjs':'./projects.mjs')
const model=models().filter(n=>!n.startsWith('api:'))[Number(process.argv[2]||0)]
if(!model)throw Error('Local model unavailable')
const output=process.argv[3]||'projects.json'
const demo=async()=>{
  const workspace=new Workspace('./starter')
  const threads=[]
  for(const [id,title,prompt,mode] of [
    ['intro','How Still works','Give me a quick tour of the timer code and tell me which file controls each part.','ask'],
    ['keys','Add keyboard shortcuts','Add keyboard shortcuts to Still. Space should start or pause the timer and R should reset it. Ignore key repeats and leave buttons, inputs and the settings dialog alone.','auto']
  ]){
    const time=Date.now(),tools=[],stats=[]
    const emit=e=>{if(e.type==='tool'&&e.status!=='running')tools.push(e);if(e.type==='usage')stats.push(e.stats)}
    const answer=await runAgent({workspace,model,prompt,mode,emit,infer,check})
    const turn={prompt,mode,model,tools,stats,answer,elapsed:Date.now()-time,time,sample:true}
    threads.unshift({id,title,turns:[turn]})
    console.log(title,answer,turn.elapsed)
  }
  writeFileSync('example.json',JSON.stringify({threads,changes:workspace.changes()},null,2))
}
try{
  const warm=await infer(model,[{role:'user',content:'Say ready.'}],{max:10})
  const result={model,holdout,warm:warm.stats,mtp:process.env.VELA_MTP==='1',examples:process.env.VELA_EXAMPLES||'0',runs:{}}
  for(const mode of (process.argv[4]||'auto,fast,deep').split(',')){
    if(mode==='demo'){await demo();continue}
    const calls=[]
    const rows=await evaluate({runAgent,infer:async(...a)=>{const r=await infer(...a);calls.push(r.stats);return r}, Workspace,check,model,mode,signal:AbortSignal.timeout(300000)})
    console.table(rows)
    result.runs[mode]={rows,calls}
    writeFileSync(output,JSON.stringify(result,null,2))
  }
}finally{unload()}
