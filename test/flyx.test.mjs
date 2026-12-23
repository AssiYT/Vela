import test from 'node:test'
import assert from 'node:assert/strict'
import {flyxEnv,flyxAddress,verifyFlyx,readFlyxStats} from '../server/flyx.mjs'

test('only an explicit opt-out disables exact file checkpoints',()=>{
 const env={VELA_MTP_VOCAB:'foreign',VELA_FILE_CHECKPOINTS:'auto'}
 assert.equal(flyxEnv('temp','fresh',env).VELA_MTP_VOCAB,'98304+spare')
 const off=flyxEnv('temp','fresh',{...env,VELA_FILE_CHECKPOINTS:'0'})
 assert.equal(off.VELA_MTP_VOCAB,'98304+eos')
 assert.equal(off.VELA_FILE_CHECKPOINTS,undefined)
 assert.equal(off.VELA_SHARED_PREFIX,'0')
 assert.equal(off.VELA_DENSE16,'1')
 assert.equal(off.VELA_OVERLAP_LOAD,'1')
 assert.equal(flyxEnv('temp','fresh',{VELA_OVERLAP_LOAD:'0'}).VELA_OVERLAP_LOAD,'0')
 assert.equal(flyxEnv('temp','fresh',{VELA_OVERLAP_LOAD:'512'}).VELA_OVERLAP_LOAD,'1')
 const generic=flyxEnv('temp','fresh',{...env,VELA_DENSE16:'0'})
 assert.equal(generic.VELA_DENSE16,'0')
 assert.equal(generic.VELA_SHARED_PREFIX,'1')
 assert.equal(off.VELA_PREFILL_STREAM,'1')
 const stalled=flyxEnv('temp','fresh',{...env,VELA_PREFILL_STREAM:'0'})
 assert.equal(stalled.VELA_PREFILL_STREAM,'0')
 assert.equal(stalled.VELA_DENSE16,'1')
 assert.equal(flyxEnv('temp','fresh',{...env,VELA_DENSE16:'x',VELA_PREFILL_STREAM:'x'}).VELA_PREFILL_STREAM,'1')
 assert.equal(flyxEnv('temp','fresh',env).VELA_SHARED_PREFIX,'1')
 const partial=flyxEnv('temp','fresh',{...env,VELA_SHARED_PREFIX:'0'})
 assert.equal(partial.VELA_SHARED_PREFIX,'0')
 assert.equal(partial.VELA_MTP_VOCAB,'98304+spare')
})

test('FLYX uses a private loopback port and an isolated offline environment',()=>{
 const env=flyxEnv('temp','fresh',{HF_HUB_CACHE:'elsewhere',APPDATA:'real',FLYX_BACKEND_DIR:'external',Path:'bin',VELA_API_KEY:'secret',HF_TOKEN:'secret',FLYX_API_KEY:'secret'})
 assert.equal(env.FLYX_API_KEY,'fresh')
 assert.equal(env.HF_HUB_OFFLINE,'1')
 assert.equal(env.HF_HUB_CACHE,'temp')
 assert.equal(env.APPDATA,'temp')
 assert.equal(env.Path,'bin')
 assert.equal(env.FLYX_BACKEND_DIR,undefined)
 assert.equal(JSON.stringify(env).includes('secret'),false)
 assert.equal(flyxAddress('flyx-server: listening on http://0.0.0.0:80,'),undefined)
 assert.equal(flyxAddress('flyx-server: listening on http://127.0.0.1:63001, the dashboard at ...'),'http://127.0.0.1:63001')
})
test('unverified or unauthenticated engine cannot receive inference requests',async t=>{
 let server={pid:345,api_key_required:true,cors:{any:false,loopback:false}}
 t.mock.method(globalThis,'fetch',async(url,params)=>{
  const health=url.endsWith('/health')
  assert.equal(params.headers.authorization,health?undefined:'Bearer key')
  assert.equal(params.redirect,'error')
  return Response.json(health?{status:'ok',loaded:true}:{server})
 })
 assert.equal(await verifyFlyx('http://127.0.0.1','key',345),true)
 await assert.rejects(verifyFlyx('http://127.0.0.1','key',123))
 server.api_key_required=false
 await assert.rejects(verifyFlyx('http://127.0.0.1','key',345))
})
test('only timing rows for the current response are used and missing telemetry does not discard an answer',async t=>{
 const stats={}
 const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({recent:[{id:'old',decode_tok_s:333},{id:'correct',output_tokens:91,decode_ms:500,decode_tok_s:180,tokens_per_round:4.5,accepted_drafts:70,drafted:95}]}))
 await readFlyxStats('http://127.0.0.1','key','correct',stats)
 assert.equal(stats.tps,180)
 assert.equal(stats.decoded,91)
 assert.equal(stats.perRound,4.5)
 assert.equal(stats.accepted,70)
 mock.mock.mockImplementation(async()=>{throw Error('unavailable')})
 const empty={}
 await readFlyxStats('http://127.0.0.1','key','new',empty)
 assert.deepEqual(empty,{})
})
