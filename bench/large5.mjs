// node bench/large5.mjs report.json --flyx
// node bench/large5.mjs --fixture   (no service, model, network or GPU)
import {strict as assert} from 'node:assert'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {SourceIndex} from '../server/source-index.mjs'
import {Workspace} from '../server/workspace.mjs'
import {examplesFor} from '../server/probes.mjs'

const args=process.argv.slice(2)
const fixture=args.includes('--fixture')
const output=args.find(a=>!a.startsWith('--'))||'large5.json'
const engine=args.includes('--flyx')?'flyx':'tuned'
const model='Qwen3.8-27B-UD-Q3_K_XL.gguf',contextSize=40960
const definition='planner/duration.js',caller='screens/ticket.js'
const originals=new Map([
  [definition,'export function estimateDispatchSeconds(minutes) {\n  return minutes * 60\n}\n'],
  [caller,'import { estimateDispatchSeconds } from "../planner/duration.js"\nexport function renderTicket(minutes) {\n  return estimateDispatchSeconds(minutes) + " min"\n}\n']
])
const pin='Dispatch rule. In estimateDispatchSeconds, keep the minutes-to-seconds conversion and cap the result at 53 seconds. Its caller displays the computed seconds in the format "Ready in 30 s" for half a minute or "Ready in 53 s" for one minute.'
const prompt='Fix estimateDispatchSeconds and the code that uses it. Implement our saved project rule in both places. Preserve the public signatures and edit only those two JavaScript files.'
const cases=[
  [definition,'estimateDispatchSeconds',[0],0],
  [definition,'estimateDispatchSeconds',[0.75],45],
  [definition,'estimateDispatchSeconds',[10],53],
  [caller,'renderTicket',[0],'Ready in 0 s'],
  [caller,'renderTicket',[0.25],'Ready in 15 s'],
  [caller,'renderTicket',[2],'Ready in 53 s']
]
const mentions=2001
const report={model,engine,contextSize,mentions,definition,caller,prompt,pin,pass:false}
const active=()=>process.platform==='win32'?(execFileSync('tasklist.exe',['/fo','csv','/nh'],{encoding:'utf8',windowsHide:true,timeout:5000}).match(/"(?:flyx-standalone|llama-server)\.exe"/gi)||[]).length:0
if(!fixture&&active())throw Error('Another model is active.')
const tmp=fs.realpathSync.native(tmpdir()),dir=fs.mkdtempSync(path.join(tmp,'vela-large5-'))
const projects=path.join(dir,'projects'),root=path.join(projects,'Dispatch')
Object.assign(process.env,{VELA_EMBEDDED:'1',VELA_DATA:dir,VELA_PROJECTS:projects,VELA_MTP:'1',VELA_MTP_DEPTH:'5'})
for(const name of ['VELA_BASE_URL','VELA_MODEL','VELA_API_KEY'])delete process.env[name]
let api,baseline

// Check every source file, including the decoys, and detect new files and replacements.
function manifest() {
  const digest=createHash('sha256')
  for(const name of fs.readdirSync(root,{recursive:true}).sort()){
    const file=path.join(root,name),info=fs.lstatSync(file,{bigint:true})
    assert.ok(info.isFile()||info.isDirectory())
    digest.update(JSON.stringify([name,String(info.ino),String(info.mtimeNs),String(info.size)]))
    if(info.isFile())digest.update(fs.readFileSync(file))
  }
  return digest.digest('hex')
}

async function compareIndex(id) {
  const index=new SourceIndex(dir)
  try{
    if(fixture)await index.refresh(id,root)
    report.indexed=index.status(id).files
    report.baseline=index.find(id,prompt,6,{useSites:false})
    report.enhanced=index.find(id,prompt,6)
    assert.equal(report.indexed,mentions+2)
    assert.equal(report.baseline[0],definition)
    assert.ok(!report.baseline.includes(caller))
    assert.deepEqual(report.enhanced.slice(0,2),[definition,caller])
    assert.equal(report.enhanced.length,report.baseline.length)
  }finally{await index.close()}
}

// Omit the thread parameter to create a distinct conversation on each request.
async function run(s,request,mode) {
  if(active())throw Error('Another model is active.')
  assert.ok(s.models.includes(model)&&s.profiles[model]?.some(p=>p.size===contextSize&&p[engine]),'Requested local engine unavailable.')
  const events=[]
  const res=Object.assign(new EventEmitter(),{
    writeHead(){},write(data){events.push(JSON.parse(data))},
    end(){this.writableEnded=true;this.emit('close')}
  })
  let contention
  const guard=setInterval(()=>{
    try {if(active()>1)contention='Another model started during the trial.'}
    catch {contention='Unable to check GPU contention.'}
    if(contention)api.action('stop',{}).catch(()=>{})
  },2000)
  try{
    await api.action('run',{id:s.id,revision:s.revision,prompt:request,mode,web:'off',model,engine,contextSize},res)
  }finally{clearInterval(guard)}
  const {thread,state}=events.at(-1)
  const turn=state.threads.find(t=>t.id===thread).turns.at(-1)
  const reads=[]
  for(const e of events){
    if(e.type==='usage')break
    if(e.type==='tool'&&e.name==='Read'&&e.status==='done')reads.push(e.detail)
  }
  report[mode]={prompt:request,route:turn.route,answer:turn.answer,tools:turn.tools,stats:turn.stats,elapsed:turn.elapsed,reads}
  if(contention)throw Error(contention)
  assert.ok(!turn.error,turn.answer)
  assert.ok(turn.stats.length&&turn.stats.every(t=>t.engine===engine&&t.context===contextSize&&(engine!=='flyx'||t.depth==='adaptive')))
  return {thread,state,turn,reads}
}

