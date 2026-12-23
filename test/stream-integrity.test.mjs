import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {rate} from '../ui/speed.js'
import {readFlyxStats} from '../server/flyx.mjs'

test('a stream must finish explicitly before even a valid-looking partial answer can be used', async t=>{
  const setup={VELA_MODEL:'fixture',VELA_BASE_URL:'https://fixture.invalid/v1',VELA_API_KEY:'',
    VELA_LLAMA:import.meta.filename+'.missing',VELA_TUNED_BINARY:''}
  const prior=new Map(Object.keys(setup).map(k=>[k,process.env[k]]))
  Object.assign(process.env,setup)
  t.after(()=>{for(const [k,v] of prior)if(v==null)delete process.env[k];else process.env[k]=v})
  const {infer,unload}=await import('../server/runtime.mjs?stream-test')
  t.after(unload)
  const text='{"answer":"café 🌱"}'
  const head='data: '+JSON.stringify({choices:[{delta:{content:text}}]})+'\r\n\r\n'
  let tail=''
  t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({
    start(controller){
      for (const byte of new TextEncoder().encode(head+tail)) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    }
  })))
  const call=()=>infer('api:fixture',[])
  await assert.rejects(call(),/stream ended/i)
  tail='data: {"usage":{"prompt_tokens":4,"completion_tokens":8}}\n\n'
  await assert.rejects(call(),/stream ended/i)
  tail='data: [DONE]'
  assert.equal((await call()).text,text)
  tail='data: {"choices":[{"finish_reason":"length"}]}'
  assert.equal((await call()).stats.stop,'length')
  tail='data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: {"usage":{"prompt_tokens":4,"completion_tokens":8}}'
  const result=await call()
  assert.equal(result.stats.stop,'stop')
  assert.equal(result.stats.output,8)
  assert.equal(result.text,text)
})

test('conflicting FLYX counts do not supply timing or overwrite the stream receipt',async t=>{
  const stats={output:379,cached:4}
  t.mock.method(globalThis,'fetch',async()=>Response.json({recent:[{
    id:'current',output_tokens:758,decode_ms:1856,decode_tok_s:408,reused_tokens:9
  }]}))
  await readFlyxStats('https://fixture.invalid','fixture','current',stats)
  assert.deepEqual(stats,{output:379,cached:4,decoded:758})
  assert.equal(rate([stats]),null)
})

test('the receipt hides contradictory historical rates and weights valid calls by decode time',()=>{
  const source=readFileSync(new URL('../ui/main.jsx',import.meta.url),'utf8')
  assert.match(source,/const tps=rate\(stats\)/)
  assert.match(source,/'Decode tok\/s':rate\(\[r\]\)/)
  assert.doesNotMatch(source,/'Decode tok\/s':r\.tps/)
  const fast={output:201,decoded:201,decodeTime:500,decodeMs:500,tps:400}
  const slow={output:151,decoded:151,decodeTime:1500,decodeMs:1500,tps:100}
  const bad={...fast,decoded:402}
  assert.equal(rate([fast,slow]),175)
  assert.equal(rate([bad]),null)
  assert.equal(rate([slow,bad]),null)
  assert.equal(rate([{output:1,decoded:2,tps:400}]),null)
})
