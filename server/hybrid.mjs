import {execFile,spawn} from 'node:child_process'
import {open} from 'node:fs/promises'
import {freemem} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {hash} from 'node:crypto'
import {isTarget} from './accelerator.mjs'

// For this particular quantization these feed-forward matrices mostly use
// IQ4_XS. Keep the recurrent, attention, output and MTP tensors on CUDA.
// Never apply by extension, or to a different tensor directory.
const headerBytes=10996640
const headerHash='3568c5ff2d0d7db34003668909fe045f95d4d3813962910f1b699f62037dab18'
export const hybridName='Qwen3.8-27B-UD-Q3_K_XL.gguf'
export const hybridOverride=String.raw`^blk\.(24|25|26|40|41|51|52|54|55|56|57|58|59|60|61|62|63)\.ffn_(gate|up|down)\.weight$=CPU`
export const hybridFlags=Object.freeze(['-ngl','66','-ot',hybridOverride,'--fit','off','--load-mode','none',
  '-b','256','-ub','128','--cache-ram','0','--ctx-checkpoints','4'])
export async function verifyLayout(path){
  const file=await open(path,'r')
  try{
    const stat=await file.stat()
    if(stat.isFile()&&stat.size===13146393504){
      const header=Buffer.alloc(headerBytes)
      let read=0
      while(read<header.length){
        const {bytesRead}=await file.read(header,read,header.length-read,read)
        if(!bytesRead)break
        read+=bytesRead
      }
      if(read===header.length&&hash('sha256',header)===headerHash)return
    }
    throw Error('This model has a different tensor layout. Choose Standard in Settings.')
  }finally{await file.close()}
}

const unavailable='GPU monitoring unavailable. Choose Standard in Settings or retry when the NVIDIA driver is ready.'
export function sampleProblem(line,ram,initial=false){
  const fields=line.trim().split(',').map(x=>x.trim())
  if(fields.length!==4||!fields.every(x=>/^\d+(?:\.\d+)?$/.test(x))||!Number.isFinite(ram))return unavailable
  const [temp,free,power,busy]=fields.map(Number)
  if(temp<=0||temp>150||free>16384||busy>100||!Number.isFinite(power))return unavailable
  if(temp>=(initial?53:73)||power>=295||initial&&busy>=48)return 'GPU is warm or busy. Let it cool down and retry.'
  if(free<(initial?13350:1750))return initial?'Hybrid needs at least 13,350 MiB of free GPU memory. Free some VRAM and retry.':'Hybrid stopped to preserve GPU memory. Your draft is unchanged by the interrupted response.'
  if(ram<(initial?6600:2400))return 'Too little free system memory for Hybrid. Free some memory and retry.'
}

// The monitor belongs to a single worker. Never act on another GPU process.
export function observe(sensor,onFailure,ram=()=>freemem()/1048576){
  let closed=false,buffer='',timer
  const close=()=>{
    if(closed)return
    closed=true
    clearTimeout(timer)
    sensor.kill()
  }
  const fail=reason=>{
    if(closed)return
    close()
    onFailure(Error(reason))
  }
  const arm=()=>{
    clearTimeout(timer)
    timer=setTimeout(()=>fail(unavailable),3500)
    timer.unref()
  }
  sensor.once('error',()=>fail(unavailable))
  sensor.once('close',()=>fail(unavailable))
  sensor.stdout.on('error',()=>fail(unavailable))
  sensor.stdout.setEncoding('utf8')
  sensor.stdout.on('data',chunk=>{
    buffer+=chunk
    if(buffer.length>2048)return fail(unavailable)
    const lines=buffer.split('\n')
    buffer=lines.pop()
    for(const line of lines){
      if(closed)return
      const problem=sampleProblem(line,ram())
      if(problem)return fail(problem)
      arm()
    }
  })
  arm()
  return close
}
const sensorFlags=['--query-gpu=temperature.gpu,memory.free,power.draw,utilization.gpu','--format=csv,nounits,noheader']
export async function prepareHybrid(path,signal){
  await verifyLayout(path)
  signal?.throwIfAborted()
  const file=join(process.env.SystemRoot,'System32','nvidia-smi.exe')
  const query=async args=>(await promisify(execFile)(file,args,{windowsHide:true,timeout:2500,signal})).stdout
  if(!isTarget(await query(['--query-gpu=name,compute_cap','--format=csv,noheader'])))throw Error(unavailable)
  const issue=sampleProblem(await query(sensorFlags),freemem()/1048576,true)
  if(issue)throw Error(issue)
  return onFailure=>observe(spawn(file,[...sensorFlags,'-lms','500'],{windowsHide:true,stdio:['ignore','pipe','ignore']}),onFailure)
}
