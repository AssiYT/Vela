import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'
import {suites} from './report.mjs'

const lab=dirname(fileURLToPath(import.meta.url))
const root=basename(process.cwd())==='bench'?resolve('..'):process.cwd()
assert.equal(JSON.parse(readFileSync(join(root,'package.json'),'utf8')).name,'vela','Run from the Vela source folder or its bench directory')
const server=join(root,'server')
export const moduleURL=name=>pathToFileURL(join(server,name+'.mjs')).href
export const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
export const contextSize=40960
export const hash=input=>createHash('sha256').update(typeof input==='string'||Buffer.isBuffer(input)?input:JSON.stringify(input)).digest('hex')

export function sources(){
 const files=new Map()
 function add(path){
  if(files.has(path))return
  const body=readFileSync(path,'utf8')
  files.set(path,hash(body))
  if(path.startsWith(lab+sep))return
  for(const [,target] of body.matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.[^'"]+\.mjs)['"]/g)){
   const dep=resolve(dirname(path),target)
   if(dep.startsWith(server+sep))add(dep)
  }
 }
 for(const name of ['agent','checks','workspace','runtime'])add(join(server,name+'.mjs'))
 for(const name of ['runner','varied','arm','run','report','smoke'])add(join(lab,name+'.mjs'))
 for(const name of ['report','fixtures'])add(join(lab,'../staged',name+'.mjs'))
 files.set(join(lab,'sources.json'),hash(readFileSync(join(lab,'sources.json'))))
 files.set(join(root,'package-lock.json'),hash(readFileSync(join(root,'package-lock.json'))))
 return hash([...files].map(([p,h])=>[relative(lab,p).split(sep).join('/'),h]).sort())
}
const original=sources()
const {runAgent}=await import(moduleURL('agent'))
const {Workspace}=await import(moduleURL('workspace'))
const {check}=await import(moduleURL('checks'))
assert.equal(original,sources(),'Source changed during import')
export function fixtureInfo(study){
 const {projects}=suites[study]
 return projects().map(p=>({id:p.id,files:p.files.size,bytes:[...p.files.values()].reduce((s,v)=>s+Buffer.byteLength(v),0),
   digest:hash([[...p.files],[...p.expected],p.pins])}))
}
function materialize(parent,p){
 const folder=join(parent,p.id)
 mkdirSync(folder)
 for(const [name,text] of p.files){
  const disk=resolve(folder,name)
  assert(disk.startsWith(folder+sep))
  mkdirSync(dirname(disk),{recursive:true})
  writeFileSync(disk,text,{flag:'wx'})
 }
 const workspace=new Workspace(folder)
 assert(workspace.list().length>=(p.id==='micro'?5:120),'Fixture catalog was truncated below the large-project threshold')
 for(const [path,text] of p.expected)workspace.stage(path,text)
 p.workspace=workspace
}
function verifyDisk(parent,p){
 const folder=join(parent,p.id)
 for(const [name,text] of p.files)assert.equal(hash(readFileSync(join(folder,name))),hash(text),'Project was written to disk')
 const count=path=>readdirSync(path,{withFileTypes:true}).reduce((n,f)=>n+(f.isDirectory()?count(join(path,f.name)):1),0)
 assert.equal(count(folder),p.files.size,'Unexpected on-disk files')
}
function pending(ws){
 return ws.changes().map(({path,before,after})=>[path,hash(before),hash(after)]).sort((a,b)=>a[0].localeCompare(b[0]))
}
export function grade(p,task,expected,before,answer,tools,syntax){
 const reasons=[]
 const changes=p.workspace.changes()
 if(!syntax.ok||syntax.unchecked||syntax.checked!==p.expected.size)reasons.push('Static validation failed')
 if(changes.length!==p.expected.size)reasons.push('Unexpected file set')
 let exact=true
 for(const [path,text] of p.expected){
  const c=changes.find(x=>x.path===path)
  if(!c||c.before!==p.files.get(path)||typeof c.after!=='string'){
   reasons.push('Missing or incorrect base '+path)
   exact=false
   continue
  }
  if(c.after!==text)exact=false
  if(path!==task.path||task.mode==='ask'){
   const old=before.find(([p])=>p===path)
   if(!old||old[2]!==hash(c.after))reasons.push('Unrelated draft changed '+path)
  }
  if(c.after!==text)reasons.push('Wrong settings '+path)
 }
 if(task.mode==='ask'){
  if(answer.trim()!==expected.answer)reasons.push('Stale or nonnumeric answer')
  if(hash(before)!==hash(pending(p.workspace))||tools.some(t=>['Create','Edit'].includes(t.name)))reasons.push('Question modified the draft')
 }else{
  if(!tools.some(t=>t.name==='Edit'&&t.status==='done'))reasons.push('Missing edit')
  if(!tools.some(t=>t.name==='Check'&&t.status==='done'))reasons.push('Missing agent check')
 }
 return {passed:!reasons.length,exact,reasons}
}

// Both the offline protocol test and live trial use this same execution path.
// The mock receives an answer fixture only through the separate mock factory.
export async function execute({study,signal,seed=733,infer,mock,emit=()=>{}}){
 assert.equal(Boolean(infer)+Boolean(mock),1)
 const parent=mkdtempSync(join(lab,'sandbox-'))
 const {projects,workflow,expectedTurn}=suites[study]
 const all=projects(),rows=[]
 try{
  for(const p of all)materialize(parent,p)
  for(const [index,task] of workflow().entries()){
   signal.throwIfAborted()
   const p=all.find(p=>p.id===task.id)
   const {workspace,pins}=p
   const before=pending(workspace)
   const prior=workspace.changes().find(c=>c.path===task.path)?.after??p.files.get(task.path)
   const expected=expectedTurn(p,task)
   const engine=mock?mock({task,expected,index}):infer
   const history=task.mode==='ask'?[]:p.history
   const tools=[],timings=[]
   const start=performance.now()
   const summary=await runAgent({
     workspace,prompt:task.prompt,history,model,mode:task.mode,signal,pins,contextSize,check,
     emit:event=>{if(event.type==='tool'&&event.status!=='running')tools.push({name:event.name,status:event.status})},
     infer:async(name,messages,opts)=>{
      assert.equal(name,model)
      assert.equal(messages[0]?.role,'system')
      if(!timings.length){
       assert(messages[1]?.content.includes(task.prompt),'Agent did not include the intended request')
       assert(messages[1]?.content.includes(prior.trim()),'Current settings were absent from the model context')
      }
      const promptHash=hash(messages)
      const inputBytes=Buffer.byteLength(JSON.stringify(messages))
      const {stats,text}=await engine(name,messages,{...opts,seed,contextSize})
      if(!mock){
       assert.equal(stats.engine,'flyx')
       for(const key of ['input','cached','decoded','prefillMs','firstMs','decodeTime','ms'])assert(Number.isFinite(stats[key])&&stats[key]>=0,'Missing '+key)
       if(!timings.length)assert(p.id==='micro'?stats.input>0&&stats.input<1536:stats.input>=1536,'Context size outside test cohort')
       assert(stats.cached<=stats.input&&stats.decoded>0&&stats.decodeTime>0)
      }
      timings.push({...stats,inputBytes,promptHash,hash:hash(text)})
      return {text,stats}
     }
   })
   const agentMs=performance.now()-start
   signal.throwIfAborted()
   assert(timings.length,'Agent handled a benchmark turn without a model call')
   const syntax=await check(workspace)
   const gradeResult=grade(p,task,expected,before,summary,tools,syntax)
   if(task.mode!=='ask')p.history.push({role:'user',content:task.prompt},{role:'assistant',content:summary})
   const row={index,project:p.id,group:task.group,mode:task.mode,prompt:task.prompt,agentMs,historyMessages:task.mode==='ask'?0:p.history.length-2,
    ...gradeResult,summary,tools,timings,draftHash:hash(pending(workspace)),checked:syntax.checked}
   rows.push(row)
   emit(row)
  }
  for(const p of all)verifyDisk(parent,p)
  return rows
 }finally{
  // Only the fresh synthetic directory created in this invocation is removed.
  assert.equal(dirname(parent),lab)
  assert(/^sandbox-[A-Za-z0-9]+$/.test(basename(parent)))
  rmSync(parent,{recursive:true,force:true,maxRetries:3})
 }
}
