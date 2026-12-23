// node bench/compare.mjs small.json fair.json create.json [other triplets...]
// Offline only. One complete run per suite. Every comparison uses group 1.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { projects } from './projects.mjs'
import { tasks as extra } from './holdout.mjs'
import { tasks as fair } from './interface-fair.mjs'
import { tasks as create } from './create.mjs'

const catalog = {small:[...projects,...extra], fair, create}
const suites = Object.keys(catalog)
const model = 'Qwen3.8-27B-UD-Q3_K_XL.gguf'
const hash = s => typeof s === 'string' && /^[a-f0-9]{64}$/i.test(s)
const count = n => Number.isSafeInteger(n) && n > 0
const time = n => Number.isFinite(n) && n >= 0
const sum = (items,key) => items.reduce((acc,item)=>acc+item[key],0)
const round = value => Math.round(value*1000)/1000
const requireValue = (ok,why) => { if (!ok) throw Error(why) }

function range(values) {
  if (!values.length) return null
  values.sort((a,b)=>a-b)
  const n=values.length
  return {min:round(values[0]),median:round((values[(n-1)>>1]+values[n>>1])/2),max:round(values[n-1])}
}

// The first completion token of each call comes from prefill. Keep every
// repair and use the unrounded engine durations, never an average of tps.
function decode(calls) {
  const tokens=sum(calls,'decoded')-calls.length, ms=sum(calls,'decodeTime')
  return {calls:calls.length,tokens,ms:round(ms),tokensPerSecond:ms?round(tokens*1000/ms):null}
}
function summarize(rows) {
  const pass=rows.filter(r=>r.passed), calls=rows.flatMap(r=>r.timings)
  const totalMs=sum(rows,'ms')
  // Time measured by the streaming client, independent of engine decode_ms.
  const streamMs=sum(calls,'ms')-sum(calls,'firstMs')-calls.reduce((n,r)=>n+(r.loadMs||0),0)
  const tokens=sum(calls,'decoded')-calls.length
  const drafts=calls.every(c=>time(c.accepted)&&time(c.drafted))?
    {accepted:sum(calls,'accepted'),proposed:sum(calls,'drafted')}:null
  const initial=rows.map(r=>r.timings[0].cached??r.timings[0].reused)
  return {
    passed:pass.length,tasks:rows.length,totalMs,msPerPass:pass.length?round(totalMs/pass.length):null,
    client:{afterFirstMs:streamMs,afterFirstTokensPerSecond:streamMs>0?round(tokens*1000/streamMs):null,
      generatedTokensPerTaskSecond:totalMs>0?round(sum(calls,'decoded')*1000/totalMs):null},
    drafts,firstCallReused:initial.every(time)?{tasks:initial.filter(Boolean).length,tokens:initial.reduce((a,b)=>a+b,0)}:null,
    taskMs:range(rows.map(r=>r.ms)),firstTextMs:range(calls.map(c=>c.firstMs)),
    callTokensPerSecond:range(calls.filter(c=>c.decodeTime>0).map(c=>(c.decoded-1)*1000/c.decodeTime)),
    decode:decode(calls),passingTasksDecode:decode(pass.flatMap(r=>r.timings))
  }
}

