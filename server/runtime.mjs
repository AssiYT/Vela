import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {prepareHybrid,hybridFlags,hybridName} from './hybrid.mjs'
import {detectTuned,tunedProfile,flyxHeadroom} from './accelerator.mjs'
import {launchFlyx,verifyFlyx,flyxAddress,readFlyxStats} from './flyx.mjs'

const tunedBinary=process.env.VELA_TUNED_BINARY
const flyxBinary=process.env.VELA_FLYX_BINARY
// The public build carries FLYX independently of the optional tuned server.
const hasTuned=!!tunedBinary&&existsSync(tunedBinary)
const target=await detectTuned(hasTuned?tunedBinary:flyxBinary)
let tuned=target&&hasTuned
const guardFailures=new WeakMap()
let preferTuned=true,preferFlyx=false,preferHybrid=false,activeEngine,stopMonitor
export function selectEngine(name){
  preferHybrid=name==='hybrid'
  preferTuned=!preferHybrid&&name!=='stock'
  preferFlyx=name==='flyx'
}
export const supportsTuned=(name,size)=>tuned&&!!tunedProfile(name,size)
export const supportsHybrid=(name,size)=>target&&name===hybridName&&size===24576&&draftDepth(name)===5
export const supportsFlyx=(name,size)=>target&&!!flyxBinary&&existsSync(flyxBinary)&&name==='Qwen3.8-27B-UD-Q3_K_XL.gguf'&&size===40960&&draftDepth(name)===5

