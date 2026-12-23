#!/usr/bin/env node
/*
  From Vela's root in PowerShell, with the Vela model unloaded:

    $engine = "$env:APPDATA\mnemo\llama-server\b12986\cuda\llama-server.exe"
    $model = "$env:USERPROFILE\Mnemo Models\Qwen3.8-27B-UD-Q3_K_XL.gguf"
    node bench/engine.mjs --engine $engine --model $model --out plain.json --quick
    node bench/engine.mjs --engine $engine --model $model --out mtp3.json --quick --extra '["--spec-type","draft-mtp","--spec-draft-n-max","3"]'

  Remove --quick for three rotated rounds per size. Repeat with draft depths 1, 2,
  3 and 4 on the same MTP-capable model. Extra CLI flags replace matched defaults
  and otherwise append. Keep other settings constant. Uses only this local server.
  --self-test checks fixtures, option handling, SSE and grading without a server.

  Fresh/replay labels describe the requests, not guaranteed cache behavior. Use
  observed cachedTokens, promptTokens and cacheFraction. Replays are exact repeats,
  a best case for prefix reuse. The check compares parsed edits and the resulting
  source. No generated code is executed. Failed or truncated replies stay in rows.
  Compare end-to-end ms at matched input/output lengths and correctness, separating
  cold load, prefill and steady decode. This is a timing control, not a coding eval.
*/
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync,readFileSync, statSync, writeFileSync, renameSync } from 'node:fs'
import { createServer } from 'node:net'
import { basename, dirname,isAbsolute, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import assert from 'node:assert/strict'

const defaults = {
  '-c':'24576', '-np':'1', '-ngl':'auto', '--no-webui':null, '--no-context-shift':null,
  '--jinja':null, '--no-mmproj':null, '--cache-ram':'512', '-fa':'on', '-ctk':'q8_0',
  '-ctv':'q8_0', '--fit-target':'384', '--ctx-checkpoints':'12', '--reasoning':'off'
}
const aliases = {
  '--ctx-size':'-c', '--parallel':'-np', '--gpu-layers':'-ngl', '--n-gpu-layers':'-ngl',
  '--flash-attn':'-fa', '--cache-type-k':'-ctk', '--cache-type-v':'-ctv'
}
function flags(extra) {
  if (!Array.isArray(extra) || extra.some(x => typeof x !== 'string' && typeof x !== 'number')) {
    throw Error('--extra must be a JSON array of flags and arguments.')
  }
  const opts = {...defaults}
  const entries = extra.map(String)
  for (let i=0; i<entries.length; i++) {
    const [arg, inline] = entries[i].split(/=(.*)/s)
    const name = aliases[arg] || arg
    if (!/^-{1,2}[\w-]+$/.test(name) ||
        /^--?(?:host|port|listen|api-key.*|model.*|m|a|alias|webui.*|path|rpc|ssl.*|hf.*|repo|router|tools.*|plugins?.*|config.*|preset.*|url|endpoint|log-file|version|help)$/i.test(name)) {
      throw Error('Unsupported engine override: '+arg)
    }
    const value = inline ?? (entries[i+1] && !/^-[A-Za-z-]/.test(entries[i+1]) ? entries[++i] : null)
    if (name === '-np' && value !== '1') throw Error('The benchmark requires one slot.')
    if (value === null && defaults[name]) throw Error('Missing value for '+name)
    opts[name] = value
  }
  return Object.entries(opts).flatMap(([name,value]) => value === null ? [name] : [name,value])
}

const sizes = [800,4000,10000]
const sampler = {temperature:0.2,top_p:0.95,top_k:40,min_p:0,repeat_penalty:1,seed:42,
  max_tokens:256,cache_prompt:true,chat_template_kwargs:{enable_thinking:false}}
const hash = text => createHash('sha256').update(text).digest('hex')
const round = value => Math.round(value*100)/100
const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8').replace(/\r\n/g,'\n')
const app = source('starter/app.js')
const corpus = ['starter/index.html','starter/style.css','starter/landscape.js','server/checks.mjs','server/agent.mjs']
  .map(path=>'\nFile '+path+':\n'+source(path)).join('\n')
const expected = [
  ['const durations = [25, 5, 15]', 'const durations = [30, 6, 20]'],
  ["document.title = time + ' · Still'", "document.title = time + ' · Focus'"],
  ['interval = setInterval(tick, 250)', 'interval = setInterval(tick, 200)']
].map(([find,replace])=>({path:'app.js',find,replace}))
const target = expected.reduce((code,{find,replace}) => {
  if (code.split(find).length !== 2) throw Error('Starter fixture changed: '+find)
  return code.replace(find, replace)
},app)
const excerpt = app.slice(0,app.indexOf(expected[2].find)+expected[2].find.length+20)
function messages(pair,context) {
  return [
    {role:'system',content:pair+' | Vela coding workspace. Reply only with compact tool JSON: {"edits":[{"path":"app.js","find":"exact original statement","replace":"replacement statement"}],"summary":"Updated the timer."}. No markdown. No added keys.'},
    {role:'user',content:'Read-only project context (excerpts):\n'+context+
      '\nEditable file app.js (excerpt):\n'+excerpt+
      '\nMake exactly three single-statement edits to app.js in this order. Change the durations array to [30, 6, 20]. Change the document title suffix from Still to Focus. Change the tick interval from 250 to 200 milliseconds. Use each complete statement as find and replace with no leading indentation, newline or semicolon. Preserve single quotes and all existing spacing. Use the example summary verbatim.'}
  ]
}
function grade(text) {
  let obj
  try { obj=JSON.parse(text) } catch { return {json:false,correct:false,exact:false} }
  const exact = isDeepStrictEqual(obj,{edits:expected,summary:'Updated the timer.'})
  let code=app, correct=Array.isArray(obj?.edits) && obj.edits.length===3 &&
    Object.keys(obj).every(k=>k==='edits'||k==='summary') && typeof obj.summary==='string'
  if (correct) for (const edit of obj.edits) {
    if (edit?.path!=='app.js' || !edit.find || typeof edit.find!=='string' || typeof edit.replace!=='string' ||
      Object.keys(edit).length!==3 || code.split(edit.find).length!==2) { correct=false; break }
    code=code.replace(edit.find,()=>edit.replace)
  }
  return {json:true,correct:correct && code===target,exact}
}

// Use llama.cpp's own tokenizer rather than a character-to-token constant.
// Reserve approximate chat-template overhead, then record actual usage per row.
async function contexts(post) {
  async function count(content) {
    const res = await post('/tokenize',{content,add_special:false,parse_special:false})
    const t = (await res.json()).tokens
    if (!Array.isArray(t)) throw Error('Missing /tokenize response.')
    return t.length
  }
  const base = (await count(messages('A','').map(m=>m.content).join('\n'))) + 20
  const total = await count(corpus)
  const results = {}
  for (const size of sizes) {
    const wanted = Math.max(0,size-base)
    let cut = Math.floor(corpus.length*wanted/total)
    for (let pass=0; pass<3 && cut>0; pass++) {
      const current = await count(corpus.slice(0,cut))
      if (Math.abs(current-wanted)<20 || cut>=corpus.length || current===0) break
      cut=Math.min(corpus.length, Math.round(cut*wanted/current))
    }
    results[size]=corpus.slice(0,cut).replace(/\s*\S*$/,'')
  }
  return results
}

async function stream(res, start) {
  let text='', pending='', firstMs=null, finish=null
  const usage={}, timings={}
  function line(s) {
    if (!s.startsWith('data:')) return
    const data=s.slice(5).trim()
    if (!data || data==='[DONE]') return
    const p=JSON.parse(data)
    if (p.error) throw Error(p.error.message ?? 'llama.cpp response error')
    const choice=p.choices?.[0]
    if (choice?.delta?.content) {
      firstMs ??= round(performance.now()-start)
      text+=choice.delta.content
    }
    finish=choice?.finish_reason ?? finish
    Object.assign(usage,p.usage)
    Object.assign(timings,p.timings)
  }
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    const lines=(pending+chunk).split('\n')
    pending=lines.pop()
    for (const s of lines) line(s)
  }
  line(pending)
  const ms=round(performance.now()-start)
  const cachedTokens=timings.cache_n ?? usage.prompt_tokens_details?.cached_tokens ?? null
  const prefillTokens=timings.prompt_n ?? null
  const promptTokens=(cachedTokens!=null && prefillTokens!=null) ? cachedTokens+prefillTokens : usage.prompt_tokens ?? null
  const outputTokens=usage.completion_tokens ?? timings.predicted_n ?? null
  const n_draft=timings.draft_n ?? timings.n_draft ?? null
  const n_draft_accepted=timings.draft_n_accepted ?? timings.n_draft_accepted ?? null
  const decodeMs=timings.predicted_ms ?? null
  const tps=timings.predicted_per_second ?? (decodeMs && outputTokens ? outputTokens*1000/decodeMs : null)
  return {ms,firstMs,prefillMs:timings.prompt_ms ?? null,decodeMs,tps,finish,
    promptTokens,cachedTokens,prefillTokens,outputTokens,
    cacheFraction:promptTokens && cachedTokens!=null ? cachedTokens/promptTokens : null,
    n_draft,n_draft_accepted,acceptance:n_draft && n_draft_accepted!=null ? n_draft_accepted/n_draft : null,
    bytes:Buffer.byteLength(text),responseHash:hash(text),...grade(text),text}
}

