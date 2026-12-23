import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {downloadModel} from '../desktop/model-download.mjs'

// Keep the production API pinned. Only the in-memory copy gets a toy payload.
const name='Qwen3.8-27B-UD-Q3_K_XL.gguf'
const url='https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/4af51b3542f775b0a8e4b310bfb3f17e01c306c9/'+name
const cdn='https://us.aws.cdn.hf.co/xet-bridge-us/model?signature=never-print'
const data=Buffer.from([71,71,85,70,0,255,1,125,2,254,127,10])
const code=fs.readFileSync(new URL('../desktop/model-download.mjs',import.meta.url),'utf8')
const toy=code.replace('const size=13146393504','const size='+data.length)
  .replace('7b20f0679da6f5c6ec7971e241630f44fe1e123e5c99bfea90c433268b355723',createHash('sha256').update(data).digest('hex'))
const {downloadModel:install}=await import('data:text/javascript;base64,'+Buffer.from(toy).toString('base64'))
const redirect=location=>new Response(null,{status:302,headers:{location}})
const stream=()=>new Response(new ReadableStream({start(out){
  out.enqueue(data.subarray(0,4))
  out.enqueue(data.subarray(4))
  out.close()
}}))

function fixture(t){
  const tmp=fs.realpathSync.native(os.tmpdir())
  const parent=fs.mkdtempSync(path.join(tmp,'vela-download-'))
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync.native(parent)),tmp)
    assert.match(path.basename(parent),/^vela-download-[\w-]+$/)
    fs.rmSync(parent,{recursive:true,force:true})
  })
  const folder=path.join(parent,'Vela Models'),target=path.join(folder,name)
  const calls=[]
  const mock={parent,folder,target,calls,respond:()=>{throw Error('Unexpected request')}}
  t.mock.method(globalThis,'fetch',async(addr,options)=>{
    calls.push({url:addr.href,options})
    return mock.respond(addr.href,options)
  })
  return mock
}

test('streams pinned model via manual HF redirects and publishes only verified bytes',async t=>{
  const f=fixture(t),progress=[]
  const bridge='https://cas-bridge.xethub.hf.co/blob'
  f.respond=addr=>addr===url?redirect(bridge):addr===bridge?redirect(cdn):stream()
  const result=await install({parent:f.parent,progress:n=>{
    assert.ok(!fs.existsSync(f.target))
    assert.match(fs.readdirSync(f.folder)[0],/^\.[0-9a-f-]{36}\.part$/)
    progress.push(n)
  }})
  assert.equal(result,f.folder)
  assert.deepEqual(progress,[4,data.length])
  assert.deepEqual(f.calls.map(c=>c.url),[url,bridge,cdn])
  for(const {options} of f.calls){
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'manual')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.deepEqual(options.headers,{'Accept-Encoding':'identity'})
  }
  assert.deepEqual(fs.readdirSync(f.folder),[name])
  assert.deepEqual(fs.readFileSync(f.target),data)
  await assert.rejects(install({parent:f.parent}),/already exists/)
  assert.equal(f.calls.length,3)
})

test('checks space for the actual pinned size before any request',async t=>{
  const f=fixture(t)
  t.mock.method(fs,'statfsSync',()=>({bavail:13146393503n,bsize:1n}))
  await assert.rejects(downloadModel({parent:f.parent}),/13\.2 GB/)
  assert.equal(f.calls.length,0)
  assert.deepEqual(fs.readdirSync(f.folder),[])
})

test('never follows external, credentialed, downgraded or unbounded redirects',async t=>{
  const f=fixture(t)
  for(const bad of ['https://huggingface.co.example.org/a','https://cdn.hf.co.example.org/a',
    'https://huggingface.co@evil.example/a','https://user:pass@huggingface.co/a',
    'https://huggingface.co:8443/x','http://huggingface.co/a','//127.0.0.1/x','file:///tmp/x']){
    const before=f.calls.length
    f.respond=()=>redirect(bad)
    await assert.rejects(install({parent:f.parent}),/unsupported redirect/)
    assert.equal(f.calls.length,before+1)
  }
  const before=f.calls.length
  f.respond=()=>redirect('/again')
  await assert.rejects(install({parent:f.parent}),/unsupported redirect/)
  assert.equal(f.calls.length,before+6)
  assert.deepEqual(fs.readdirSync(f.folder),[])
})