function validate(group,baseline) {
  const rows=new Map(), suitesOut={}, loads=[]
  let config
  for (const data of group) {
    const {suite,seed,contextSize,depths,runs}=data
    const insist=(ok,why)=>requireValue(ok,suite+' | '+why)
    insist(suites.includes(suite)&&!Object.hasOwn(suitesOut,suite),'expected small, fair and create exactly once')
    insist(data.model===model && Number.isSafeInteger(seed) && count(contextSize),'invalid 27B model, seed or context')
    insist(Array.isArray(runs)&&runs.length===1 && Array.isArray(depths)&&depths.length===1,'expected one depth and one run')
    const {depth,warm,rows:tasks}=runs[0]
    const engine=warm?.engine?.toLowerCase()
    const matches=c=>c?.engine?.toLowerCase()===engine && c.context===contextSize && String(c.depth)===String(depth)
    insist(engine && (!data.engine||data.engine.toLowerCase()===engine) && matches(warm) && time(warm.loadMs),'invalid warm-up metadata')
    insist(((Number.isInteger(depth)&&depth>=0)||(engine==='flyx'&&depth==='adaptive'))&&depth===depths[0],'invalid draft depth')
    // The 27B profile defaults to contract guidance. Older reports set it explicitly.
    const {VELA_CONTRACT:contract='1',...rest}=data.env||{}
    const settings={seed,contextSize,contract,engine,depth,kv:data.kv??null,env:Object.fromEntries(Object.entries(rest).sort())}
    config??=settings
    insist(JSON.stringify(config)===JSON.stringify(settings),'mixed seed, context, engine, draft depth or settings in one profile')
    if(baseline) for(const key of ['seed','contextSize','contract']) {
      insist(config[key]===baseline.config[key],'different '+key+' across profiles')
    }
    const names=new Set(catalog[suite].map(s=>s.task))
    insist(Array.isArray(tasks)&&tasks.length===names.size,'incomplete task set')
    for (const row of tasks) {
      const {task, timings}=row
      insist(names.delete(task)&&!rows.has(task),'unknown or duplicate task '+task)
      insist(typeof row.passed==='boolean' && time(row.ms) && count(row.calls) &&
        Array.isArray(timings)&&timings.length===row.calls,task+' missing outcome, time or calls')
      for (const t of timings) {
        insist(matches(t)&&count(t.input)&&count(t.output)&&t.output===t.decoded&&hash(t.hash),task+' invalid call metadata, output count or hash')
        insist(time(t.firstMs)&&time(t.ms)&&time(t.decodeTime)&&(t.decoded===1||t.decodeTime>0)&&
          t.firstMs<=t.ms+1 && t.decodeTime<=t.ms+1,task+' invalid call timing')
      }
      insist(sum(timings,'output')===row.output&&sum(timings,'input')===row.input&&sum(timings,'ms')<=row.ms+row.calls,task+' inconsistent totals')
      const promptHash=row.promptHash??timings[0].promptHash
      if(row.promptHash!==undefined && timings[0].promptHash!==undefined)
        insist(row.promptHash===timings[0].promptHash,task+' conflicting prompt hashes')
      insist(promptHash===undefined||hash(promptHash),task+' invalid prompt hash')
      const previous=baseline?.rows.get(task)
      if(previous) insist(previous.timings[0].input===timings[0].input && previous.promptHash===promptHash,task+' mismatched first prompt length or hash')
      rows.set(task,{...row,promptHash})
    }
    loads.push(warm.loadMs)
    suitesOut[suite]={loadMs:warm.loadMs,...summarize(tasks)}
  }
  const hashed=[...rows.values()].filter(r=>r.promptHash).length
  requireValue(hashed===0||hashed===rows.size,'Incomplete first prompt hash coverage')
  if(hashed)requireValue(new Set([...rows.values()].map(r=>r.promptHash.toLowerCase())).size===hashed,'Duplicate prompt hashes')
  return {config,rows,report:{...config,firstPromptHashes:hashed,loadMs:range(loads),overall:summarize([...rows.values()]),suites:suitesOut}}
}

function delta(baseline,current) {
  const gained=[],lost=[],differentResponses=[],sameHashDifferentOutcome=[],bothPass=[]
  for(const [name,a] of baseline.rows) {
    const b=current.rows.get(name)
    // Compare the entire sequence, including extra calls and retries.
    const different=a.calls!==b.calls || a.timings.some((t,i)=>t.hash!==b.timings[i].hash)
    if(different) differentResponses.push(name)
    if(a.passed!==b.passed) {
      if(!different)sameHashDifferentOutcome.push(name)
      if(b.passed)gained.push(name)
      else lost.push(name)
    }
    if(a.passed&&b.passed)bothPass.push(name)
  }
  const matched=profile=>decode(bothPass.flatMap(name=>profile.rows.get(name).timings))
  return {gained,lost,sameHashDifferentOutcome,identicalResponseSequences:baseline.rows.size-differentResponses.length,
    differentResponses,commonPasses:bothPass.length,commonPassDecode:{baseline:matched(baseline),candidate:matched(current)}}
}

export function compare(reports) {
  requireValue(reports.length>0&&reports.length%3===0,'Supply complete groups of three files (small, fair, create)')
  const profiles=[]
  let first
  for(let i=0;i<reports.length;i+=3) {
    const current=validate(reports.slice(i,i+3),first)
    if(first)current.report.vsFirst=delta(first,current)
    first??=current
    profiles.push(current.report)
  }
  return {model,profiles,
    promptEvidence:first.report.firstPromptHashes?'Matched task IDs, first input lengths and recorded prompt hashes.':
      'Only task IDs and first input token counts are available. These cannot prove identical prompt text.',
    metric:'Tokens after the first token of each call divided by total decode seconds. Warm-ups excluded. Passing task rates include retries.'}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const paths=process.argv.slice(2)
    const result=compare(paths.map(p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''))))
    result.profiles.forEach((profile,i)=>{ profile.files=paths.slice(i*3,i*3+3) })
    console.log(JSON.stringify(result,null,2))
  } catch(e) { console.error(e.message); process.exitCode=1 }
}

