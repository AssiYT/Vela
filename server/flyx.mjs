import {spawn} from 'node:child_process'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'

export function flyxEnv(root,key,env=process.env){
 const keep=Object.entries(env).filter(([k])=>/^(?:SystemRoot|windir|SystemDrive|ComSpec|Path|PATHEXT|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|ProgramFiles|ProgramData|CUDA_PATH)$/i.test(k))
 return {...Object.fromEntries(keep),FLYX_API_KEY:key,HF_HUB_OFFLINE:'1',APPDATA:root,LOCALAPPDATA:root,USERPROFILE:root,
  TEMP:root,TMP:root,HF_HOME:root,HF_HUB_CACHE:root,FLYX_STRATA_PROFILE_DIR:'off',
  VELA_OVERLAP_LOAD:env.VELA_OVERLAP_LOAD==='0'?'0':'1',
  VELA_DENSE16:env.VELA_DENSE16==='0'?'0':'1',
  VELA_PREFILL_STREAM:env.VELA_PREFILL_STREAM==='0'?'0':'1',
  VELA_SHARED_PREFIX:env.VELA_FILE_CHECKPOINTS==='0'||env.VELA_SHARED_PREFIX==='0'?'0':'1',
  VELA_MTP_VOCAB:env.VELA_FILE_CHECKPOINTS==='0'?'98304+eos':'98304+spare'}
}
const auth=key=>({authorization:'Bearer '+key})
const get=async(base,key,route,ms)=>{
 const res=await fetch(base+route,{headers:key?auth(key):{},signal:AbortSignal.timeout(ms),redirect:'error'})
 if(!res.ok)throw Error('Local engine returned '+res.status)
 return res.json()
}
export function launchFlyx(file,model,size,key,reserve=false){
 const weights=resolve(model)
 if(!existsSync(weights))throw Error('The local model moved. Choose the folder again.')
 const dir=mkdtempSync(join(tmpdir(),'vela-flyx-'))
 const clean=()=>{try{rmSync(dir,{recursive:true,force:true,maxRetries:3})}catch{}}
 try{
  const args=['serve',weights,'--host','127.0.0.1','--port','0','--name','vela','--cors','none',
   '--no-browser','--no-monitor','--no-request-log','--no-system-log','--no-vision','--sessions','1',
   '--ctx',String(size),'--kv','fp8','--kv-method','exact','--host-cache','0.5',
   ...(reserve?['--vram-reserve','1']:[]),
   '--drafter','mtp','--backend-opt','draft_weights=nvfp4','--backend-opt','mtp_window=0','--no-think','--presence-penalty','0','--frequency-penalty','0']
  const child=spawn(file,args,{windowsHide:true,cwd:dirname(file),env:flyxEnv(dir,key),stdio:['ignore','ignore','pipe']})
  child.once('close',clean)
  return child
 }catch(e){clean();throw e}
}
export const flyxAddress=tail=>tail.match(/flyx-server: listening on (http:\/\/127\.0\.0\.1:\d+),/)?.[1]
export async function verifyFlyx(base,key,pid){
 const status=await get(base,null,'/health',1200).catch(()=>null)
 if(!status?.loaded||status.status!=='ok')return false
 const {server}=await get(base,key,'/v1/telemetry?recent=0',2200)
 if(server?.pid!==pid||server.api_key_required!==true||server.cors?.any||server.cors?.loopback)throw Error('Cannot verify private FLYX instance.')
 return true
}
export async function readFlyxStats(base,key,id,stats){
 if(!id)return
 for(let i=0;i<3;i++){
  const data=await get(base,key,'/v1/telemetry?recent=5',600).catch(()=>null)
  if(!data)return
  const row=data.recent?.find(r=>r.id===id)
  if(row){
   if(stats.output!=null&&row.output_tokens!==stats.output){
    // Retain the discrepancy for the receipt without adopting disputed timing.
    if(Number.isSafeInteger(row.output_tokens)&&row.output_tokens>=0)stats.decoded=row.output_tokens
    return
   }
   Object.assign(stats,{decoded:row.output_tokens,perRound:row.tokens_per_round,accepted:row.accepted_drafts,drafted:row.drafted,cached:row.reused_tokens,
    decodeTime:row.decode_ms,decodeMs:Math.round(row.decode_ms),prefillMs:row.prefill_ms,tps:Math.round(row.decode_tok_s)})
   return
  }
  await wait(20)
 }
}
