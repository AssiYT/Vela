// Compare two prompts under matched seeds. This uses synthetic projects only.
import {readFileSync,writeFileSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {evaluate,projects} from './projects.mjs'
import {tasks} from './holdout.mjs'
import {runAgent} from '../server/agent.mjs'
import {infer,models,unload} from '../server/runtime.mjs'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'

const model=models().find(x=>x==='Qwen3.8-27B-UD-Q3_K_XL.gguf')
if(!model)throw Error('This experiment needs the measured 27B checkpoint.')
process.env.VELA_MTP='1'
process.env.VELA_MTP_DEPTH='3'
process.env.VELA_EXAMPLES='0'
const reminder='Before emitting the patch, check which inputs change branches, what happens at each boundary, and which behaviors must stay unchanged. Return only the usual tool JSON.'
const seeds=[42,113,271]
const report={model,seeds,reminder,mtp:true,rows:[]}
const output=process.argv[2]||'paired.json'
if(process.argv.includes('--resume')){
 const previous=JSON.parse(readFileSync(output,'utf8'))
 if(previous.model!==model||previous.reminder!==reminder||!previous.mtp)throw Error('Experiment settings differ.')
 Object.assign(report,previous)
 ;(report.restarts??=[]).push(report.rows.length)
}
const controller=new AbortController()
const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(720000)])
const others=()=>new Promise(resolve=>{
  if(process.platform!=='win32')return resolve(0)
  execFile('tasklist.exe',['/fi','imagename eq llama-server.exe','/fo','csv','/nh'],{windowsHide:true},(e,out)=>resolve((out?.match(/llama-server\.exe/gi)||[]).length))
})
if(await others())throw Error('Unload any other local model first.')
const guard=setInterval(async()=>{if(await others()>1)controller.abort(Error('Another model is active. Ending benchmark.'))},2000)
try{
 const warm=(await infer(model,[{role:'user',content:'Say ready.'}],{max:10,signal})).stats
 report.warm??=warm
 let step=0
 const all=projects.concat(tasks)
 for(const [j,seed] of seeds.entries()){
  // Rotate task order between seeds. Alternate which arm goes first.
  for(let n=0;n<all.length;n++){
   const index=(n*5+j*3)%all.length
   const task=all[index]
   for(const arm of (index+j)%2?['hint','control']:['control','hint']){
    if(step++<report.rows.length)continue
    let cold=true
    const calls=[]
    const [row]=await evaluate({tasks:[task],signal,model,Workspace,check,
      infer:async(name,messages,opts)=>{
        const result=await infer(name,messages,{...opts,cache:!cold,seed})
        cold=false
        calls.push(result.stats)
        return result
      },
      runAgent:args=>runAgent({...args,prompt:args.prompt+(arm==='hint'?'\n\n'+reminder:'')})})
    report.rows.push({seed,arm,...row,timings:calls})
    writeFileSync(output,JSON.stringify(report,null,2))
    console.log(report.rows.length,seed,arm,row.task,row.passed,row.ms)
   }
  }
 }
}finally{clearInterval(guard);unload()}
