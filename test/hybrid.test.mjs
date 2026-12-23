import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {fileURLToPath} from 'node:url'
import {hybridFlags,hybridOverride,verifyLayout,observe,sampleProblem} from '../server/hybrid.mjs'

test('Hybrid uses seven draft tokens only on the measured profile',async t=>{
 const old={...process.env}
 t.after(()=>{for(const key of ['VELA_MTP','VELA_MTP_DEPTH'])if(key in old)process.env[key]=old[key];else delete process.env[key]})
 process.env.VELA_MTP='1'
 process.env.VELA_MTP_DEPTH='5'
 const {engineSettings}=await import('../server/runtime.mjs')
 const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
 const profile=engineSettings(model,24576,'hybrid')
 assert.equal(profile.depth,7)
 assert.equal(profile.flags[profile.flags.indexOf('--spec-draft-n-max')+1],'7')
 assert.equal(engineSettings(model,24576).depth,5)
 assert.equal(engineSettings(model,40960,'hybrid').depth,5)
 assert.equal(engineSettings('other.gguf',24576,'hybrid').depth,0)
 process.env.VELA_MTP_DEPTH='2'
 assert.equal(engineSettings(model,24576,'hybrid').depth,2)
 process.env.VELA_MTP='0'
 assert.equal(engineSettings(model,24576,'hybrid').depth,0)
})
test('only selected FFN weight matrices move to the host',()=>{
 const pattern=new RegExp(hybridOverride.split('=')[0])
 const names=[]
 for(let i=0;i<65;i++)for(const part of ['ffn_gate','ffn_down','ffn_up','attn_gate','attn_qkv','ssm_out','ffn_norm']){
   const label='blk.'+i+'.'+part+'.weight'
   if(pattern.test(label))names.push(label)
 }
 assert.equal(names.length,51)
 assert(names.every(n=>n.includes('.ffn_')&&!n.includes('norm')&&!n.includes('blk.64.')))
 assert(!pattern.test('token_embd.weight'))
 assert(!pattern.test('blk.24.ffn_down.bias'))
 assert.equal(hybridFlags[hybridFlags.indexOf('-ot')+1],hybridOverride)
 assert.equal(hybridFlags[hybridFlags.indexOf('--load-mode')+1],'none')
})
test('unverified tensor layouts never opt into fixed placement',async()=>{
 await assert.rejects(verifyLayout(fileURLToPath(import.meta.url)),/layout/)
})
test('hybrid validates a quiet startup and leaves headroom while active',()=>{
 const good='46.3, 13522, 58.2, 17'
 assert.equal(sampleProblem(good,9000,true),undefined)
 assert.equal(sampleProblem('69, 2450, 266, 100',5400),undefined)
 for(const line of ['54,13500,30,8','43,13349,55,4','44,13900,50,51'])
   assert.ok(sampleProblem(line,7400,true))
 for(const line of ['73,2450,50,1','35,1590,70,30','50,3500,295,4','N/A,16000,1,1','',good+'\n'+good,'44,13000,22,101'])
   assert.ok(sampleProblem(line,7400))
 assert.ok(sampleProblem(good,1500))
 assert.ok(sampleProblem(good,5000,true))
})
function fake(){
 const s=new EventEmitter()
 s.stdout=new PassThrough()
 s.calls=0
 s.kill=()=>{s.calls++}
 return s
}
test('fragmented telemetry, closed streams and late sensor events stop only their owner',()=>{
 const s=fake(),errs=[]
 const close=observe(s,e=>errs.push(e),()=>8000)
 s.stdout.write('51.1, 21')
 s.stdout.write('00, 104, 7\r\n53,2200,106,38\n')
 assert.equal(errs.length,0)
 s.stdout.write('52, 1749, 112, 90\n')
 assert.match(errs[0].message,/memory/)
 s.emit('close')
 close()
 assert.equal(errs.length,1)
 assert.equal(s.calls,1)
 const b=fake()
 const stop=observe(b,e=>errs.push(e),()=>6000)
 stop()
 b.stdout.write('58, 1600, 57, 6\n')
 b.emit('close')
 assert.equal(errs.length,1)
 const c=fake()
 observe(c,e=>errs.push(e),()=>6000)
 c.emit('close')
 assert.match(errs[1].message,/monitoring unavailable/)
})
