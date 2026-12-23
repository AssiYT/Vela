import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

// Exercise the real session and streaming logic without any driver or model.
test('a fatal GPU reply retires just its worker and the next request starts fresh',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'vela-recovery-'))
  const name='Qwen3.8-27B-UD-Q3_K_XL.gguf'
  writeFileSync(join(folder,name),'')
  const vars={VELA_MODELS:folder,VELA_LLAMA:process.execPath,VELA_TUNED_BINARY:process.execPath,
    VELA_FLYX_BINARY:process.execPath,VELA_MTP:'1',VELA_MTP_DEPTH:'5'}
  const prior=new Map(Object.keys(vars).map(k=>[k,process.env[k]]))
  Object.assign(process.env,vars)
  const id=new URL('../server/runtime.mjs?gpu-recovery',import.meta.url).href
  const fixture='data:text/javascript,'+encodeURIComponent([
    "import {EventEmitter} from 'node:events'",
    'export const children=[]',
    "export const detectTuned=async()=>true,flyxHeadroom=async()=>false,tunedProfile=()=>true,verifyFlyx=async()=>true,readFlyxStats=async()=>{},flyxAddress=()=> 'http://127.0.0.1:1234'",
    'export function launchFlyx(){',
    ' const p=new EventEmitter(); children.push(p); p.pid=100+children.length; p.stderr=new EventEmitter()',
    " p.kill=()=>{p.exitCode=1;queueMicrotask(()=>p.emit('close'))}",
    " queueMicrotask(()=>p.stderr.emit('data','ready'));return p",
    '}'
  ].join('\n'))
  const hook=registerHooks({resolve(s,c,next){
    if(c.parentURL===id&&['./flyx.mjs','./accelerator.mjs'].includes(s))return {url:fixture,shortCircuit:true}
    return next(s,c)
  }})
  t.after(()=>{
    hook.deregister()
    for(const [k,v] of prior)if(v==null)delete process.env[k];else process.env[k]=v
    rmSync(folder,{recursive:true,force:true})
  })
  const {children}=await import(fixture)
  const runtime=await import(id)
  t.after(()=>runtime.unload())
  runtime.selectEngine('flyx')
  const bad="the GPU's CUDA context failed (cudaErrorIllegalAddress: an illegal memory access was encountered)"
  const head='data: '+JSON.stringify({choices:[{delta:{content:'partial'}}]})+'\n'
  const events=[]
  const run=()=>runtime.infer(name,[],{contextSize:40960,delta:s=>events.push(s)})
  const success=()=>new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n')
  let respond=()=>new Response(head+'data: '+JSON.stringify({error:{message:bad}})+'\n')
  const unloads=[],requests=[]
  const telemetry=(running=0,queued=0,phase='idle')=>Response.json({
    server:{pid:children.at(-1).pid,api_key_required:true},state:{phase,running,queued}
  })
  let release=()=>telemetry()
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/v1/telemetry?recent=0')){
      unloads.push({url,...options})
      return release()
    }
    requests.push({url,...options})
    return respond()
  })
  await assert.rejects(run(),/GPU/)
  assert.equal(runtime.loaded(),undefined)
  assert.equal(runtime.loadedSize(),undefined)
  assert.equal(children.length,1)
  assert.equal(children[0].exitCode,1)
  assert.deepEqual(events,['partial'])
  respond=success
  assert.equal((await run()).text,'OK')
  assert.equal(children.length,2)
  respond=()=>new Response('input too long',{status:400})
  await assert.rejects(run(),/400/)
  assert.equal(runtime.loaded(),name)
  assert.equal(children[1].exitCode,undefined)
  respond=()=>new Response(JSON.stringify({error:{message:bad}}),{status:500})
  await assert.rejects(run(),/GPU/)
  assert.equal(runtime.loaded(),undefined)
  assert.equal(children[1].exitCode,1)
  respond=success
  assert.equal((await run()).text,'OK')
  assert.equal(children.length,3)
  const delayed=Promise.withResolvers(),started=Promise.withResolvers()
  respond=()=>{started.resolve();return delayed.promise}
  const late=run()
  await started.promise
  assert.equal(unloads.length,0,'A faulted CUDA context must be retired immediately')
  const releasing=Promise.withResolvers()
  const poll=[()=>releasing.promise,()=>telemetry(),()=>telemetry(0,1),()=>telemetry(),()=>telemetry()]
  release=()=>poll.shift()()
  const finished=runtime.unload()
  assert.equal(runtime.unload(),finished)
  assert.equal(runtime.loaded(),undefined)
  assert.equal(unloads.length,1)
  assert.equal(unloads[0].method??'GET','GET')
  assert.equal(unloads[0].url,'http://127.0.0.1:1234/v1/telemetry?recent=0')
  assert.equal(unloads[0].redirect,'error')
  assert.equal(unloads[0].headers.authorization,requests.at(-1).headers.authorization)
  assert.equal(unloads[0].signal.aborted,false)
  assert.equal(children[2].exitCode,undefined)
  respond=success
  const abort=new AbortController()
  const interrupted=runtime.infer(name,[],{signal:abort.signal,contextSize:40960})
  abort.abort()
  await assert.rejects(interrupted,{name:'AbortError'})
  const queued=run()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(children.length,3,'A second worker must wait for the first to close')
  assert.equal(children[2].exitCode,undefined)
  releasing.resolve(telemetry(1,0,'decode'))
  await finished
  assert.equal(unloads.length,5,'Running and queued work must both drain, with two quiet observations')
  assert.equal(unloads[0].signal.aborted,true)
  assert.equal(children[2].exitCode,1)
  assert.equal((await queued).text,'OK')
  delayed.resolve(new Response(bad,{status:500}))
  await assert.rejects(late,/GPU/)
  assert.equal(runtime.loaded(),name)
  assert.equal(children[3].exitCode,undefined)
  children[3].emit('close')
  assert.equal(runtime.loadedSize(),undefined)

  const stopped=AbortSignal.abort()
  await assert.rejects(runtime.warmForLookup(name,stopped),{name:'AbortError'})
  assert.equal(await runtime.warmForLookup('api:example'),0)
  assert.equal(children.length,4)
  const notify=[]
  const priorLoadMs=await runtime.warmForLookup(name,undefined,s=>notify.push(s),40960)
  assert.ok(priorLoadMs>0)
  assert.equal(children.length,5)
  assert.equal(notify.length,1)
  assert.equal(await runtime.warmForLookup(name),0)
  const reply=await runtime.infer(name,[],{contextSize:40960,priorLoadMs})
  assert.equal(children.length,5)
  assert.ok(reply.stats.loadMs>=Math.round(priorLoadMs))
  assert.ok(reply.stats.ms>=reply.stats.loadMs)
  release=()=>{throw Error('connection lost')}
  await runtime.unload()
  assert.equal(children[4].exitCode,1)

  // A natural close while awaiting a response cannot kill the next worker.
  assert.equal((await run()).text,'OK')
  const lateRelease=Promise.withResolvers()
  release=()=>lateRelease.promise
  const closing=runtime.unload()
  children[5].emit('close')
  await closing
  assert.equal((await run()).text,'OK')
  lateRelease.resolve(new Response('{}'))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(children[5].exitCode,undefined)
  assert.equal(children[6].exitCode,undefined)
  release=()=>telemetry()
})

