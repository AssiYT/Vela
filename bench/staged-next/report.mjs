import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import * as original from '../staged/fixtures.mjs'
import {metrics} from '../staged/report.mjs'
import * as varied from './varied.mjs'

export const suites={original,varied}
export const read=file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
export const sources=read(new URL('./sources.json',import.meta.url))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const digest=value=>sha(JSON.stringify(value))
const names=['control','candidate']
const measured=Object.fromEntries(names.map(k=>[k,sources[k].exe]))
const columns=['input','cached','decoded','prefillMs','decodeTime','firstMs','ms','agentMs']
const validHash=h=>assert.match(h,/^[0-9a-f]{64}$/)
export const order=seed=>seed===733?'ABBA':'BAAB'

export function pair(a,b){
 const files=[resolve(a),resolve(b)]
 const binaries={}
 for(const [i,file] of files.entries()){
  assert(['flyx-standalone.exe','flyx-stale-signature.exe'].includes(basename(file)))
  binaries[names[i]]=sha(readFileSync(file))
  for(const [name,hash] of Object.entries(sources.notices))
   assert.equal(sha(readFileSync(join(dirname(file),'FLYX-notices',name))),hash,'Notice mismatch: '+name)
 }
 const rebuilt=names.some(k=>binaries[k]!==measured[k])
 if(rebuilt){
  const root=dirname(dirname(files[0]))
  const proof=read(join(root,'rebuild.json'))
  for(const [i,key] of names.entries()){
   assert.equal(files[i],join(root,key,'flyx-standalone.exe'))
   assert.equal(proof[key].tree,sources[key].tree)
   assert.equal(proof[key].exe,binaries[key])
  }
 }
 assert.notEqual(binaries.control,binaries.candidate)
 return {binaries,rebuilt}
}

function configuration(study,m){
 assert(Object.hasOwn(suites,study))
 const suite=suites[study]
 assert.deepEqual(m.fixtures,suite.projects().map(p=>({id:p.id,files:p.files.size,
  bytes:[...p.files.values()].reduce((s,v)=>s+Buffer.byteLength(v),0),digest:digest([[...p.files],[...p.expected],p.pins])})))
 assert.equal(m.workflow,digest(suite.workflow()))
 assert([733,42].includes(m.seed))
 assert.equal(m.model,'Qwen3.8-27B-UD-Q3_K_XL.gguf')
 assert.equal(m.contextSize,40960)
 assert.equal(m.vocab,'98304+spare')
 assert.equal(m.arguments,'795d2b21ecdcd321579e8664e47c7d4eabf742d240ba79aea6543e1b06b73639')
 assert.equal(m.profile,'desktop-auto-5')
 assert(Number.isSafeInteger(m.bytes)&&m.bytes>0&&Number.isFinite(m.modified))
 validHash(m.source)
 for(const key of names)validHash(m.binaries[key])
 assert.notEqual(m.binaries.control,m.binaries.candidate)
 if(!m.rebuilt)assert.deepEqual(m.binaries,measured)
 return suite.workflow()
}

