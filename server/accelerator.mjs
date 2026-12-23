import {execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {promisify} from 'node:util'

// The optional CUDA build contains SM120a instructions. Do not select it
// based on a model filename, or attempt it on unknown or multi-GPU systems.
export function isTarget(text){
  return /^NVIDIA GeForce RTX 5070 Ti,\s*12\.0$/i.test(text.trim())
}
export async function detectTuned(bin){
  if(process.platform!=='win32'||!bin||!existsSync(bin)||!process.env.SystemRoot)return false
  try{
    const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','nvidia-smi.exe'),
      ['--query-gpu=name,compute_cap','--format=csv,noheader'],{windowsHide:true,timeout:2500})
    return isTarget(stdout)
  }catch{return false}
}
// On this one 16 GiB board the extra headroom helped prompt processing
// with an idle desktop. A busier desktop can push more layers onto the CPU.
// Read live usage on a cold load only. On any uncertainty use FLYX defaults.
export function lightDesktop(text){
  const parts=text.trim().split(',').map(p=>p.trim())
  if(parts.length!==4||!isTarget(parts.slice(0,2).join(', ')))return false
  const [total,used]=parts.slice(2)
  if(!/^\d+$/.test(total)||!/^\d+$/.test(used))return false
  return +total>=16256&&+total<=16384&&+used>0&&+used<=768
}
export async function flyxHeadroom(){
  if(process.platform!=='win32'||!process.env.SystemRoot||process.env.VELA_VRAM_RESERVE==='0')return false
  try{
    const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','nvidia-smi.exe'),
      ['--query-gpu=name,compute_cap,memory.total,memory.used','--format=csv,noheader,nounits'],{windowsHide:true,timeout:850})
    return lightDesktop(stdout)
  }catch{return false}
}
const dense='Qwen3.8-27B-UD-Q3_K_XL.gguf',moe='Qwen3.6-35B-A3B-UD-IQ3_S.gguf'
export function tunedProfile(model,size){
  // Keep the larger Q4 cache configurations and unknown checkpoints on stock.
  if((model!==dense||size>40960)&&(model!==moe||size>65536))return null
  return {VELA_COMPACT_TOPK:'1',VELA_SKIP_UNUSED_SAMPLER:'1',VELA_MOE_WARP:'1',VELA_MTP_VOCAB:'98304'}
}