const ownModels=join(homedir(),'Vela Models'),legacyModels=join(homedir(),'Mnemo Models')
let dir=process.env.VELA_MODELS||(ggufs(ownModels).length||!ggufs(legacyModels).length?ownModels:legacyModels)
export const modelFolder=()=>dir
export function draftDepth(name){
  if(process.env.VELA_MTP!=='1'||name!=='Qwen3.8-27B-UD-Q3_K_XL.gguf')return 0
  const n=Number(process.env.VELA_MTP_DEPTH)
  return Number.isInteger(n)&&n>=1&&n<=12?n:5
}
export function contextOptions(model){
  if(model==='Qwen3.8-27B-UD-Q3_K_XL.gguf')return [24576,40960,65536]
  if(model==='Qwen3.6-35B-A3B-UD-IQ3_S.gguf')return [24576,65536,98304,131072]
  return [24576]
}
export function contextFor(model,requested){
  const options=contextOptions(model)
  return options.includes(Number(requested))?Number(requested):options[1]||options[0]
}
// Keep the tested seven-token draft local to Hybrid. Other backends and
// custom draft settings must continue using their existing depth.
function workerDepth(model,size,engine){
  const depth=draftDepth(model)
  return engine==='hybrid'&&model===hybridName&&size===24576&&depth===5?7:depth
}
export function engineSettings(model,requested,engine){
  const size=contextFor(model,requested),depth=workerDepth(model,size,engine)
  const kv=size>=131072||(model==='Qwen3.8-27B-UD-Q3_K_XL.gguf'&&size>=65536)?'q4_0':'q8_0'
  return {size,depth,kv,flags:['-c',String(size),'-ctk',kv,'-ctv',kv,
    ...(size>24576?['-ub','256']:[]),
    ...(depth?['--spec-type','draft-mtp','--spec-draft-n-max',String(depth),...(size>24576?['--spec-draft-n-ubatch','128']:[])]:[])]}
}
function ggufs(folder){
  try{return readdirSync(folder,{withFileTypes:true}).filter(p=>p.isFile()&&/\.gguf$/i.test(p.name)&&!/mmproj/i.test(p.name)).map(p=>p.name).sort()}
  catch{return []}
}
export function chooseFolder(folder){
  if(!ggufs(folder).length)throw Error('Choose a folder containing a GGUF model.')
  unload()
  dir=folder
}
const executable = process.env.VELA_LLAMA || join(process.env.APPDATA || homedir(),'mnemo','llama-server','b12986','cuda','llama-server.exe')
export function models() {
  const local = existsSync(executable) ? ggufs(dir) : []
  if (process.env.VELA_BASE_URL && process.env.VELA_MODEL) local.push('api:' + process.env.VELA_MODEL)
  return local
}
let proc, active, activeSize, url, key, tail = '', timer, closing=Promise.resolve()
let retiring
function terminate(p) {
  if (p && p.exitCode == null && p.signalCode == null) p.kill()
}
async function finishWorker(p,endpoint,token,closed) {
  // The packaged server has no management routes. Wait for the verified
  // worker's queue to drain, including after a cancelled response stream.
  const signal=AbortSignal.any([closed,AbortSignal.timeout(3500)])
  try {
    let quiet=0
    while(!signal.aborted){
      const res=await fetch(endpoint+'/v1/telemetry?recent=0',{
        headers:{authorization:'Bearer '+token},redirect:'error',signal
      })
      if(!res.ok){await res.body?.cancel();break}
      const {server,state}=await res.json()
      if(server?.pid!==p.pid||server.api_key_required!==true||!state)break
      if(state.running===0&&state.queued===0&&['idle','unloaded'].includes(state.phase)){
        if(++quiet===2)break
      }else quiet=0
      await sleep(60,null,{signal})
    }
  } catch { /* Older or unresponsive workers still need a bounded exit. */ }
  if(!closed.aborted&&retiring===p)terminate(p)
}
function retire(fatal) {
  clearTimeout(timer)
  const p = proc
  const graceful = !fatal && active && activeEngine==='flyx' && key && /^http:\/\/127\.0\.0\.1:\d+$/.test(url)
  active = activeSize = activeEngine = proc = undefined
  if (p && p.exitCode == null && p.signalCode == null) {
    retiring=p
    const handle=new AbortController()
    closing=new Promise(resolve=>p.once('close',()=>{
      handle.abort()
      if(retiring===p)retiring=undefined
      resolve()
    }))
    if(graceful)void finishWorker(p,url,key,handle.signal)
    else terminate(p)
  }
  return closing
}
export function unload() { return retire(false) }
// A synchronous process exit cannot await the normal shutdown sequence.
process.on('exit',()=>{stopMonitor?.();terminate(proc);terminate(retiring)})
async function freePort(){
  const s = createServer()
  await new Promise((ok, no) => s.once('error', no).listen(0,'127.0.0.1',ok))
  const port = s.address().port
  await new Promise(ok => s.close(ok))
  return port
}
export async function connect(name, signal, notify=()=>{},contextSize) {
  if (!name || !models().includes(name)) throw Error('Select an installed GGUF or configure an API model first.')
  clearTimeout(timer)
  if (name.startsWith('api:')) {
    if (proc) unload()
    const base = new URL(process.env.VELA_BASE_URL)
    if (base.protocol !== 'https:' && !(base.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname))) throw Error('Use HTTPS for a remote model.')
    return { base:base.href.replace(/\/$/,''), key:process.env.VELA_API_KEY, model:name.slice(4) }
  }
  const profile=engineSettings(name,contextSize,preferHybrid?'hybrid':undefined)
  const acceleration=preferTuned&&tuned&&tunedProfile(name,profile.size)
  const flyx=preferFlyx&&supportsFlyx(name,profile.size)
  if(preferHybrid&&!supportsHybrid(name,profile.size))throw Error('Hybrid requires Qwen 27B at 24K on an RTX 5070 Ti. Select another engine in Settings.')
  const hybrid=preferHybrid
  const engine=hybrid?'hybrid':flyx?'flyx':acceleration?'tuned':'stock'
  if (active !== name || !proc || activeSize!==profile.size || activeEngine!==engine) {
    notify('Loading '+basename(name,'.gguf'))
    if (proc) unload()
    await Promise.race([closing,sleep(15000,null,{ref:false,signal}).then(()=>{throw Error('Still releasing the previous model. Try again shortly.')})])
    signal?.throwIfAborted()
    const reserve=flyx&&await flyxHeadroom()
    const monitor=hybrid&&await prepareHybrid(join(dir,name),signal)
    const port = flyx?0:await freePort()
    signal?.throwIfAborted()
    url = flyx?undefined:'http://127.0.0.1:'+port
    key = randomUUID()
    tail = ''
    const p = proc = flyx?launchFlyx(flyxBinary,join(dir,name),profile.size,key,reserve):spawn(acceleration?tunedBinary:executable,['-m',join(dir,name),'-a','vela','--host','127.0.0.1','--port',String(port),'--api-key',key,
      '-np','1','--no-webui','--no-context-shift','--jinja','--no-mmproj','-fa','on','--reasoning','off',
      ...(hybrid?hybridFlags:['-ngl','auto','--cache-ram','512','--fit-target','384','--ctx-checkpoints','12']),...profile.flags],
      {windowsHide:true,stdio:['ignore','ignore','pipe'],...(acceleration?{env:{...process.env,...acceleration}}:{})})
    p.stderr.on('data', b=>{if(proc===p){tail=(tail+b).slice(-1800);if(flyx)url??=flyxAddress(tail)}})
    p.on('error', e=>{if(proc===p)tail=e.message})
    p.on('close', ()=>{if(proc===p){clearTimeout(timer);proc=active=activeSize=activeEngine=undefined}})
    try {
      if(monitor){
        const close=stopMonitor=monitor(error=>{
          guardFailures.set(p,error)
          terminate(p)
        })
        p.once('close',()=>{close();if(stopMonitor===close)stopMonitor=undefined})
      }
      const end=Date.now()+120000
      while (Date.now()<end) {
        signal?.throwIfAborted()
        if(guardFailures.has(p))throw guardFailures.get(p)
        if (proc!==p) throw Error('Model startup failed. '+tail.replaceAll(key,'[redacted]'))
        if(flyx){
          if(url&&await verifyFlyx(url,key,p.pid)){
            active=name;activeSize=profile.size;activeEngine=engine;break
          }
          await sleep(200)
          continue
        }
        const res=await fetch(url+'/health',{headers:{authorization:'Bearer '+key},signal:AbortSignal.timeout(1500)}).catch(()=>null)
        if (res?.ok) {
          const props=await fetch(url+'/props',{headers:{authorization:'Bearer '+key},signal:AbortSignal.timeout(3000)}).then(r=>r.json()).catch(()=>null)
          if(guardFailures.has(p))throw guardFailures.get(p)
          const actual=props?.default_generation_settings?.n_ctx
          if(actual&&actual<profile.size)throw Error('Only '+actual+' tokens fit. Select a smaller context in Settings.')
          active=name;activeSize=profile.size;activeEngine=engine;break
        }
        await sleep(250)
      }
      if (!active) throw Error('Model took over two minutes to start. Check available GPU memory.')
    } catch (e) {
      unload()
      if(flyx||!acceleration||signal?.aborted)throw e
      tuned=false
      notify('CUDA optimization unavailable. Loading standard engine.')
      return connect(name,signal,notify,contextSize)
    }
  }
  return {base:url+'/v1',key,model:'vela',local:true,flyx}
}
export const loaded=()=>active
export const loadedSize=()=>activeSize
function retireWhenIdle() {
  clearTimeout(timer)
  timer=setTimeout(unload,240000)
  timer.unref()
}