// Each raw call must pass and match exactly. Only cache counts and timing fields may vary.
export function compact(study,reports){
 assert([2,4].includes(reports.length))
 const m=reports[0].manifest
 const tasks=configuration(study,m)
 const runs=reports.map((r,j)=>{
  assert.deepEqual(r.manifest,m,'Source, model, fixture or runtime changed')
  assert.equal(r.mode,names[Number(order(m.seed)[j]==='B')])
  assert.equal(r.exeSHA,m.binaries[r.mode])
  assert.equal(r.rows.length,tasks.length)
  validHash(r.warm.hash)
  const transcript=[r.warm.hash]
  const values=r.rows.map((row,i)=>{
   assert.equal(row.index,i)
   for(const k of ['project','prompt','mode','group'])assert.equal(row[k],k==='project'?tasks[i].id:tasks[i][k])
   assert(row.exact===true&&row.passed===true,'Failed grade or altered bytes at turn '+i)
   assert.equal(row.timings.length,1)
   const t=row.timings[0]
   assert.equal(t.engine,'flyx')
   assert.equal(typeof t.stop,'string')
   for(const h of [t.promptHash,t.hash,row.draftHash])validHash(h)
   const fields=[t.input,t.promptHash,t.decoded,t.hash,t.stop,row.checked,row.draftHash,row.summary]
   transcript.push(fields)
   return columns.map(k=>k==='agentMs'?row.agentMs:t[k])
  })
  return {mode:r.mode,digest:digest(transcript),startupMs:r.warm.stats.ms,values}
 })
 for(const r of runs)assert.equal(r.digest,runs[0].digest,'Warmup, prompt, output, length, stop, staged changes, checks or answer differed')
 return {study,manifest:m,columns,runs}
}
export function unpack({study,manifest,columns:layout,runs}){
 const tasks=configuration(study,manifest)
 assert.deepEqual(layout,columns)
 assert.equal(runs.length,4)
 const arms={control:[],candidate:[]}
 runs.forEach((r,j)=>{
  assert.equal(r.mode,names[Number(order(manifest.seed)[j]==='B')])
  validHash(r.digest)
  assert.equal(r.digest,runs[0].digest)
  assert(Number.isFinite(r.startupMs)&&r.startupMs>0)
  assert.equal(r.values.length,tasks.length)
  r.values.forEach((v,i)=>{
   assert.equal(v.length,columns.length)
   assert(v.every(n=>Number.isFinite(n)&&n>=0))
   const t=Object.fromEntries(columns.map((k,j)=>[k,v[j]]))
   assert.equal(t.input,runs[0].values[i][0])
   assert.equal(t.decoded,runs[0].values[i][2])
   assert(t.cached<=t.input&&t.decoded>0&&t.decodeTime>0)
   assert(tasks[i].id==='micro'?t.input<1536:t.input>=1536)
   arms[r.mode].push({group:tasks[i].group,index:i,agentMs:t.agentMs,timings:[t]})
  })
 })
 return arms
}
const round=n=>Math.round(100*n)/100
export function summarize(records){
 const study=records[0].study
 const arms={control:[],candidate:[]}
 const startup={control:0,candidate:0}
 for(const record of records){
  assert.equal(record.study,study)
  assert.deepEqual(record.manifest.binaries,records[0].manifest.binaries)
  const rows=unpack(record)
  for(const key of names)arms[key].push(...rows[key])
  for(const run of record.runs)startup[run.mode]+=run.startupMs
 }
 const changed=(row,i)=>row.timings[0].cached!==arms.candidate[i].timings[0].cached
 const selections={
  all:()=>true,
  target:r=>study==='original'?r.index===8:r.group==='test',
  unchanged:(r,i)=>!changed(r,i),
  controls:r=>study==='original'?r.group==='oneOff':r.group==='negative'
 }
 const summary={}
 for(const [label,fn] of Object.entries(selections)){
  const [a,b]=names.map(k=>metrics(arms[k].filter((_,i)=>fn(arms.control[i],i))))
  summary[label]={paired:a.turns,A_ms:a.agentMs,B_ms:b.agentMs,changePct:round(100*(b.agentMs/a.agentMs-1)),A_cached:a.cached,B_cached:b.cached}
 }
 const overall=names.map(k=>{
  const m=metrics(arms[k])
  return {prefillMs:m.prefillMs,firstMs:m.firstMs,decodeRate:m.tokenRate,startupMs:startup[k],totalMs:round(startup[k]+m.agentMs)}
 })
 return {summary,overall}
}
export function print(records){
 const {summary,overall}=summarize(records)
 console.log(records[0].study,'seeds',records.map(r=>r.manifest.seed).join(', '),records[0].manifest.rebuilt?'local rebuild':'recorded binaries')
 console.table(summary)
 console.table({A:overall[0],B:overall[1]})
}
