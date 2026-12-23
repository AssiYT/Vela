// Standalone A/B adapter. No installer, background daemon or model download.
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:net'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {mkdtempSync,rmSync} from 'node:fs'
import {modelFolder} from '../server/runtime.mjs'
import {flyxEnv} from '../server/flyx.mjs'
let child,base,token,profile,tail=''
const auth=()=>({authorization:'Bearer '+token})
async function connect(name,size,signal){
 if(child)return
 const server=createServer()
 await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
 const port=server.address().port
 await new Promise(ok=>server.close(ok))
 token=randomUUID()
 base='http://127.0.0.1:'+port
 profile=mkdtempSync(join(tmpdir(),'vela-flyx-'))
 const depth=process.env.VELA_MTP_DEPTH
 const options=['serve',join(modelFolder(),name),'--host','127.0.0.1','--port',String(port),'--name','vela','--cors','none',
 '--no-browser','--no-monitor','--no-request-log','--no-system-log','--no-vision','--sessions','1','--ctx',String(size),'--kv','fp8','--kv-method','exact',
 ...(depth==='0'?['--no-spec']:['--drafter','mtp',...(depth==='auto'||process.env.VELA_ADAPT==='1'?[]:['--width',depth||'5']),...(process.env.VELA_LOOKUP==='1'?[]:['--no-lookup'])]),
 '--host-cache','0.5',
 ...(process.env.VELA_FLYX_OPTS||'').split(',').filter(Boolean).flatMap(x=>['--backend-opt',x]),
 '--no-think','--presence-penalty','0','--frequency-penalty','0']
 console.log('FLYX',options.slice(2).join(' '))
 const env=flyxEnv(profile,token)
 if(process.env.VELA_FLYX_VOCAB)env.VELA_MTP_VOCAB=process.env.VELA_FLYX_VOCAB
 child=spawn(process.env.VELA_FLYX,options,{windowsHide:true,env,stdio:['ignore','pipe','pipe']})
 for(const pipe of [child.stderr,child.stdout])pipe.on('data',b=>tail=(tail+b).slice(-1800))
 child.on('error',e=>tail=e.message)
 const deadline=Date.now()+95000
 while(Date.now()<deadline){
  signal.throwIfAborted()
  if(child.exitCode!=null||child.signalCode!=null)break
  const health=await fetch(base+'/health',{headers:auth(),signal:AbortSignal.timeout(1000)}).then(r=>r.json()).catch(()=>null)
 if(health?.loaded && health.status==='ok'){console.log('FLYX ready',health.model,tail.includes('Vela MTP draft screening restricted')?'shortlist':'');return}
  if(health&&health.status==='error')break
  await wait(250)
 }
 throw Error('FLYX startup failed. '+tail.replaceAll(token,'[redacted]'))
}
export async function infer(name,messages,{max=4096,seed=42,signal,contextSize,delta=()=>{}}){
 const start=performance.now()
 await connect(name,contextSize,signal)
 const ready=performance.now()
 const stats={engine:'FLYX',context:contextSize,depth:process.env.VELA_ADAPT==='1'?'adaptive':process.env.VELA_MTP_DEPTH,loadMs:Math.round(ready-start)}
 const response=await fetch(base+'/v1/chat/completions',{signal:AbortSignal.any([signal,AbortSignal.timeout(150000)]),redirect:'error',method:'POST',
 headers:{...auth(),'content-type':'application/json'},body:JSON.stringify({model:'vela',messages,max_tokens:max,stream:true,stream_options:{include_usage:true},
 temperature:Number(process.env.VELA_FLYX_TEMP??.2),top_p:0.95,seed,top_k:40,min_p:0,repeat_penalty:1,presence_penalty:0,frequency_penalty:0,chat_template_kwargs:{enable_thinking:false}})})
 if(!response.ok)throw Error('FLYX HTTP '+response.status+' '+(await response.text()).slice(0,320))
 let text='',buf='',id
 for await(const b of response.body.pipeThrough(new TextDecoderStream())){
   const lines=(buf+b).split('\n');buf=lines.pop()
   for(const line of lines){
     if(!line.startsWith('data:')||line.slice(5).trim()==='[DONE]')continue
     const packet=JSON.parse(line.slice(5))
     if(packet.error)throw Error(packet.error.message)
     id??=packet.id
     const piece=packet.choices?.[0]?.delta?.content
     if(piece){stats.firstMs??=Math.round(performance.now()-ready);text+=piece;delta(piece)}
     if(packet.choices?.[0]?.finish_reason)stats.stop=packet.choices[0].finish_reason
     if(packet.usage){stats.input=packet.usage.prompt_tokens;stats.output=packet.usage.completion_tokens}
   }
 }
 stats.ms=Math.round(performance.now()-start)
 let record
 for(let i=0;i<8;i++){
   const data=await fetch(base+'/v1/telemetry?recent=5',{headers:auth(),signal:AbortSignal.timeout(2500)}).then(r=>r.json())
   record=data.recent?.find(r=>r.id===id)
   if(record)break
   if(i===7)throw Error('Missing telemetry: '+id+' '+JSON.stringify(data.recent?.[0]).slice(0,550))
   await wait(40)
 }
 Object.assign(stats,{decoded:record.output_tokens,perRound:record.tokens_per_round,accepted:record.accepted_drafts,drafted:record.drafted,cached:record.reused_tokens,
  decodeTime:record.decode_ms,decodeMs:Math.round(record.decode_ms),prefillMs:record.prefill_ms,tps:Math.round(record.decode_tok_s)})
 if(!text.trim())throw Error('Empty FLYX response')
 return {stats,text}
}
export async function unload(){
 const p=child
 if(!p)return
 child=null
 if(p.exitCode==null&&p.signalCode==null)await new Promise(ok=>{p.once('close',ok);p.kill()})
 if(profile?.startsWith(join(tmpdir(),'vela-flyx-')))rmSync(profile,{recursive:true,force:true,maxRetries:3})
}
process.on('exit',()=>child?.kill())