function guard(engine) {
  const names = new Set(['llama-server',basename(engine).replace(/\.exe$/i,'').toLowerCase()])
  const windows=process.platform==='win32'
  const out=execFileSync(windows?'tasklist.exe':'ps',windows?['/FO','CSV','/NH']:['-A','-o','comm='],
    {windowsHide:true,encoding:'utf8',timeout:12000,maxBuffer:8*1024*1024})
  const active=out.split(/\r?\n/).some(line=>{
    const command=windows ? line.match(/^"([^"]+)"/)?.[1] : basename(line.trim())
    return command && names.has(command.replace(/\.exe$/i,'').toLowerCase())
  })
  if (active) throw Error('A llama-server is already running. Unload the Vela model or close the other server before benchmarking.')
}
async function freePort() {
  const s=createServer()
  await new Promise((ok,no)=>s.once('error',no).listen(0,'127.0.0.1',ok))
  const port=s.address().port
  await new Promise(ok=>s.close(ok))
  return port
}
function medians(rows) {
  const median=key=>{
    const values=rows.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b)
    const n=values.length
    return n ? round((values[(n-1)>>1]+values[n>>1])/2) : null
  }
  return {runs:rows.length,correct:rows.filter(r=>r.correct).length,exact:rows.filter(r=>r.exact).length,
    ...Object.fromEntries(['ms','firstMs','decodeMs','tps','promptTokens','cachedTokens','outputTokens',
      'n_draft','n_draft_accepted','acceptance'].map(k=>[k,median(k)]))}
}
async function run({engine,model,out,extra='[]',quick=false,parity=false,memory=false,long=false}) {
  if (!engine || !model || !out || !isAbsolute(engine) || !isAbsolute(model) ||
    !statSync(engine).isFile() || !statSync(model).isFile() || !/\.gguf$/i.test(model) || !/\.json$/i.test(out)) {
    throw Error('Supply absolute --engine and --model paths, plus --out results.json. See --help.')
  }
  const opts=flags(JSON.parse(extra))
  const port=await freePort()
  const origin='http://127.0.0.1:'+port, key=randomUUID()
  const headers={'content-type':'application/json',authorization:'Bearer '+key}
  const controller=new AbortController()
  const signal=controller.signal
  const stop=()=>controller.abort(Error('Benchmark interrupted.'))
  const rounds=quick ? 1 : 3
  const output=resolve(out)
  const result={version:1,started:new Date().toISOString(),node:process.version,
    engine:basename(engine),engineHash:hash(readFileSync(engine)),model:basename(model),modelBytes:statSync(model).size,
    flags:opts,rounds,sampler,expected,rows:[],complete:false,
    libraryHashes:Object.fromEntries(['ggml-cuda.dll','llama-server-impl.dll','llama-common.dll','llama.dll'].map(name=>[name,resolve(dirname(engine),name)]).filter(([,p])=>existsSync(p)).map(([k,p])=>[k,hash(readFileSync(p))])),
    overrides:Object.fromEntries(['VELA_SKIP_UNUSED_SAMPLER','VELA_CUDA_IQ3_MIN','VELA_CUDA_IQ4_MIN','GGML_CUDA_GRAPH_CHUNK_SIZE','VELA_ADAPTIVE_MTP','VELA_MTP_SKIP_TAIL'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))}
  function save() {
    const temp=output+'.'+randomUUID()+'.tmp'
    writeFileSync(temp, JSON.stringify(result,null,2)+'\n')
    renameSync(temp,output)
  }
  guard(engine)
  save()
  const start=performance.now()
  const child=spawn(engine,[...opts,'-m',model,'-a','vela','--host','127.0.0.1','--port',String(port),'--api-key',key],
    {windowsHide:true,stdio:['ignore','pipe','pipe']})
  let log=''
  child.stdout.on('data',data=>{ log=(log+data).slice(-180000) })
  child.stderr.on('data',data=>{ log=(log+data).slice(-180000) })
  const recordVRAM=()=>{
    try{
      const sample=execFileSync('nvidia-smi.exe',['--query-gpu=memory.used,memory.free,utilization.gpu','--format=csv,noheader,nounits'],{windowsHide:true,encoding:'utf8',timeout:3000}).trim().split(/, */).map(Number)
      return {used:sample[0],free:sample[1],util:sample[2]}
    }catch{return {}}
  }
  const kill=()=>{ if (child.pid && child.exitCode==null && child.signalCode==null) child.kill('SIGKILL') }
  process.once('exit',kill)
  for(const name of ['SIGINT','SIGTERM','SIGHUP','SIGBREAK']) process.on(name,stop)
  const closed = new Promise(done=>{
    child.once('error',e=>controller.abort(e))
    child.once('close',code=>{
      controller.abort(Error('Engine exited ('+code+'). '+log.slice(-1200).replaceAll(key,'[redacted]')))
      done()
    })
  })
  async function post(path,payload) {
    signal.throwIfAborted()
    const res=await fetch(origin+path,{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(long?300000:90000)])})
    if(!res.ok) throw Error(path+' HTTP '+res.status+' '+(await res.text()).slice(0,400))
    return res
  }
  async function completion(messages,max=sampler.max_tokens) {
    const start=performance.now()
    const res=await post('/v1/chat/completions',{...sampler,max_tokens:max,model:'vela',messages,stream:true,stream_options:{include_usage:true}})
    return stream(res,start)
  }
  try {
    console.log('Loading',result.model,opts.join(' '))
    for (;;) {
      signal.throwIfAborted()
      if (performance.now()-start>120000) throw Error('Model startup timed out.')
      const health=await fetch(origin+'/health',{headers,redirect:'error',signal:AbortSignal.timeout(1200)}).catch(()=>null)
      await health?.body?.cancel()
      if (health?.ok) break
      await sleep(200)
    }
    result.loadMs=round(performance.now()-start)
    result.gpuMemoryMiB=recordVRAM()
    result.allocation=log.split(/\r?\n/).filter(l=>/GPU model|CUDA\d+ .*(size|buffer)|KV buffer size|offloaded \d+|n_ctx\s+=|n_rs_seq|n_ctx_per_seq\s+=|n_ubatch\s+=|flash_attn\s+=|offload failed|Vela calibrated|compute buffer size/i.test(l)).map(l=>l.trim().replaceAll(key,'[redacted]')).slice(-42)
    result.adaptive=log.includes('Vela calibrated MTP horizon enabled')
    result.serverContext=(await (await fetch(origin+'/props',{headers,signal})).json()).default_generation_settings?.n_ctx
    result.gpuLayers=log.match(/offloaded\s+(\d+\/\d+)\s+layers/i)?.[1] ?? null
    result.build=log.match(/(?:^|\n).*?\bbuild[: =]+(\d+[^\r\n]*)/i)?.[1]?.slice(0,120) ?? null
    const warm=await completion([{role:'user',content:'Reply with the word ready.'}],12)
    result.warm={ms:warm.ms,firstMs:warm.firstMs,outputTokens:warm.outputTokens}
    if(long){
      const {makeCase}=await import('./long.mjs')
      const target=Math.min(result.serverContext-1100,Number(process.env.VELA_LONG_TARGET)||Math.floor(result.serverContext*.9))
      const count=async c=>(await (await post('/tokenize',{content:c.messages.map(m=>m.content).join('\n'),add_special:false,parse_special:false})).json()).tokens.length
      let sections=60
      for(let i=0;i<3;i++){
        const n=await count(makeCase({sections}))
        if(Math.abs(target-n)<140)break
        sections=Math.max(3,Math.floor(sections*target/n))
      }
      for(const position of (quick?['middle']:['middle','early','end'])){
        const fixture=makeCase({position,sections})
        const sliced=process.env.VELA_SLICE==='1'
        const selected=sliced?(await import('./trace-slice.mjs')).traceSlice(fixture.messages):fixture.messages
        const sample=await completion(selected,220)
        result.slice=sliced
        const {json,correct,exact,...stats}=sample
        result.rows.push({position,sections,...stats,...fixture.grade(sample.text),after:recordVRAM(),expected:fixture.expected})
        console.log(position,sections,sample.promptTokens,sample.cachedTokens,sample.firstMs,fixture.grade(sample.text).detail)
        save()
      }
      result.complete=true
      save()
      return
    }
    if(memory){
      result.afterWarmMiB=recordVRAM()
      result.complete=true
      save()
      console.log('Context trial',result.gpuLayers,result.gpuMemoryMiB,result.afterWarmMiB)
      return
    }
    if(parity){
      // Raw completions let us compare generated token IDs as well as decoded text.
      // The fixed synthetic prefixes cover fresh, cached, divergent, and partial batches.
      const inputs=[
        ['code','// Use TypeScript to debounce a callback.\nexport function debounce<T extends (...args: any[]) => void>(',192],
        ['prose','Three useful tests for a time zone picker in a booking app are:\n1.',148],
        ['short','The first five words in this sentence are',4],
        ['repeat','const days = [0,1,2,3,4,5,6];\n'.repeat(40)+'export function average(values) {',112],
        ['reuse','const days = [0,1,2,3,4,5,6];\n'.repeat(40)+'export function max(values) {',112],
        ['long',corpus.slice(0,16000)+'\n// index.ts\nexport function sum(items: number[]) {',112],
        ['same',corpus.slice(0,16000)+'\n// index.ts\nexport function sum(items: number[]) {',112]
      ]
      for (const [label,prompt,n_predict] of inputs) {
        const row=await (await post('/completion',{...sampler,prompt,n_predict,max_tokens:n_predict,temperature:0,return_tokens:true,stream:false})).json()
        if(!row.tokens?.length)throw Error('Missing token IDs for '+label)
        const t=row.timings
        result.rows.push({label,tokenHash:hash(JSON.stringify(row.tokens)),textHash:hash(row.content),count:row.tokens.length,
          n_draft:t.draft_n,n_draft_accepted:t.draft_n_accepted,tps:t.predicted_per_second,
          decodeMs:t.predicted_ms,prefillMs:t.prompt_ms,cachedTokens:t.cache_n,firstTokens:row.tokens.slice(0,6)})
        save()
      }
      result.complete=true
      save()
      console.log('Token parity records saved',output)
      return
    }
    const context=await contexts(post)
    const measured=performance.now()
    for (let r=0;r<rounds;r++) for (let i=0;i<sizes.length;i++) {
      const size=sizes[(i+r)%sizes.length]
      // Unique initial token per pair prevents accidental carryover between rounds.
      // Keep cache_prompt enabled on both requests so the first can populate the slot.
      const pair=String.fromCharCode(65+r*sizes.length+i)
      const input=messages(pair,context[size])
      const promptHash=hash(JSON.stringify(input))
      for (const phase of ['fresh','replay']) {
        const row={target:size,round:r+1,pair,phase,promptHash,...await completion(input)}
        result.rows.push(row)
        console.log(pair,size,phase,row.correct?'ok':'FAIL',row.ms+' ms',row.firstMs+' first',
          row.outputTokens+' out',Math.round(row.tps??0)+' t/s',row.cachedTokens+'/'+row.promptTokens+' cached',
          row.n_draft_accepted+'/'+row.n_draft+' drafts')
        save()
      }
    }
    result.batteryMs=round(performance.now()-measured)
    result.summary=sizes.flatMap(target=>['fresh','replay'].map(phase=>({target,phase,
      ...medians(result.rows.filter(row=>row.target===target && row.phase===phase))})))
    result.complete=true
    save()
    console.table(result.summary)
    console.log('Saved',output)
  } finally {
    kill()
    await closed
    process.removeListener('exit',kill)
    for(const name of ['SIGINT','SIGTERM','SIGHUP','SIGBREAK']) process.removeListener(name,stop)
  }
}

