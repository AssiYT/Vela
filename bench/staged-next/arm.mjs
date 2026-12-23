// Internal single-arm process. Use run.mjs for the paired measurement.
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {readFileSync,writeFileSync,statSync,existsSync,unlinkSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import {moduleURL,model,contextSize,hash,execute,fixtureInfo,sources} from './runner.mjs'
import {suites,pair} from './report.mjs'

const [mode,tag,root,study,seedArg,a,b]=process.argv.slice(2)
const seed=Number(seedArg)
assert(Object.hasOwn(suites,study)&&[733,42].includes(seed))
const {workflow}=suites[study]
assert(root&&basename(root).startsWith('vela-staged-results-'),'Use node run.mjs --live')
assert(['control','candidate'].includes(mode))
assert(/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(tag??''))
assert(Number.isSafeInteger(seed)&&seed>=0)
assert.equal(process.platform,'win32')
const output=join(root,tag+'.json'),lock=join(root,'running.lock')
assert(!existsSync(output),'Choose a new trial name')
assert(process.env.VELA_TUNED_BINARY,'Set VELA_TUNED_BINARY as for the desktop benchmark')
for(const key of ['VELA_FLYX','VELA_FLYX_VOCAB','VELA_FLYX_OPTS','VELA_FLYX_TEMP','VELA_EXAMPLES'])assert(!process.env[key],'Unset '+key)
assert(['1',undefined].includes(process.env.VELA_CONTRACT))
assert(['0',undefined].includes(process.env.VELA_GUIDANCE))
const {binaries,rebuilt}=pair(a,b)
const file=resolve(mode==='control'?a:b)
const exeSHA=binaries[mode]
const source= sources()
const fixtures=fixtureInfo(study)
const manifest={source,fixtures,workflow:hash(workflow()),binaries,rebuilt,vocab:'98304+spare',model,contextSize,seed,node:process.version,
  guidance:process.env.VELA_GUIDANCE??null,contract:process.env.VELA_CONTRACT??null,profile:'desktop-auto-5'}
const active=async()=>{
 const {stdout}=await promisify(cp.execFile)('tasklist.exe',['/fo','csv','/nh'],{windowsHide:true,timeout:5000,maxBuffer:4*1024*1024})
 return (stdout.match(/^"(?:llama-server|flyx-standalone|flyx-stale-signature)\.exe"/gim)||[]).length
}
const original=cp.spawn
const controller=new AbortController()
const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(600000)])
let launches=0,guard,runtime,evidence
writeFileSync(lock,String(process.pid),{flag:'wx'})
try{
 assert.equal(await active(),0,'Another local model is active')
 // Keep desktop arguments and the default cache mode unchanged in both arms.
 Object.assign(process.env,{VELA_MTP:'1',VELA_MTP_DEPTH:'5',VELA_FLYX_BINARY:file})
 cp.spawn=function checkedSpawn(executable,args,options){
  if(typeof executable==='string'&&resolve(executable)===file){
   assert.equal(++launches,1,'Engine restarted during trial')
   assert.equal(args[0],'serve')
   assert.equal(basename(args[1]),model)
   assert.equal(args[args.indexOf('--host')+1],'127.0.0.1')
   assert.equal(args[args.indexOf('--ctx')+1],String(contextSize))
   assert.equal(args[args.indexOf('--kv-method')+1],'exact')
   assert.equal(args[args.indexOf('--drafter')+1],'mtp')
   assert(args.includes('--no-browser')&&args.includes('--no-monitor')&&args.includes('draft_weights=nvfp4')&&args.includes('mtp_window=0'))
   const originalMode=options.env.VELA_MTP_VOCAB
   assert.equal(originalMode,'98304+spare','Use the default Vela desktop profile')
   const info=statSync(args[1])
   evidence={originalMode,arguments:hash([args[0],model,...args.slice(2)]),bytes:info.size,modified:info.mtimeMs}
   assert.equal(evidence.arguments,'795d2b21ecdcd321579e8664e47c7d4eabf742d240ba79aea6543e1b06b73639','Desktop engine arguments changed')
   return original.call(this,executable,args,options)
  }
  assert(!/(?:^|[\\/])(?:llama-server|flyx-standalone|flyx-stale-signature)(?:\.exe)?$/i.test(String(executable)),'Unexpected model process')
  return original.apply(this,arguments)
 }
 syncBuiltinESMExports()
 runtime=await import(moduleURL('runtime'))
 assert(runtime.supportsFlyx(model,contextSize),'The desktop FLYX profile is unavailable')
 runtime.selectEngine('flyx')
 let inFlight=false
 guard=setInterval(async()=>{
  if(inFlight)return
  inFlight=true
  try{if(await active()>1)controller.abort(Error('Another local inference engine started'))}
  catch(error){controller.abort(error)}finally{inFlight=false}
 },2000)
 const warm=await runtime.infer(model,[{role:'user',content:'Reply with the word ready.'}],{max:10,signal,contextSize,seed})
 assert.equal(warm.stats.engine,'flyx')
 assert.equal(launches,1)
 const rows=await execute({study,signal,seed,infer:runtime.infer,emit:r=>console.log(mode,r.index,r.project,r.group,r.passed,r.timings.length,Math.round(r.agentMs))})
 signal.throwIfAborted()
 assert.equal(launches,1)
 assert.equal(await active(),1)
 assert.equal(source,sources(),'Agent sources changed during this trial')
 assert.equal(hash(readFileSync(file)),exeSHA,'Executable changed during trial')
 const report={exeSHA,manifest:{...manifest,...evidence},mode,warm:{hash:hash(warm.text),stats:warm.stats},rows}
 writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'})
 console.log('passed',rows.filter(r=>r.passed).length,'of',rows.length,'calls',rows.flatMap(r=>r.timings).length)
}finally{
 clearInterval(guard)
 cp.spawn=original
 syncBuiltinESMExports()
 try{
  if(runtime)await runtime.unload()
  if(launches)for(let i=0;i<30&&await active();i++)await wait(350)
 }finally{unlinkSync(lock)}
}
