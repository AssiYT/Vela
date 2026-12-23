// Run from the source directory with Node 24+. Without arguments all checks are offline.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,statSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {launchFlyx,verifyFlyx,flyxAddress,readFlyxStats} from '../server/flyx.mjs'

const seed=143
const digest=x=>createHash('sha256').update(x).digest('hex')
const data=JSON.parse(readFileSync(new URL('./prefix-pair.json',import.meta.url)))
const requestBody=(messages,max)=>{
  const body={model:'vela',messages,max_tokens:max,temperature:0.2,top_p:0.95,seed,top_k:40,min_p:0,repeat_penalty:1,presence_penalty:0,frequency_penalty:0,chat_template_kwargs:{enable_thinking:false}}
  return JSON.stringify(body)
}

async function prompts(request){
 await request('warm',[{role:'user',content:'Reply with the word ready.'}],10)
 // Calibrate padding against the shipped template. The same 1-token text
 // controls length in the following groups. All inputs are synthetic.
 const words=['Iron','Cloud','Wood','Red','Orange','Blue','Tree','Apple','Star','River','Flower','Stone','Leaf','Green','Clock','Lake','Summer','Desk','Rose','Winter']
 const group=async (tag,reps,sizes)=>{
  const system='You write concise JavaScript. Ignore filler from BEGIN to END.\nBEGIN'+' dot'.repeat(reps)+' END\nPolicy '+tag+'. Output only code.'
  const input=(i,pad)=>[{role:'system',content:system},{role:'user',content:words[i]+' card. Write function label'+i+'(text) returning the first word of the given text, or an empty string. Ignore filler. BEGIN'+' dot'.repeat(pad)+' END'}]
  const first=await request(tag+'-cal',input(0,0),48)
  const base=first.input
  for(const [i,n] of sizes.entries()){
   const p=Math.max(0,n-base)
   await request(tag+'-'+i,input(i+1,p),48)
  }
 }
 await group('Sun',364,[516,552,602,511,512,513,716,812,513,731,580])
 await group('Moon',416,[556,563,576,1535,1536,1537,562,574,582,519,518,520])
 await group('Star',473,[575,576,577,590,684,886,904,954,955,832,711,560])
 await group('Stone',687,[854,866,965,1030,1042,1311,1413,1138,1025,1092,861])
 await group('River',212,[495,514,513,519,591,604,599])
 await group('Sun',364,[589,580,511,552,567])
}

const fields=['prompt','hash','input','output','cached','ms','prefillMs','decodeTime','stop']
const summarize=rows=>{
  const sum=k=>rows.reduce((v,r)=>v+r[k],0)
  return {requests:rows.length,ms:sum('ms'),prefillMs:Math.round(sum('prefillMs')),
    decodeMs:Math.round(sum('decodeTime')),reused:sum('cached'),output:sum('output')}
}
async function check(group){
  let i=0
  await prompts(async(label,messages,max)=>{
    const row=group[i++]
    assert.equal(row.prompt,digest(requestBody(messages,max)),label+' prompt')
    assert.match(row.hash,/^[a-f0-9]{64}$/)
    for(const k of ['input','output','cached','ms','prefillMs','decodeTime'])
      assert.ok(Number.isFinite(row[k])&&row[k]>=0,k)
    assert.ok(row.cached<=row.input&&row.output<=max&&row.output>0)
    return row
  })
  assert.equal(i,group.length)
}
async function compare(off,on){
  await check(off)
  await check(on)
  const diffs=off.flatMap((row,i)=>['prompt','input','hash','output','stop'].every(k=>row[k]===on[i][k])?[]:[i])
  const result={off:summarize(off),on:summarize(on),moreReuse:on.filter((r,i)=>r.cached>off[i].cached).length,
    changedReplies:diffs}
  console.log(result)
  assert.deepEqual(diffs,[],'The two profiles produced different replies.')
  assert.ok(result.moreReuse>0,'No shared-prefix reuse was measured.')
  return result
}

async function run(binary,model,active,signal){
  const key=randomUUID(),rows=[]
  const setting=process.env.VELA_SHARED_PREFIX
  let worker,url,tail='',closed=false
  try{
    process.env.VELA_SHARED_PREFIX=active?'1':'0'
    worker=launchFlyx(binary,model,40960,key)
  }finally{
    if(setting===undefined)delete process.env.VELA_SHARED_PREFIX
    else process.env.VELA_SHARED_PREFIX=setting
  }
  const done=new Promise(resolve=>{
    worker.once('error',()=>{closed=true})
    worker.once('close',()=>{closed=true;resolve()})
  })
  worker.stderr.on('data',chunk=>{
    if(url)return
    tail=(tail+chunk).slice(-2000)
    url=flyxAddress(tail)
  })
  try{
    const deadline=Date.now()+150000
    for(;;){
      signal.throwIfAborted()
      if(closed||Date.now()>deadline)throw Error('Local engine did not start.')
      if(url&&await verifyFlyx(url,key,worker.pid))break
      await wait(120,undefined,{signal})
    }
    await prompts(async(label,messages,max)=>{
      const body=requestBody(messages,max)
      const start=performance.now()
      const headers={authorization:'Bearer '+key,'content-type':'application/json'}
      const res=await fetch(url+'/v1/chat/completions',{method:'POST',headers,body,redirect:'error',signal})
      if(!res.ok)throw Error(label+' failed with status '+res.status)
      const d=await res.json(),ms=Math.round(performance.now()-start)
      const row={ms,prompt:digest(body),hash:digest(d.choices[0].message.content),
        input:d.usage.prompt_tokens,output:d.usage.completion_tokens,stop:d.choices[0].finish_reason}
      await readFlyxStats(url,key,d.id,row)
      assert.equal(row.output,row.decoded,'Missing engine telemetry')
      rows.push(row)
      return row
    })
    return rows
  }finally{
    if(!closed)worker.kill()
    await done
  }
}

const args=process.argv.slice(2)
if(!args.length){
  assert.deepEqual(data.fields,fields)
  const unpack=arm=>arm.map(a=>{
    assert.equal(a.length,fields.length)
    return Object.fromEntries(fields.map((f,i)=>[f,a[i]]))
  })
  const r=await compare(unpack(data.off),unpack(data.on))
  assert.equal(r.off.requests,65)
  assert.equal(r.moreReuse,41)
}else{
  if(args.length!==3||args[0]!=='--live')throw Error('Supply --live "path to flyx-standalone.exe" "path to Qwen GGUF".')
  const binary=resolve(args[1]),model=resolve(args[2])
  assert.equal(basename(model),'Qwen3.8-27B-UD-Q3_K_XL.gguf')
  assert.equal(statSync(model).size,13146393504)
  assert.notEqual(process.env.VELA_FILE_CHECKPOINTS,'0','Enable file checkpoints for this comparison.')
  console.log('Server SHA-256',digest(readFileSync(binary)))
  const guard=new AbortController()
  const cancel=()=>guard.abort()
  process.on('SIGINT',cancel)
  try{
    const signal=AbortSignal.any([guard.signal,AbortSignal.timeout(900000)])
    const off=await run(binary,model,false,signal)
    signal.throwIfAborted()
    const on=await run(binary,model,true,signal)
    await compare(off,on)
  }finally{process.off('SIGINT',cancel)}
}