test('bad status, incorrect length, truncated, oversized and corrupt files leave no artifact',async t=>{
  const f=fixture(t)
  for(const response of [
    new Response(data,{status:206}),
    new Response(data,{headers:{'content-length':'100'}}),
    new Response(data.subarray(1)),
    new Response(Buffer.concat([data,Buffer.of(1)])),
    new Response(Buffer.alloc(data.length))
  ]){
    f.respond=()=>response
    await assert.rejects(install({parent:f.parent}),/host|size|SHA-256/)
    assert.deepEqual(fs.readdirSync(f.folder),[])
  }
})

test('network failures after a redirect do not reveal signed URLs',async t=>{
  const f=fixture(t)
  f.respond=addr=>{
    if(addr===url)return redirect(cdn)
    throw Error('Failed to access '+addr)
  }
  await assert.rejects(install({parent:f.parent}),error=>{
    assert.doesNotMatch(error.message,/signature|never-print|https:/)
    assert.equal(error.cause,undefined)
    return true
  })
  assert.equal(f.calls.length,2)
  assert.deepEqual(fs.readdirSync(f.folder),[])
})

test('abort before starting, during a write or before publication preserves existing files',async t=>{
  const f=fixture(t)
  await assert.rejects(install({parent:f.parent,signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(f.calls.length,0)
  f.respond=stream
  for(const cutoff of [4,data.length]){
    const controller=new AbortController()
    await assert.rejects(install({parent:f.parent,signal:controller.signal,
      progress:n=>{if(n===cutoff)controller.abort()}}),{name:'AbortError'})
    assert.deepEqual(fs.readdirSync(f.folder),[])
  }
})

test('a concurrent destination wins without being overwritten or deleted',async t=>{
  const f=fixture(t)
  f.respond=()=>{
    fs.writeFileSync(f.target,'other writer',{flag:'wx'})
    return stream()
  }
  await assert.rejects(install({parent:f.parent}),/already exists/)
  assert.deepEqual(fs.readdirSync(f.folder),[name])
  assert.equal(fs.readFileSync(f.target,'utf8'),'other writer')
})

test('cancellation reaches a pending request and removes its temporary file',async t=>{
  const f=fixture(t),controller=new AbortController()
  f.respond=(_,options)=>new Promise((resolve,reject)=>{
    options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})
    controller.abort()
  })
  await assert.rejects(install({parent:f.parent,signal:controller.signal}),{name:'AbortError'})
  assert.equal(f.calls.length,1)
  assert.deepEqual(fs.readdirSync(f.folder),[])
})

test('a replaced temporary path cannot publish or remove another file',async t=>{
  const f=fixture(t)
  f.respond=stream
  let replacement
  await assert.rejects(install({parent:f.parent,progress:n=>{
    if(n!==data.length)return
    replacement=path.join(f.folder,fs.readdirSync(f.folder)[0])
    fs.renameSync(replacement,path.join(f.parent,'moved'))
    fs.writeFileSync(replacement,Buffer.alloc(data.length),{flag:'wx'})
  }}),/changed before installation/)
  assert.deepEqual(fs.readFileSync(replacement),Buffer.alloc(data.length))
  assert.ok(!fs.existsSync(f.target))
})

test('a linked model folder is rejected before fetching or writing bytes',async t=>{
  const f=fixture(t)
  const other=path.join(f.parent,'elsewhere')
  fs.mkdirSync(other)
  fs.symlinkSync(other,f.folder,'junction')
  await assert.rejects(install({parent:f.parent}),/without links/)
  assert.deepEqual(fs.readdirSync(other),[])
  assert.equal(f.calls.length,0)
})
