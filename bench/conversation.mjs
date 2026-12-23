// Usage: node bench/conversation.mjs path.json moe|dense [depth] [context]
import {writeFileSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {isConversation,converse,countWords} from '../server/chat.mjs'
import {engineSettings,selectEngine} from '../server/runtime.mjs'
const {infer,unload}=await import(process.env.VELA_FLYX?'./flyx.mjs':'../server/runtime.mjs')
const [out='conversation.json',choice='moe',depth='5',context]=process.argv.slice(2)
if(!['moe','dense'].includes(choice))throw Error('Choose moe or dense.')
const model=choice==='moe'?'Qwen3.6-35B-A3B-UD-IQ3_S.gguf':'Qwen3.8-27B-UD-Q3_K_XL.gguf'
process.env.VELA_MTP=depth==='0'?'0':'1'
process.env.VELA_MTP_DEPTH=depth
const profile=engineSettings(model,Number(context))
if(process.env.VELA_FLYX){profile.engine='FLYX';profile.kv='fp8';profile.depth=depth;delete profile.flags}
const desktopFlyx=process.argv.includes('--flyx')
if(desktopFlyx){
 if(process.env.VELA_FLYX||choice!=='dense'||depth!=='5'||profile.size!==40960)throw Error('Use the 27B desktop profile at 40K with no lab override.')
 selectEngine('flyx');profile.depth='adaptive';profile.engine='FLYX';profile.kv='fp8';delete profile.flags
}
const contextSize=profile.size
const prompts=[
  'explain physics in 100 words',
  'Why does bread smell different after toasting? Explain with a kitchen example for a curious teenager.',
  'Tell me a short story in which two divers hear a train pass underneath the sea. Give the sound a believable explanation.',
  'Describe how a bike stays upright while turning. Include a misconception and a simple demonstration.',
  'Compare a paper map with a navigation app on a multi-day hike. Give one realistic situation where each would be the better choice.',
  'How does an orchestra stay in time when performers are seated far apart? Include the roles of the conductor and the principal players.'
]
const other=async()=>process.platform==='win32'?((await promisify(execFile)('tasklist.exe',['/fo','csv','/nh'],{windowsHide:true})).stdout.match(/"(?:llama-server|flyx-standalone)\.exe"/gi)||[]).length:0
if(await other())throw Error('Another model is active.')
const ctrl=new AbortController()
const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(600000)])
const report={model,profile,seed:42,rows:[],env:Object.fromEntries(Object.entries(process.env).filter(([k])=>['VELA_MOE_WARP','VELA_COMPACT_TOPK','VELA_MTP_VOCAB','VELA_SKIP_UNUSED_SAMPLER','VELA_PMIN','GGML_CUDA_GRAPH_OPT','GGML_CUDA_GRAPH_CHUNK_SIZE'].includes(k)))}
const guard=setInterval(async()=>{if(await other()>1)ctrl.abort(Error('Another model became active.'))},2000)
try{
 report.warm=(await infer(model,[{role:'user',content:'Reply with the word ready.'}],{max:10,signal,contextSize})).stats
 if(desktopFlyx&&report.warm.engine!=='flyx')throw Error('Desktop FLYX is unavailable on this system.')
 for(const prompt of process.argv.includes('--example')?prompts.slice(0,1):prompts){
   const route=isConversation({prompt,mode:'auto',web:'auto'})?'auto':'chat'
   const start=performance.now(),timings=[]
   let first,stream=''
   const emit=e=>{if(e.type==='text'){first??=Math.round(performance.now()-start);stream+=e.delta}}
   const answer=await converse({model,prompt,history:[],contextSize,signal,emit,infer:async(name,msgs,opts)=>{
     const r=await infer(name,msgs,{...opts,cache:timings.length>0})
     if(timings.length&&process.argv.includes('--example'))console.log('Suggested endings:',r.text)
     if(desktopFlyx&&r.stats.engine!=='flyx')throw Error('FLYX profile changed during the run.')
     timings.push(r.stats)
     return r
   }})
   const ms=Math.round(performance.now()-start)
   if(stream.trim()!==answer)throw Error('Stream mismatch')
   report.rows.push({prompt,route,answer,words:countWords(answer),first,ms,timings})
   console.log(route,ms,first,countWords(answer),timings.map(t=>t.tps))
   writeFileSync(out,JSON.stringify(report,null,2))
 }
}finally{clearInterval(guard);await unload()}
