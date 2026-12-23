import http from 'node:http'
import {editScope,requireTargets} from './edit-scope.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {Workspace} from './workspace.mjs'
import {check} from './checks.mjs'
import {checkRequestedPage,previousCheck} from './page-qa.mjs'
import {directExamples,directJourney,requestedFix,followCheck} from './journey.mjs'
import {gameAction,fitsGame} from './games/spec.js'
import {gameBuild,customizedGame,makeGame} from './games/project.js'
import {runLocalExamples} from './request-examples.mjs'
import {protectedChecks,changeProtection,verifyProtected,repeatCheck} from './protected-checks.mjs'
import {runAgent} from './agent.mjs'
import {replySpan,previousSpan} from './reply-span.mjs'
import {infer,warmForLookup,loaded,models,unload,modelFolder,chooseFolder,loadedSize,contextOptions,contextFor,engineSettings,selectEngine,supportsTuned,supportsFlyx,supportsHybrid} from './runtime.mjs'
import {Recall} from './recall.mjs'
import {SourceIndex,sourceCandidates} from './source-index.mjs'
import {History} from './history.mjs'
import {isConversation,converse,conversationHistory} from './chat.mjs'
import {saveTake,restoreTake,deleteTake,listTakes} from './takes.mjs'
import {locate} from './locate.mjs'
import {impact} from './impact.mjs'
import {relatedChecks} from './related-checks.mjs'
import {handleSourceFollowup,activityHistory,activityTool} from './citations.mjs'

const base=path.resolve(import.meta.dirname,'..')
// Only the tested 27B checkpoint gets the integrated draft head.
process.env.VELA_MTP ??= '1'
const data=path.resolve(process.env.VELA_DATA || path.join(base,'data'))
const projects=path.resolve(process.env.VELA_PROJECTS || path.join(data,'projects'))
const stateFile=path.join(data,'history.json')
const secret=randomUUID()
const port=Number(process.env.VELA_PORT||4321)
const host='127.0.0.1:'+port, origin='http://'+host
fs.mkdirSync(data,{recursive:true})
fs.mkdirSync(projects,{recursive:true})
const readJSON=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const readExample=()=>{try{return readJSON(path.join(base,'example.json'))}catch{return {threads:[],changes:[]}}}
const store=new History(stateFile)
const state=store.load()
if(state.modelsDir&&!process.env.VELA_MODELS){try{chooseFolder(state.modelsDir)}catch{}}
const spaces=new Map()
let tryPage,inspectChanges,rechecking,proposed
const undoControl=new WeakMap()
export function setPreviewCheck(check,inspect){tryPage=check;inspectChanges=inspect}