async function selfTest() {
  const args=flags(['--ctx-size',16384,'-ctk','f16','--spec-type','draft-mtp','--spec-draft-n-max','3'])
  assert.deepEqual(args.slice(0,2),['-c','16384'])
  assert.equal(args[args.indexOf('-ctk')+1],'f16')
  assert.throws(()=>flags(['--host','0.0.0.0']))
  assert.throws(()=>flags(['--api-key=other']))
  const text=JSON.stringify({edits:expected,summary:'Updated the timer.'})
  assert.equal(grade(text).exact,true)
  assert.equal(grade(text.replace('[30','[40')).correct,false)
  assert.equal(grade(text.slice(0,-1)).correct,false)
  const raw=[
    {choices:[{delta:{content:text.slice(0,17)}}]},
    {choices:[{delta:{content:text.slice(17)},finish_reason:'stop'}]},
    {usage:{completion_tokens:111},timings:{cache_n:790,prompt_n:10,predicted_ms:1000,draft_n:99,draft_n_accepted:73}}
  ].map(p=>'data: '+JSON.stringify(p)+'\r\n\r\n').join('')+'data: [DONE]'
  const row=await stream(new Response(raw),performance.now())
  assert.equal(row.correct,true)
  assert.equal(row.promptTokens,800)
  assert.equal(row.cacheFraction,790/800)
  assert.equal(row.n_draft_accepted,73)
  assert.equal(row.tps,111)
  assert.equal(medians([row]).correct,1)
  const c=await contexts(async (_,p)=>Response.json({tokens:Array(Math.ceil(p.content.length/3))}))
  assert.ok(c[800].length<c[4000].length && c[4000].length<c[10000].length)
  console.log('Fixture, grader, flags, sizing, streaming and accounting passed. No engine was started.')
}

try {
  const {values}=parseArgs({options:{
    engine:{type:'string'},model:{type:'string'},out:{type:'string'},extra:{type:'string'},
    quick:{type:'boolean'},parity:{type:'boolean'},memory:{type:'boolean'},long:{type:'boolean'},'self-test':{type:'boolean'},help:{type:'boolean'}
  }})
  if(values.help) console.log(readFileSync(import.meta.filename,'utf8').split('/*')[1].split('*/')[0])
  else if(values['self-test']) await selfTest()
  else await run(values)
} catch(e) {
  console.error(e.message)
  process.exitCode=1
}