async function live() {
  api=await import('../server/index.mjs?large5-first')
  const s=await api.action('open',{root})
  const id=s.id
  report.listed=s.files.length
  assert.equal(report.listed,2000)
  assert.ok(!s.files.includes(definition)&&!s.files.includes(caller))
  const first=await run(s,'Explain a queue in one sentence.','chat')
  assert.ok(first.turn.route==='chat'&&!first.turn.tools.length&&!first.state.changes.length)
  await api.action('memory',{id,command:'note',pinned:true,text:pin})
  for(let i=0;i<300;i++){
    const {index}=await api.action('memories',{id})
    if(!index.busy&&index.files===mentions+2)break
    await wait(100)
  }
  await api.shutdown()
  await compareIndex(id)
  api=await import('../server/index.mjs?large5-second')
  const reopened=await api.action('state',{})
  assert.equal(reopened.id,id)
  const memory=await api.action('memories',{id})
  report.pinnedAfterRestart=memory.items.some(m=>m.pinned&&m.kind==='note'&&m.text===pin&&!m.paths.length)
  assert.ok(report.pinnedAfterRestart)
  const second=await run(reopened,prompt,'auto')
  report.crossThread=second.thread!==first.thread&&second.state.threads.some(t=>t.id===first.thread)
  const recall=second.turn.tools.find(t=>t.name==='Recall'&&t.status==='done')?.detail.split('\n')||[]
  report.recalled=recall[0]?.startsWith('1 project memories')&&[definition,caller].every(p=>recall.includes(p))
  report.bothReadBeforeInference=[definition,caller].every(p=>second.reads.includes(p))
  report.changes=second.state.changes
  report.onlyTargets=report.changes.length===2&&[...originals].every(([file,source])=>report.changes.some(c=>c.path===file&&c.before===source))
  if(report.onlyTargets)report.behavior=await examplesFor(new Map(report.changes.map(c=>[c.path,c.after])),originals,cases)
  report.pass=!!(report.crossThread&&report.recalled&&report.bothReadBeforeInference&&second.turn.route==='workspace'&&
    report.onlyTargets&&report.behavior?.ok&&report.behavior.detail.startsWith('6 model examples passed'))
}

try{
  for(const [name,text] of originals){
    fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true})
    fs.writeFileSync(path.join(root,name),text)
  }
  for(let i=0;i<mentions;i++)fs.writeFileSync(path.join(root,'archive'+i+'.txt'),'Obsolete snapshot '+i+'. estimateDispatchSeconds displayed 90 min.\n')
  baseline=manifest()
  if(fixture){
    const files=new Workspace(root).list()
    assert.ok(files.length===2000&&!files.includes(caller)&&!files.includes(definition))
    await compareIndex('fixture')
    const solution=new Map([[definition,originals.get(definition).replace('minutes * 60','Math.min(minutes * 60, 53)')],
      [caller,originals.get(caller).replace('estimateDispatchSeconds(minutes) + " min"','"Ready in " + estimateDispatchSeconds(minutes) + " s"')]])
    assert.ok(!(await examplesFor(originals,originals,cases)).ok)
    const graded=await examplesFor(solution,originals,cases)
    assert.ok(graded.ok&&graded.detail.startsWith('6 model examples passed'),graded.detail)
    console.log(report.baseline,report.enhanced,graded.detail)
  }else await live()
}catch(error){
  report.error=String(error.message).replaceAll(dir,'<scratch>')
  throw error
}finally{
  try{
    await api?.shutdown()
    report.originalsIntact=!!baseline&&manifest()===baseline
    report.pass=report.pass&&report.originalsIntact
    if(!fixture){
      fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n')
      console.log({pass:report.pass,pinned:report.pinnedAfterRestart,recalled:report.recalled,reads:report.auto?.reads,onlyTargets:report.onlyTargets,unchanged:report.originalsIntact,behavior:report.behavior})
      if(!report.pass)process.exitCode=1
    }
    assert.ok(report.originalsIntact,'Fixture changed on disk.')
  }finally{
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-large5-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
  }
}