// A new project's first scan can run while Qwen loads. Never wait for the
// index to finish. A slow or failed scan still uses ordinary workspace tools.
export async function warmForLookup(name,signal,notify,contextSize) {
  if(proc||name!=='Qwen3.8-27B-UD-Q3_K_XL.gguf')return 0
  signal?.throwIfAborted()
  const started=performance.now()
  await connect(name,signal,notify,contextSize)
  retireWhenIdle()
  signal?.throwIfAborted()
  return performance.now()-started
}

export async function infer(name,messages,{max=4096,seed=42,signal,notify,delta=()=>{},cache=true,contextSize=24576,priorLoadMs=0}={}) {
  const start=performance.now()-priorLoadMs
  const endpoint=await connect(name,signal,notify,contextSize)
  const worker=endpoint.local?proc:undefined
  function modelError(detail){
    // A fatal CUDA context cannot serve another request. Discard only the
    // instance that reported it. Never replay a partial stream automatically.
    if(worker && /CUDA context failed|cudaError(?:IllegalAddress|LaunchFailure|Assert|LaunchTimeout|ContextIsDestroyed)\b/i.test(detail)){
      if(proc===worker)retire(true)
      return Error('The local GPU session failed. Retry to reload the model in a fresh session.')
    }
    return Error(detail)
  }
  const ready=performance.now()
  const stats={loadMs:Math.round(ready-start),...(endpoint.local?{context:activeSize,depth:activeEngine==='flyx'?'adaptive':workerDepth(name,activeSize,activeEngine),engine:activeEngine}:{})}
  const headers={'content-type':'application/json'}
  if(endpoint.key) headers.authorization='Bearer '+endpoint.key
  try {
    const res=await fetch(endpoint.base+'/chat/completions',{method:'POST',headers,redirect:'error',
      signal:AbortSignal.any([AbortSignal.timeout(activeSize>65536?420000:240000),...(signal?[signal]:[])]),
      body:JSON.stringify({model:endpoint.model,messages,max_tokens:max,stream:true,stream_options:{include_usage:true},
        temperature:0.2,top_p:0.95,...(endpoint.local?{seed,top_k:40,min_p:0,repeat_penalty:1,...(endpoint.flyx?{presence_penalty:0,frequency_penalty:0}:{cache_prompt:cache}),chat_template_kwargs:{enable_thinking:false}}:{})})})
    if(!res.ok) throw modelError('Model HTTP '+res.status+' '+(await res.text()).slice(0,320))
    let text='',buf='',id,done=false
    function consume(line) {
      if(!line.startsWith('data:'))return
      const data=line.slice(5).trim()
      if(data==='[DONE]'){done=true;return}
      const packet=JSON.parse(data)
      id??=packet.id
      if (packet.error) throw modelError(packet.error.message||'The model stopped with an error.')
      const piece=packet.choices?.[0]?.delta?.content
      if(piece) { stats.firstMs??=Math.round(performance.now()-ready);text+=piece;delta(piece) }
      if (packet.usage) Object.assign(stats,{input:packet.usage.prompt_tokens,output:packet.usage.completion_tokens,cached:packet.usage.prompt_tokens_details?.cached_tokens})
      if (packet.timings) {
        const t=packet.timings
        if(Number.isFinite(t.predicted_n)&&Number.isFinite(t.predicted_ms)){
          stats.decoded=t.predicted_n
          stats.decodeTime=t.predicted_ms
        }
        Object.assign(stats,{tps:Math.round(t.predicted_per_second),reused:t.cache_n,prefill:t.prompt_n,drafted:t.draft_n,accepted:t.draft_n_accepted,prefillMs:t.prompt_ms==null?undefined:Math.round(t.prompt_ms),decodeMs:t.predicted_ms==null?undefined:Math.round(t.predicted_ms)})
      }
      if(packet.choices?.[0]?.finish_reason)stats.stop=packet.choices[0].finish_reason
    }
    for await(const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      const lines=(buf+chunk).split('\n');buf=lines.pop()
      for(const line of lines)consume(line)
    }
    if(buf)consume(buf)
    // EOF alone cannot authorize an apparently complete edit from a partial response.
    if(guardFailures.has(worker))throw guardFailures.get(worker)
    if(!done&&!stats.stop)throw Error('The model stream ended before completion. Please retry.')
    if(endpoint.flyx&&proc===worker)await readFlyxStats(url,endpoint.key,id,stats)
    stats.ms=Math.round(performance.now()-start)
    if(!text.trim()) throw Error('The model returned no text. Check the chat template and token limit.')
    return {text,stats}
  } catch(error) {
    throw guardFailures.get(worker)??error
  } finally {
    if(worker && proc===worker){
      retireWhenIdle()
    }
  }
}


