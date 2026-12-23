// Usage: node bench/edits.mjs path.json 0,5,9 42 [interface|fair|small|create|fresh|transfer|independent|explicit|all] [24576|40960|65536]
// Paired: node bench/edits.mjs path.json 5 42 portfolio 40960 --flyx --paired --record-output
import {writeFileSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {evaluate as gradeUI,tasks as ui} from './interface.mjs'
import {evaluate as gradeFair,tasks as fair} from './interface-fair.mjs'
import {evaluate as grade,projects} from './projects.mjs'
import {tasks} from './holdout.mjs'
import {runAgent} from '../server/agent.mjs'
import {models,draftDepth,selectEngine} from '../server/runtime.mjs'
const {infer,unload}=await import(process.env.VELA_FLYX?'./flyx.mjs':'../server/runtime.mjs')
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
import {setTimeout as sleep} from 'node:timers/promises'

const [out='edits.json',arg='3,5,9',seedArg='42',suite='interface',size='24576']=process.argv.slice(2)
const contextSize=Number(size)
if(![24576,40960,65536].includes(contextSize))throw Error('Unsupported window.')
const depths=arg.split(',').map(Number)
if(!depths.every(n=>n>=0&&n<=12&&Number.isInteger(n)))throw Error('Depth must be between 0 and 12.')
const seed=Number(seedArg)
const portfolio=suite==='portfolio'
const paired=process.argv.includes('--paired')
if(paired){
  if(!portfolio||!process.argv.includes('--flyx')||!process.argv.includes('--record-output'))
    throw Error('Paired trials require portfolio --flyx --paired --record-output.')
  if(process.env.VELA_GUIDANCE!==undefined||(process.env.VELA_CONTRACT??'1')!=='1')
    throw Error('Paired trials require unset VELA_GUIDANCE and default or enabled VELA_CONTRACT.')
  if(!Number.isSafeInteger(seed))throw Error('Paired trials require an integer seed.')
}
const validateRow=paired?(await import('./portfolio.mjs')).validateRow:null
const moe=process.env.VELA_BENCH_MODEL==='moe'
if(moe&&depths.some(n=>n!==0))throw Error('Run the 35B model with depth 0.')
const expected=moe?'Qwen3.6-35B-A3B-UD-IQ3_S.gguf':'Qwen3.8-27B-UD-Q3_K_XL.gguf'
const model=models().find(x=>x===expected)
if(!model)throw Error('Measured checkpoint missing: '+expected)
const sets={interface:ui,fair,small:[...projects,...tasks],all:[...ui,...projects,...tasks]}
if(suite==='explicit'||suite==='independent')sets[suite]=(await import('./'+suite+'.mjs')).tasks
for(const name of ['create','fresh','transfer'])if(suite===name||suite==='portfolio')sets[name]=(await import('./'+name+'.mjs')).tasks
const group=portfolio?['small','fair','create','fresh','transfer'].flatMap(name=>sets[name]):Object.hasOwn(sets,suite)?sets[suite]:[]
const jobs=group.flatMap((task,index)=>(paired?(index%2?[1,0]:[0,1]):[null]).map(strategy=>({task,strategy})))
if(!group.length)throw Error('Choose a supported suite.')
process.env.VELA_MTP='1'
process.env.VELA_EXAMPLES='0'
const other=async()=>process.platform==='win32'?((await promisify(execFile)('tasklist.exe',['/fo','csv','/nh'],{windowsHide:true})).stdout.match(/"(?:llama-server|flyx-standalone)\.exe"/gi)||[]).length:0
const controller=new AbortController()
const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(1800000)])
const report={model,seed,suite,depths,runs:[],env:Object.fromEntries(['VELA_SKIP_UNUSED_SAMPLER','VELA_CUDA_IQ3_MIN','VELA_CUDA_IQ4_MIN','VELA_ADAPTIVE_MTP','VELA_MTP_SKIP_TAIL'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))}
for(const key of ['VELA_COMPACT_TOPK','VELA_MOE_WARP','VELA_KV','GGML_CUDA_GRAPH_OPT','GGML_CUDA_GRAPH_CHUNK_SIZE','VELA_PMIN'])if(process.env[key])report.env[key]=process.env[key]
if(process.env.VELA_MTP_VOCAB)report.env.VELA_MTP_VOCAB=process.env.VELA_MTP_VOCAB
if(process.env.VELA_CONTRACT)report.env.VELA_CONTRACT=process.env.VELA_CONTRACT
if(process.env.VELA_FLYX){report.engine='FLYX'; report.kv='fp8'}
for(const key of ['VELA_GUIDANCE','VELA_ADAPT','VELA_LOOKUP','VELA_FLYX_OPTS','VELA_FLYX_VOCAB','VELA_FLYX_TEMP'])if(process.env[key])report.env[key]=process.env[key]
const desktopFlyx=process.argv.includes('--flyx')
if(desktopFlyx){
 if(process.env.VELA_FLYX||arg!=='5'||contextSize!==40960||moe)throw Error('Use the 27B desktop profile at 40K with the default depth argument 5 and no lab engine.')
 selectEngine('flyx');report.engine='FLYX';report.kv='fp8'
}
const adaptive=desktopFlyx||!!(process.env.VELA_FLYX&&process.env.VELA_ADAPT==='1')
if(adaptive)report.depths=depths.map(()=>'adaptive')
const save=()=>writeFileSync(out,JSON.stringify(report,null,2))
report.contextSize=contextSize
for(const depth of depths){
  if(await other())throw Error('Another model is active.')
  process.env.VELA_MTP=depth?'1':'0'
  process.env.VELA_MTP_DEPTH=String(depth)
  const guard=setInterval(async()=>{if(await other()>1)controller.abort(Error('Another model became active.'))},2000)
  try {
    const run={depth:adaptive?'adaptive':draftDepth(model),warm:(await infer(model,[{role:'user',content:'Reply with the word ready.'}],{max:10,signal,contextSize})).stats,rows:[]}
    if(desktopFlyx&&run.warm.engine!=='flyx')throw Error('Desktop FLYX is unavailable on this system.')
    report.runs.push(run)
    for(const {task,strategy} of jobs){
      if(paired)process.env.VELA_GUIDANCE=String(strategy)
      const timings=[]
      let inferenceError
      const evaluate=fair.includes(task)?gradeFair:ui.includes(task)?gradeUI:grade
      const [row]=await evaluate({tasks:[task],signal,model,Workspace,check,runAgent:args=>runAgent({...args,contextSize}),
        infer:async(name,messages,opts)=>{
          const result=await infer(name,messages,{...opts,cache:timings.length>0,seed,contextSize}).catch(error=>{
            inferenceError=error
            throw error
          })
          timings.push({...result.stats,...(process.argv.includes('--record-output')?{generated:result.text}:{}),promptHash:createHash('sha256').update(JSON.stringify(messages)).digest('hex'),hash:createHash('sha256').update(result.text).digest('hex')})
          return result
        }})
      const meta=portfolio?{group:['small','fair','create','fresh','transfer'].find(name=>sets[name].includes(task)),strategy:strategy??process.env.VELA_GUIDANCE??'default'}:{}
      const recorded={...row,...meta,timings}
      if(paired){
        signal.throwIfAborted()
        if(inferenceError)throw inferenceError
        validateRow(recorded,run.rows.length%2?run.rows.at(-1):undefined)
      }
      run.rows.push(recorded)
      console.log(strategy??run.depth,row.task,row.passed,row.ms,timings[0]?.tps)
      save()
    }
  }finally{
    clearInterval(guard)
    await unload()
    // Let Windows finish unmapping the GGUF before checking for another engine.
    for(let i=0;i<30&&await other();i++)await sleep(350)
  }
}