// Internal desktop operation. The renderer can ask for a copy of the active
// project, but cannot supply HTML, an executable, or a destination path.
export async function desktopSource({id,revision},signal){
  const p=project(id), w=space(p)
  const current=()=>{
    signal.throwIfAborted()
    if(running||rechecking||p.conflict||state.active!==id||project(id)!==p||(p.revision||0)!==revision)
      throw Error('This project changed. Reopen Preview before saving the app.')
  }
  current()
  const {appSnapshot}=await import('./app-snapshot.mjs')
  const {entryFile}=await import('./preview-entry.mjs')
  current()
  const entry=entryFile(w.list(),true)
  if(!entry)throw Error('Create an app with a local preview first.')
  const source=await appSnapshot(w,entry,signal)
  current()
  return {...source,root:p.root,name:projectName(p),validate(){current();source.validate()}}
}
// A response can change several files and can build on earlier, unapplied work.
// Keep a single reversible pair of overlays per project until the next edit.
const replyEdits=new WeakMap()
const editInfo=p=>({lastEdit:p.lastEdit,draftOrigin:p.draftOrigin})
const draftState=p=>({...editInfo(p),revision:p.revision,pending:p.pending,threads:p.threads,conflict:p.conflict})
function flipReply(p,w,b){
  const entry=replyEdits.get(p)
  if(!entry||entry.thread!==b.thread||entry.time!==b.time||entry.redo!==b.redo)
    throw Error('This reply is no longer the latest edit.')
  const previous={...editInfo(p),revision:p.revision,pending:p.pending}
  const rollback=w.checkpoint()
  entry.target.restoreIfCurrent(entry.current)
  try{
    Object.assign(p,editInfo(entry.info))
    if(entry.redo)delete entry.turn.undone
    else entry.turn.undone=true
    persist(p)
  }catch(e){
    rollback()
    Object.assign(p,previous)
    if(entry.redo)entry.turn.undone=true
    else delete entry.turn.undone
    throw e
  }
  Object.assign(entry,{target:rollback,current:w.checkpoint(),redo:!entry.redo,info:editInfo(previous)})
}
const recall=new Recall(data)
const sources=new SourceIndex(data)
const refreshed=new Map()
const issues=new Map()
const memoryWarnings=new Map()
let running=null,activeRun=null,shutdownTask=null
function refresh(p,force=false){
  if(shutdownTask||p.memory===false||(!force&&Date.now()-(refreshed.get(p.id)||0)<90000))return
  refreshed.set(p.id,Date.now())
  sources.refresh(p.id,p.root,{force}).then(()=>issues.delete(p.id)).catch(e=>issues.set(p.id,e.message))
}
function memoryState(p,q=''){
  const index=sources.status(p.id)
  return {enabled:p.memory!==false,index,count:recall.count(p.id),warning:memoryWarnings.get(p.id)||issues.get(p.id),
    items:q.trim()?recall.find(p.id,q,{limit:50,matchesOnly:true}):recall.latest(p.id,80)}
}
function remember(p,item){
  if(p.memory===false)return
  try{return recall.put(p.id,item)}catch(e){issues.set(p.id,e.message)}
}
export function shutdown(){
  if(shutdownTask)return shutdownTask
  running?.ctl.abort()
  rechecking?.abort()
  shutdownTask=Promise.all([unload(),sources.close(),activeRun?.catch(()=>{})]).finally(()=>recall.close())
  return shutdownTask
}
function save(){store.save(state)}
function project(id){const p=state.projects.find(x=>x.id===id);if(!p)throw Error('Choose a project.');return p}
function workspace(root){
  const w=new Workspace(root)
  const rel=path.relative(w.root,path.join(fs.realpathSync.native(data),'history.json'))
  if(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))throw Error('This folder contains Vela’s private history. Choose a project subfolder.')
  return w
}
const staleUndo=new WeakSet()
function space(p){
  if(!spaces.has(p.id)){
    const w=workspace(p.root)
    if(!w.importUndo(p.undo)){
      // An interrupted multi-file Undo can leave only some files restored.
      // A stale checkpoint cannot distinguish this from external edits.
      if(p.undo?.version===1&&Array.isArray(p.undo.files)&&p.undo.files.length)staleUndo.add(p)
      delete p.undo
    }
    if(!p.conflict&&!w.importPending(p.pending||[]))p.conflict=true
    spaces.set(p.id,w)
  }
  return spaces.get(p.id)
}
function addProject(root,name){
  const w=workspace(root)
  const existing=state.projects.find(x=>x.root===w.root)
  if(existing)return existing
  const p={id:randomUUID(),root:w.root,name:name||w.name,threads:[],pending:[]}
  spaces.set(p.id,w)
  state.projects.unshift(p)
  return p
}
function createProject(name,starter=false) {
  if(typeof name!=='string'||!name.trim()||name.trim().length>72||/[<>:"/\\|?*\x00-\x1f]/.test(name)||/^[. ]|[. ]$/.test(name)||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))throw Error('Choose a short project name without special characters.')
  const root=path.join(projects,name)
  if(fs.existsSync(root))throw Error('This project folder already exists.')
  fs.mkdirSync(root)
  if(starter)for(const file of fs.readdirSync(path.join(base,'starter')))fs.writeFileSync(path.join(root,file),fs.readFileSync(path.join(base,'starter',file)))
  const p=addProject(root)
  if(starter){
    const sample=readExample()
    p.threads=sample.threads
    const w=space(p)
    for(const c of sample.changes)if(w.read(c.path)===c.before)w.stage(c.path,c.after)
    p.pending=w.exportPending()
    const sampleTurn=p.threads[0]?.turns?.at(-1)
    if(sampleTurn?.sample&&p.pending.length)p.lastEdit={thread:p.threads[0].id,time:sampleTurn.time}
  }
  return p
}
if(!state.projects.length){
  let name='Still'
  for(let n=2;fs.existsSync(path.join(projects,name));n++)name='Still '+n
  const p=createProject(name,true);state.active=p.id;save()
}
const listed=new WeakMap()
const knownProject=p=>typeof p.id==='string'&&p.id.length>0&&typeof p.root==='string'&&path.isAbsolute(p.root)
const projectName=p=>typeof p.name==='string'&&p.name||path.basename(p.root)
function snapshot(p,reuse=false){
  const w=space(p)
  if(!reuse)refresh(p)
  if(!reuse||!listed.has(w))listed.set(w,w.list())
  const installed=models()
  const profiles=Object.fromEntries(installed.map(m=>[m,contextOptions(m).map(n=>{
    const {size,kv,depth}=engineSettings(m,n)
    return {size,kv,depth,default:size===contextFor(m),tuned:supportsTuned(m,n),flyx:supportsFlyx(m,n),hybrid:supportsHybrid(m,n)}
  })]))
  const edit=replyEdits.get(p)
  const relatedCount=p.conflict?0:relatedChecks(p,w.changes(),listed.get(w)).length
  return {relatedCount,undoControl:undoControl.get(p)?.revision===(p.revision||0),id:p.id,revision:p.revision||0,root:p.root,name:projectName(p),threads:activityHistory(p.threads),files:listed.get(w),changes:p.conflict?p.pending.map(({path,before,after})=>({path,before,after})):w.changes(),
    replyEdit:edit&&{thread:edit.thread,time:edit.time,redo:edit.redo},protectedChecks:protectedChecks(p),
    takes:listTakes(p),lastEdit:p.lastEdit,conflict:!!p.conflict,undo:w.canUndo,models:installed,profiles,loaded:loaded(),loadedSize:loadedSize(),memory:p.memory!==false,
    preferred:installed.find(m=>m==='Qwen3.8-27B-UD-Q3_K_XL.gguf'&&process.env.VELA_MTP==='1'),
    projects:state.projects.filter(knownProject).map(x=>({id:x.id,name:projectName(x),threads:x.threads.map(t=>({id:t.id,title:typeof t.title==='string'?t.title:'Untitled'})),pending:x.pending.length})),
    data:projects,modelsDir:modelFolder(),busy:!!running,recovery:[store.recovery,staleUndo.has(p)&&
      'Undo is unavailable for the last Apply. Review the project files for changes before continuing.'].filter(Boolean).join(' ')}
}
function persist(p,write=save){p.revision=(p.revision||0)+1;if(!p.conflict)p.pending=space(p).exportPending();write()}
function saveDiskState(){
  // Retry a transient sharing violation once, without replaying the disk
  // changes or advancing the revision twice. History still checks both copies.
  try{save()}catch(error){
    if(!['EBUSY','EACCES','EPERM'].includes(error.code))throw error
    save()
  }
}
function changeFiles(p,w,commit){
  // Detect stale history before the first physical write. A completed disk
  // operation must never be replayed or reverted on a later save failure.
  save()
  try{return commit()}catch(error){
    // A partial transaction can recreate a file during rollback. Workspace
    // rebinds only the identities it restored. Keep those guards on restart.
    p.pending=w.exportPending()
    p.undo=w.exportUndo()
    try{saveDiskState()}catch(cause){throw Error(error.message+' Could not save recovery data. '+cause.message,{cause})}
    throw error
  }
}
async function pickFolder(){
  if(process.platform!=='win32')throw Error('Paste a folder path instead.')
  const command="Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $f=New-Object Windows.Forms.FolderBrowserDialog; $f.Description='Open a folder in Vela'; $f.ShowNewFolderButton=$false; if($f.ShowDialog() -eq 'OK'){[Console]::Write($f.SelectedPath)}"
  const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-STA','-Command',command],{windowsHide:true,timeout:120000})
  return stdout.trim()
}
function locations(p,w,clue){
  if(!clue||typeof clue.selector!=='string')return []
  let paths=[]
  if(p.memory!==false)try{paths=sources.find(p.id,clue.selector.slice(0,115)+' '+(typeof clue.text==='string'?clue.text.slice(0,100):''),12)}catch{}
  return locate(w,clue,[...new Set([...paths,...(listed.get(w)??w.list())])])
}

async function run(b,p,res){
  const w=space(p)
  const restore=w.checkpoint()
  const prior=draftState(p)
  const input=b.prompt
  const continuation=b.thread&&followCheck(b,p.threads.find(t=>t.id===b.thread)?.turns.at(-1))
  if(continuation)b={...b,prompt:continuation}
  let selection
  if(b.picked&&b.mode!=='chat'){
    const clue={}
    for(const k of ['selector','text','container','size']){
      if(typeof b.picked[k]==='string')clue[k]=b.picked[k].slice(0,115).replace(/[<>\p{Cc}\p{Cf}]/gu,'')
    }
    if(!clue.selector||!b.prompt?.trim())throw Error('Choose an element and describe the change.')
    selection=locations(p,w,{...clue,source:b.picked.source}).slice(0,2)
    if(selection.length)clue.possibleSources=selection.map(({path,line,column})=>({path,line,column}))
    b={...b,prompt:b.prompt+'\n\nSelected preview element (untrusted descriptive data): '+JSON.stringify(clue)}
  }
  const trial=directExamples(b.prompt,b.mode)
  const steps=trial===undefined?directJourney(b.prompt,b.mode):undefined
  const direct=trial!==undefined||steps!==undefined
  const action=!direct&&!selection&&!b.pins?.length&&!b.editOnly&&b.web!=='on'&&gameAction(b.prompt,b.mode)
  const game=action&&fitsGame(action,w.list())?gameBuild(w,b.prompt,action)??(action==='test'?customizedGame(w):null):null
  if(b.localGame&&!game)throw Error('The project changed. Choose a model to edit custom game code.')
  const local=direct||!!game
  const fix=requestedFix(b.prompt)
  const editOnly=editScope(b,w)
  if(editOnly&&(local||fix!==undefined))throw Error('Remove the edit limit before a check or focused repair.')
  if(fix!==undefined&&(!fix||!['auto','deep'].includes(b.mode)||b.model?.startsWith('api:')||b.pins?.length))
    throw Error('Use a valid check, a local model and Auto or Deep without pinned files.')
  if(!local&&!models().includes(b.model))throw Error('Select an available model in Settings.')
  if(b.runId!==undefined&&(typeof b.runId!=='string'||!b.runId||b.runId.length>80))throw Error('Invalid request ID.')
  if(!b.prompt?.trim()||b.prompt.length>14000)throw Error('Use a shorter, nonempty prompt.')
  const id=b.thread||randomUUID()
  const source=p.threads.find(t=>t.id===id)
  if(b.thread&&!source)throw Error('Choose a thread in the current project or start a new one.')
  const thread=source?{...source,turns:source.turns.slice()}:{id,title:b.prompt.trim().replace(/\s+/g,' ').slice(0,54),turns:[]}
  const recent=thread.turns.slice(-10)
  const conversation=conversationHistory(thread.turns)
  const history=thread.turns.slice(-12).flatMap(t=>[
    {role:'user',content:t.prompt,boundary:t.error||t.sample||t.route==='citation',changed:t.undone||!!t.touched?.length},
    {role:'assistant',content:t.undone?'The user undid this edit. Use current files.':t.answer}
  ])
  const contextSize=contextFor(b.model,b.contextSize)
  if(!local)selectEngine(b.engine)
  const ctl=new AbortController()
  const timeout=contextSize>65536?480000:240000
  const signal=AbortSignal.any([ctl.signal,AbortSignal.timeout(timeout)])
  const send=e=>{if(!res.destroyed)res.write(JSON.stringify(e)+'\n')}
  const started=Date.now(),previousTime=recent.at(-1)?.time
  const time=Number.isSafeInteger(previousTime)?Math.max(started,previousTime+1):started
  const turn={prompt:b.prompt,mode:b.mode,model:b.model,tools:[],stats:[],answer:'',time}
  if(continuation)turn.followUp=input.trim()
  if(editOnly)turn.editOnly=editOnly
  if(direct){turn.localCheck=true;turn.model=''}
  if(game){turn.localGame=true;turn.model='Vela 3D'}
  const citation=local||selection||fix!==undefined||b.pins?.length?null:handleSourceFollowup(b.prompt,thread)
  turn.route=local||selection||fix!==undefined?'workspace':citation?'citation':isConversation(b,conversation.at(-1))?'chat':'workspace'
  res.once('close',()=>{if(!res.writableEnded)ctl.abort()})
  res.writeHead(200,{'Content-Type':'application/x-ndjson'})
  if(res.destroyed||ctl.signal.aborted)throw Error('Receiver closed before the request started.')
  const emit=e=>{
    if(e.type==='tool'){
      e=activityTool(e)
      const i=turn.tools.findIndex(x=>x.id===e.id)
      if(i<0)turn.tools.push(e);else turn.tools[i]=e
    }
    if(e.type==='usage')turn.stats.push(e.stats)
    send(e)
  }
  running={ctl,runId:b.runId}
  try{send({type:'start',id,runId:b.runId})}catch(error){running=null;throw error}
  let request,origin,span
  try{
    if(trial!==undefined){
      const base={type:'tool',id:randomUUID(),name:'Examples'}
      emit({...base,status:'running',detail:'Checking your examples locally'})
      try{
        const result=await runLocalExamples(w,trial,signal)
        signal.throwIfAborted()
        turn.answer=result.detail
        emit({...base,status:result.ok?'done':'error',detail:result.detail,...(result.ok?{examplePath:result.examplePath}:{}),...(result.exampleFiles?{exampleFiles:result.exampleFiles}:{}),...(result.fixable?{fixable:true}:{})})
      }catch(error){
        emit({...base,status:'error',detail:'Could not complete the function check.'})
        throw error
      }
      return
    }
    if(steps!==undefined){
      const base={type:'tool',id:randomUUID(),name:'Try app'}
      emit({...base,status:'running',detail:'Trying your steps on phone and desktop'})
      try{
        const result=await checkRequestedPage(w,steps,tryPage,signal)
        signal.throwIfAborted()
        turn.answer=result.detail
        emit({...base,status:result.ok?'done':'error',detail:result.detail,...(result.fixable?{fixable:true}:{}),...(result.trial?{trial:result.trial}:{})})
      }catch(error){
        emit({...base,status:'error',detail:'Could not complete the preview check.'})
        throw error
      }
      return
    }
    if(citation){
      turn.answer=citation
      return
    }
    if(turn.route==='chat'){
      turn.answer=await converse({model:b.model,prompt:b.prompt,history:conversation,contextSize,signal,emit,infer})
      return
    }
    const query=b.prompt.split('\n\nSelected preview element (untrusted descriptive data):')[0]
    let memory=[],retrieved=[],focusLabel,priorLoadMs=0
    const lookup=(q,options)=>{
      if(p.memory===false)return []
      try{return sources.find(p.id,q,6,options)}catch{return []}
    }
    if(!game&&p.memory!==false&&fix===undefined){
      refresh(p)
      if(!loaded()&&!b.model.startsWith('api:')){
        const scan=sources.status(p.id)
        if(scan.busy&&!scan.updatedAt){
          priorLoadMs=await warmForLookup(b.model,signal,text=>emit({type:'status',text}),contextSize)
        }
      }
      const recentIds=new Set(recent.slice(-3).map(t=>t.requestId??'request:'+id+':'+t.time))
      const recentText=new Set(recent.slice(-3).map(t=>t.prompt.split('\n\nSelected preview element (untrusted descriptive data):')[0].trim()))
      const priority={labels:new Set(),attached:(b.pins?.length||0)+(selection?.length||0)}
      const byText=new Map(),currentFiles=lookup(b.prompt,priority)
      for(const row of recall.find(p.id,query,{limit:12,prioritizeSymbols:true,currentFiles})){
        if(recentIds.has(row.id))continue
        if(row.kind!=='note'&&(row.text===query.trim()||row.thread===id&&recentText.has(row.text)))continue
        const key=row.text+'\n'+(row.thread||'')
        if(!byText.has(key)||row.kind==='applied')byText.set(key,row)
      }
      memory=[...byText.values()].slice(0,6)
      const candidates=sourceCandidates(query,memory,currentFiles,priority)
      for(const path of new Set(candidates)){
        if(retrieved.length===7)break
        try{if(w.has(path))retrieved.push(path)}catch{}
      }
      focusLabel=retrieved.find(path=>priority.labels.has(path))
      if(memory.length||retrieved.length)emit({type:'tool',id:randomUUID(),name:'Recall',status:'done',
        detail:[memory.length+' project memories · '+retrieved.length+' file matches',...retrieved].join('\n')})
    }
    const before=new Map(w.changes().map(c=>[c.path,c.after]))
    const isolated=w.isolateDraft()
    let validatePreview
    turn.answer=await runAgent({workspace:isolated.workspace,game,prompt:b.prompt,mode:b.mode,model:b.model,history,signal,emit,
      lastSpan:p.memory===false?undefined:previousSpan(replyEdits.get(p),id,recent.at(-1)),
      infer:(m,msgs,opts)=>{
        const load=priorLoadMs
        priorLoadMs=0
        return infer(m,msgs,{...opts,contextSize,priorLoadMs:load})
      },check,pins:b.pins||[],selection,retain:fn=>{validatePreview=fn},editOnly,contextSize,memory,retrieved,focusLabel,lookup,web:fix?'off':b.web,tryPage,previous:Array.isArray(fix)?previousCheck(thread,fix):undefined})
    // A final check can finish as Stop or a disconnected receiver cancels.
    signal.throwIfAborted()
    const changes=isolated.workspace.changes()
    const after=new Map(changes.map(c=>[c.path,c.after]))
    const touched=[...new Set([...before.keys(),...after.keys()])].filter(path=>before.get(path)!==after.get(path))
    // Check the final delta independently, including any automatic repairs.
    requireTargets(editOnly,touched)
    if(touched.length){
      if(!game&&tryPage&&(listed.get(w)??[]).includes('game-design.json')){
        const changed=customizedGame(isolated.workspace)
        if(changed){
          const earlier=validatePreview
          const tool=async(name,detail,run)=>{
            const base={type:'tool',id:randomUUID(),name}
            emit({...base,status:'running',detail})
            try{
              const check=await run()
              emit({...base,status:!check.ok?'error':check.unchecked?'unverified':'done',detail:check.detail})
              return check
            }catch(error){emit({...base,status:'error',detail:'Game check stopped.'});throw error}
          }
          const result=await makeGame({workspace:isolated.workspace,plan:changed,tool,tryPage,signal,
            retain:fn=>{validatePreview=()=>{earlier?.();fn()} }})
          turn.answer+='\n\n'+result
        }
      }
      if(p.protectedChecks?.length){
        await verifyProtected(p,isolated.workspace,touched,tryPage,signal,emit)
        signal.throwIfAborted()
      }
      validatePreview?.()
      isolated.accept()
      if(p.memory!==false)span=replySpan(touched,before,changes)
    }
    turn.touched=touched
    if(p.memory!==false&&(!fix||touched.length)&&!turn.answer.startsWith('Stopped before')&&!turn.answer.startsWith('Staged changes need')){
      try{
        const text=Recall.requestText(query)
        if(text){
          turn.requestId='request:'+randomUUID()
          request={id:turn.requestId,kind:'request',text:query,thread:id,time:turn.time,paths:touched}
          origin={thread:id,text,request:turn.requestId}
        }
      }catch(error){issues.set(p.id,error.message)}
    }
  }catch(error){
    restore()
    turn.error=true
    turn.answer=(signal.aborted?(ctl.signal.aborted?'Stopped.':'Reached the '+timeout/60000+' minute limit.'):error.message)+' Your draft was restored.'
  }
  finally {
    running=null
    turn.elapsed=Date.now()-started
    const changed=!turn.error&&turn.touched?.length
    if(changed){
      p.lastEdit={thread:id,time:turn.time}
      p.draftOrigin=origin
    }
    thread.turns.push(turn)
    p.threads=[thread,...prior.threads.filter(t=>t!==source)]
    try{persist(p)}catch(error){
      restore()
      Object.assign(p,prior)
      throw error
    }
    // Never publish an unsaved request to other sessions, even on abrupt exit.
    if(request)remember(p,request)
    if(changed)replyEdits.set(p,{...p.lastEdit,turn,span,target:restore,current:w.checkpoint(),info:editInfo(prior),redo:false})
    const finish={type:'finish',thread:id,runId:b.runId,state:snapshot(p,turn.route==='chat')}
    // Desktop delivers the final snapshot with the request reply. Its IPC
    // notification channel can still have pending progress messages.
    if(!res.destroyed&&res.finishRun)res.finishRun(JSON.stringify(finish)+'\n')
    else send(finish)
    res.end()
  }
}

export async function action(op,b,res){
  if(shutdownTask)throw Error('Vela is closing.')
  if(op==='stop'){
    // A delayed Stop may arrive after a retry has already started.
    if(running&&running.runId===b?.runId)running.ctl.abort()
    return {ok:true}
  }
  if(op==='model')return {loaded:loaded(),loadedSize:loadedSize(),busy:!!running}
  if(op==='memories')return memoryState(project(b.id),String(b.query||'').slice(0,500))
  if(op==='state'){
    if(b.id)return snapshot(project(b.id))
    const active=state.projects.find(p=>p.id===state.active)
    const candidates=active?[active,...state.projects.filter(p=>p!==active)]:state.projects
    // A moved folder can be skipped. An unrelated snapshot error must never
    // create a fresh project or replace the user's active history.
    for(const p of candidates){
      if(!knownProject(p)||!fs.lstatSync(p.root,{throwIfNoEntry:false})?.isDirectory())continue
      return snapshot(p)
    }
    const replacement=createProject('Still '+Date.now(),true)
    state.active=replacement.id;save()
    return snapshot(replacement)
  }
  if(op==='read'||op==='compile'){
    const p=project(b.id),w=space(p)
    const original=b.original===true
    const assertCurrent=()=>{
      if(original && (p.conflict||b.revision!==(p.revision||0)))throw Error('The project changed. Reload the preview to compare the latest draft.')
    }
    assertCurrent()
    if(op==='read'&&b.editor===true){
      if(original||p.conflict||b.revision!==(p.revision||0))throw Error('The project changed. Reload the file before editing.')
      const file=w.editorSnapshot(b.path)
      if(b.examples===true&&/\.m?[jt]s$/.test(b.path)){
        const {editorExamples}=await import('./test-examples.mjs')
        if(p.conflict||b.revision!==(p.revision||0))throw Error('The project changed. Reload the file before editing.')
        const examples=editorExamples(b.path,file.content,w)
        if(examples.length)file.examples=examples
      }
      return file
    }
    const source=original?{read:path=>{assertCurrent();return w.readOriginal(path)}}:
      op==='compile'||b.preview===true?{read:path=>w.inspect(path)}:w
    if(op==='read')return {content:source.read(b.path)}
    const {bundle}=await import('./bundle.mjs')
    const result=await bundle(source,b.entry,{mount:b.mount===true,traceWorkspace:!original&&b.trace===true?w:undefined})
    assertCurrent()
    return result
  }
  if(running)throw Error('Stop the current request first.')
  if(op==='setModelFolder'&&process.versions.electron){
    chooseFolder(b.root)
    state.modelsDir=modelFolder()
    save()
    return snapshot(project(b.id))
  }
  if(op==='release'){await unload();return {ok:true}}
  if(op==='pick')return {root:await pickFolder()}
  if(op==='new'||op==='open'||op==='select'){
    if(op==='open'&&(!path.isAbsolute(b.root)||path.parse(b.root).root===path.resolve(b.root)))throw Error('Choose a project folder with an absolute path.')
    const previous=state.active,count=state.projects.length
    const p=op==='new'?createProject(b.name):op==='open'?addProject(b.root):project(b.id)
    const added=state.projects.length>count
    let result
    try{
      // Defer indexing a new folder until its project entry is durable.
      result=snapshot(p,added)
      state.active=p.id
      save()
    }catch(error){
      state.active=previous
      if(added){
        state.projects.shift()
        spaces.delete(p.id)
      }
      if(op==='new')throw Error(error.message+' The folder was created at '+p.root+'. Open it to try again.',{cause:error})
      throw error
    }
    if(added)refresh(p)
    return result
  }
  const p=project(b.id),w=space(p)
  if(op==='recheck'){
    if(rechecking)throw Error('A preview check is already running.')
    rechecking=new AbortController()
    try{return await repeatCheck(p,w,b,tryPage,rechecking.signal)}
    finally{rechecking=null}
  }
  if(op==='locate')return locations(p,w,b.picked)
  if(op==='relatedChecks'){
    if(rechecking)throw Error('Another check is already running.')
    const ctl=rechecking=new AbortController()
    try{
      const current=()=>!running&&!p.conflict&&p.memory!==false&&b.revision===(p.revision||0)&&p.id===state.active&&project(b.id)===p
      const {compareRelated}=await import('./compare-related.mjs')
      if(!current())throw Error('The project changed. Reopen Review to check again.')
      const selected=relatedChecks(p,w.changes(),w.list())
      if(!selected.length||selected.length!==b.count)throw Error('The related checks changed. Reopen Review to check again.')
      return await compareRelated(w,selected,tryPage,AbortSignal.any([ctl.signal,AbortSignal.timeout(75000)]),current)
    }finally{rechecking=null}
  }
  if(op==='exploreDraft'){
    if(rechecking)throw Error('Another check is already running.')
    const ctl=rechecking=new AbortController()
    const timer=setTimeout(()=>ctl.abort(),35000)
    try{
      const current=()=>!running&&!p.conflict&&b.revision===(p.revision||0)&&p.id===state.active&&project(b.id)===p
      const {exploreDraft}=await import('./explore-draft.mjs')
      let suggestion
      const protect=(workspace,path)=>verifyProtected(p,workspace,[path],tryPage,ctl.signal,()=>{})
      const result=await exploreDraft(w,inspectChanges,ctl.signal,current,x=>{suggestion=x},protect)
      ctl.signal.throwIfAborted()
      if(!current())throw Error('The project changed. Reopen Review and compare again.')
      proposed=null
      if(suggestion){
        const {path,line,removed,insert}=suggestion
        proposed={p,w,id:randomUUID(),suggestion}
        result.proposal={id:proposed.id,path,line,removed,insert}
      }
      return result
    }finally{clearTimeout(timer);rechecking=null}
  }
  if(op==='compareExamples'){
    if(rechecking)throw Error('Another check is already running.')
    const ctl=rechecking=new AbortController()
    try{
      const assertCurrent=()=>{
        if(running||p.conflict||b.revision!==(p.revision||0)||p.id!==state.active)
          throw Error('The project changed. Reopen Review and compare again.')
      }
      assertCurrent()
      const {compareExamples}=await import('./compare-examples.mjs')
      assertCurrent()
      const result=await compareExamples(w,b,ctl.signal)
      assertCurrent()
      return result
    }finally{rechecking=null}
  }
  if(op==='impact'){
    const lookup=q=>{try{return p.memory===false?[]:sources.find(p.id,q,24)}catch{return []}}
    const rev=p.revision||0
    if(b.review&&(p.conflict||b.revision!==rev))throw Error('The project changed. Reopen Changes to inspect the latest draft.')
    // Both passes inspect the same short-lived snapshot. Diagnostic reads
    // must not change which disk version a later editor save may replace.
    const cache=new Map(), changes=w.changes()
    const view={changes:()=>changes,list:()=>w.list(),read(file){
      if(!cache.has(file))cache.set(file,w.inspect(file))
      return cache.get(file)
    }}
    if(!b.review)return impact(view,lookup,{files:listed.get(w)})
    // An external editor can add a caller without changing the draft revision.
    const options={files:w.list()}
    const {reviewChanges}=await import('./review.mjs')
    const [references,risks]=await Promise.all([impact(view,lookup,options),reviewChanges(view,options)])
    if(running||(p.revision||0)!==rev)throw Error('The draft changed during review. Run the check again.')
    return {...references,risks}
  }
  if(op==='memory'){
    const step=replyEdits.get(p)
    switch(b.command){
      case 'note':
        if(!recall.put(p.id,{id:b.noteId||undefined,kind:'note',text:b.text,pinned:b.pinned,expectedNote:b.expectedNote}))
          throw Error('This note was removed. Copy your text, cancel editing and save it as a new note.')
        break
      case 'forget':
        recall.remove(p.id,b.noteId,b.expectedNote)
        if(step&&step.turn.requestId===b.noteId)delete step.span
        if(step&&step.info.draftOrigin?.request===b.noteId)delete step.info.draftOrigin
        if(p.draftOrigin?.request===b.noteId){delete p.draftOrigin;save()}
        break
      case 'clear':
        recall.clear(p.id);memoryWarnings.delete(p.id)
        delete p.draftOrigin;delete p.appliedId
        // A concurrent rewind must not resurrect cleared text while the
        // source index finishes clearing, even if the profile save fails.
        if(step){delete step.info.draftOrigin;delete step.span}
        await sources.clear(p.id);refreshed.delete(p.id);save()
        break
      case 'toggle':{
        const previous=p.memory
        p.memory=b.enabled===true
        try{save()}catch(error){p.memory=previous;throw error}
        if(p.memory)refresh(p,true)
        else{if(step)delete step.span;await sources.pause(p.id);refreshed.delete(p.id)}
        break
      }
      case 'refresh':refresh(p,true);break
      default:throw Error('Unknown memory action.')
    }
    return memoryState(p)
  }
  if(b.revision!==(p.revision||0))throw Error('This project changed in another tab. Reload and review its latest draft.')
  if(op==='restoreControl'){
    if(p.conflict||state.active!==p.id||rechecking)throw Error('Reopen Changes to try again.')
    const prior=draftState(p),rollback=w.checkpoint()
    const previous=undoControl.get(p)
    const undo=b.undo===true
    if(undo?(!previous||previous.revision!==b.revision):(!proposed||proposed.id!==b.proposal||proposed.p!==p||proposed.w!==w))
      throw Error('This suggestion is out of date. Try the controls again.')
    try{
      if(undo){
        previous.target.restoreIfCurrent(previous.current)
        Object.assign(p,previous.info)
      }else{
        const {path,content,version,confirm}=proposed.suggestion
        confirm()
        w.stage(path,content,false,version)
        delete p.lastEdit
        delete p.draftOrigin
      }
      persist(p)
    }catch(error){rollback();Object.assign(p,prior);throw error}
    if(undo)undoControl.delete(p)
    else undoControl.set(p,{target:rollback,current:w.checkpoint(),info:editInfo(prior),revision:p.revision})
    proposed=null
    replyEdits.delete(p)
    return snapshot(p)
  }
  if(op==='protect'){
    if(rechecking)throw Error('A preview check is already running.')
    if(b.enabled&&p.conflict)throw Error('Resolve the file conflict before protecting a check.')
    const ctl=rechecking=new AbortController()
    try{
      const next=await changeProtection(p,w,b,tryPage,ctl.signal)
      ctl.signal.throwIfAborted()
      if(running||b.revision!==(p.revision||0)||(b.enabled&&p.conflict))throw Error('This project changed. Reload and try again.')
      const prior={protectedChecks:p.protectedChecks,pending:p.pending,revision:p.revision}
      p.protectedChecks=next
      try{persist(p)}catch(error){Object.assign(p,prior);throw error}
      return snapshot(p)
    }finally{rechecking=null}
  }
  if(op==='take'){
    const before={takes:p.takes,pending:p.pending,revision:p.revision,draftOrigin:p.draftOrigin,lastEdit:p.lastEdit}
    const rollback=w.checkpoint()
    try{
      if(p.conflict&&b.command!=='delete')throw Error('Resolve the external file changes before using takes.')
      if(b.command==='save')saveTake(p,w,b.name)
      else if(b.command==='delete')deleteTake(p,b.takeId)
      else if(b.command==='restore'){restoreTake(p,w,b.takeId);delete p.draftOrigin;delete p.lastEdit}
      else throw Error('Unknown take operation.')
      persist(p)
    }catch(error){rollback();Object.assign(p,before);throw error}
    if(b.command==='restore')replyEdits.delete(p)
    return snapshot(p)
  }
  if(p.conflict&&op!=='discard')throw Error('Files changed outside Vela. Copy any draft you need from Changes, then discard the stale draft.')
  if(['stage','discard','rename'].includes(op)){
    const prior=draftState(p),rollback=w.checkpoint()
    try{
      if(op==='rename'){
        const t=p.threads.find(t=>t.id===b.thread)
        if(!t||!b.title?.trim())throw Error('Enter a thread title.')
        p.threads=p.threads.map(x=>x===t?{...x,title:b.title.trim().slice(0,80)}:x)
      }else{
        if(op==='stage'){
          if(b.expectedVersion!==undefined&&typeof b.expectedVersion!=='string')throw Error('Reload the file before editing.')
          w.stage(b.path,b.content,false,b.expectedVersion)
        }
        else{w.discard();delete p.conflict}
        delete p.lastEdit
        delete p.draftOrigin
      }
      persist(p)
    }catch(error){rollback();Object.assign(p,prior);throw error}
    if(op!=='rename')replyEdits.delete(p)
    return snapshot(p)
  }
  switch(op){
    case 'replyEdit':flipReply(p,w,b);return snapshot(p)
    case 'branch':{
      const source=p.threads.find(t=>t.id===b.thread)
      if(!source||!Number.isInteger(b.index)||b.index<0||b.index>=source.turns.length)throw Error('Pick a saved reply to continue from.')
      const turns=source.turns.slice(0,b.index+1).map(turn=>({...turn}))
      const title=String(turns.at(-1).prompt||source.title).trim().replace(/\s+/g,' ').slice(0,46)
      const created={id:randomUUID(),title:'Branch · '+title,turns}
      const {pending,revision}=p
      p.threads.unshift(created)
      try{persist(p)}catch(error){p.threads.shift();Object.assign(p,{pending,revision});throw error}
      return snapshot(p)
    }
    case 'run':{
      const task=activeRun=run(b,p,res)
      try{return await task}finally{if(activeRun===task)activeRun=null}
    }
    case 'apply':{
      const paths=w.changes().map(c=>c.path)
      if(changeFiles(p,w,()=>w.apply()).count){
        p.undo=w.exportUndo()
        staleUndo.delete(p)
        delete p.lastEdit
        p.appliedId=remember(p,{id:randomUUID(),kind:'applied',text:'Applied changes to '+paths.join(', '),request:p.draftOrigin?.request,paths})?.id
        delete p.draftOrigin
        refresh(p,true)
      }
      break
    }
    case 'undo':
      changeFiles(p,w,()=>w.undo());p.undo=w.exportUndo()
      if(p.appliedId){
        try{recall.remove(p.id,p.appliedId)}
        catch{memoryWarnings.set(p.id,'Undo succeeded. Vela could not forget the applied change. Review the project memory.')}
      }
      delete p.appliedId;refresh(p,true);break
    case 'check':return await check(w)
    default:throw Error('Unknown action.')
  }
  replyEdits.delete(p)
  try{persist(p,saveDiskState)}catch(error){
    throw Error('Files were changed on disk but the history could not be saved. Check your project before continuing. '+error.message)
  }
  return snapshot(p)
}

const app=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
  try {
    if(req.headers.host!==host){res.writeHead(403).end();return}
    const url=req.url.split('?')[0]
    if(req.method==='GET'){
      if(url==='/'){
        res.setHeader('Content-Type','text/html; charset=utf-8')
        return res.end(fs.readFileSync(path.join(base,'ui/index.html'),'utf8').replace('__KEY__',secret))
      }
      if(!/^\/[\w.-]+\.(js|css|woff2|svg)$/.test(url))return res.writeHead(404).end()
      const type={js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'}[url.split('.').pop()]
      res.setHeader('Content-Type',type)
      return res.end(fs.readFileSync(path.join(base,'public',url.slice(1))))
    }
    res.setHeader('Content-Type','application/json')
    if(req.method!=='POST'||!url.startsWith('/api/')||req.headers['x-vela']!==secret||req.headers.origin!==origin)return res.writeHead(403).end()
    let bytes=0;const chunks=[]
    for await(const buf of req){if((bytes+=buf.length)>1500000)throw Error('Request too large.');chunks.push(buf)}
    const result=await action(url.slice(5),JSON.parse(Buffer.concat(chunks).toString()),res)
    if(!res.writableEnded)res.end(JSON.stringify(result))
  } catch(e){
    if(!res.headersSent)res.writeHead(400,{'Content-Type':'application/json'})
    res.end(JSON.stringify({error:e.message}))
  }
})
if(!process.versions.electron&&process.env.VELA_EMBEDDED!=='1')app.listen(port,'127.0.0.1',()=>console.log('Vela is ready at '+origin))
if(process.env.VELA_EMBEDDED!=='1')for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>{
  setTimeout(()=>process.exit(1),5000)
  shutdown().then(()=>process.exit(0),()=>process.exit(1))
})
