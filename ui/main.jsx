import {previewFormat} from '../server/deliverable.mjs'
import {gameAction,fitsGame} from '../server/games/spec.js'
import {directExamples,directJourney,requestedFix,followCheck} from '../server/journey.mjs'
import {dialogKey,messageKey} from './keyboard.js'
import {rate,overall,conflictingCounts} from './speed.js'
import {createRoot} from 'react-dom/client'
import {useEffect,useEffectEvent,useLayoutEffect,useRef,useState,useMemo,memo} from 'react'
import Memory from './Memory.jsx'
import Takes from './Takes.jsx'
import {Layers,GitBranch,Redo2,ArrowDown,GlobeLock,LockKeyhole,LockKeyholeOpen} from 'lucide-react'
import {NotebookText,ExternalLink,Download} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {diffLines} from 'diff'
import {ArrowUp,ArrowUpRight,Check,ChevronDown,ChevronRight,Folder,FolderOpen,PanelLeft,PanelRight,Plus,Search,Settings,SquarePen,Copy,Sun,Moon,Cpu,X,Pin,MousePointer2,FileCode2,FilePenLine,FilePlus,LoaderCircle,CheckCircle2,AlertCircle,Square,Undo2,Pencil,ShieldCheck,FlaskConical,MessageSquare,ScrollText,Zap,Brain,ChevronUp,SlidersHorizontal,BookOpen,GitCompareArrows,Globe,ChevronDown as Down} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './app.css'
import Studio from './Studio.jsx'
import results from './results.json'
import latest from './latest.json'

const token=document.querySelector('meta[name=vela]').content
async function api(action,body={},stream=false){
  if(window.vela){
    if(!stream)return window.vela.request(action,body)
    const encoder=new TextEncoder()
    return new Response(new ReadableStream({start(controller){
      window.vela.run(body,str=>controller.enqueue(encoder.encode(str))).then(()=>controller.close(),e=>controller.error(e))
    }}))
  }
  const res=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json','x-vela':token},body:JSON.stringify(body)})
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||'Vela could not finish this action. Reload the page.')
  if(stream)return res
  return res.json()
}
const nameOf=s=>s?.replace(/^api:/,'').replace(/\.gguf$/i,'').replace(/-(UD-)?[IQ]+\d.*$/i,'').replace(/-A\d+B/,'').replace(/-/g,' ').replace('Qwen3','Qwen 3')||'Choose model'
const duration=n=>(n/1000).toFixed(1)+'s'
const replyBatch=80
const modes={auto:['Auto','Chat or use project tools as needed',SlidersHorizontal],fast:['Fast','Shorter context, up to 3 calls',Zap],deep:['Deep','More room for multi-file edits',Brain],ask:['Ask','Read and explain without editing',MessageSquare],chat:['Chat','Direct reply without files or tools',MessageSquare]}
const themePref=()=>localStorage.getItem('vela-theme')||'light'
const Icon=({as:I,title,onClick,...props})=><button type="button" className="ico" aria-label={title} title={title} onClick={onClick} {...props}><I size={17}/></button>
function Request({prompt}){
  const marker='\n\nSelected preview element (untrusted descriptive data): '
  const split=prompt.lastIndexOf(marker)
  let el
  if(split>0){
    try {const data=JSON.parse(prompt.slice(split+marker.length));if(typeof data?.selector==='string' && typeof data?.text==='string')el=data}catch{}
  }
  const text=el?prompt.slice(0,split):prompt
  return <div className="request">{el&&<details className="picked"><summary><MousePointer2 size={12}/>{el.text||el.selector}</summary>{prompt.slice(split+marker.length)}</details>}{text}</div>
}
function activityLabel(t,count,failed,running){
  if(failed)return t.name+' failed'
  if(t.name==='Read')return (running?'Reading ':'Read ')+count+' file'+(count>1?'s':'')
  if(t.name==='Check')return t.detail.split('.')[0]
  if(['Examples','Try app'].includes(t.name))return t.detail.split('\n')[0]
  const labels=running
    ? {Edit:'Editing',Search:'Searching for',Create:'Creating',Recall:'Recalling','Web search':'Searching the web','Open page':'Opening page'}
    : {Edit:'Edited',Search:'Searched for',Create:'Created'}
  return labels[t.name]||t.name
}
const stepsText={reopen:'Reopen the app',click:'Click',check:'Toggle',fill:'Fill',choose:'Choose',visible:'is visible',absent:'is gone',enabled:'is enabled',disabled:'is disabled'}
function SavedTrial({tool,repeat,disabled}){
  const [result,setResult]=useState(null),[checking,setChecking]=useState(false)
  async function check(){
    if(checking||disabled)return
    setChecking(true)
    setResult(null)
    try{setResult(await repeat(tool.id))}
    catch(e){setResult({ok:false,detail:e.message})}
    finally{setChecking(false)}
  }
  return <section className="page-trial" aria-label={tool.examplePath?'Function example':'Preview steps'}>
    <div><button onClick={check} disabled={disabled||checking}>
      {checking?<LoaderCircle className="spin" size={13}/>:<FlaskConical size={13}/>}
      {checking?'Checking…':'Run again'}
    </button><span>{tool.examplePath||'Current page · Phone and desktop'}</span></div>
    <span role="status" className={result?.ok?'good':'err'}>{result?.detail}</span>
    {tool.examplePath?<small>{result?.exampleFiles?.join(' · ')||(!result&&tool.exampleFiles?.join(' · '))||(!result&&tool.detail)}</small>:<ol>{tool.trial.steps.map(([op,name,value],i)=><li key={i}>
      {op==='choose'?<>Choose <code>{JSON.stringify(value)}</code> in <strong>{name}</strong></>:
       op==='reopen'?stepsText.reopen:op==='fill'?<>Fill <strong>{name}</strong> with <code>{JSON.stringify(value)}</code></>:
       op==='check'||op==='click'?<>{stepsText[op]} <strong>{name}</strong></>:
       <><strong>{name}</strong> {stepsText[op]}</>}
    </li>)}</ol>}
  </section>
}
function Activity({tools,pending,repeat,disabled,revision}){
  const [detail,setDetail]=useState(-1)
  const groups=[]
  for(const t of tools){
    if(t.name==='Read'&&groups.at(-1)?.[0].name==='Read')groups.at(-1).push(t)
    else groups.push([t])
  }
  return <div className="trace">{groups.map((g,i)=>{
    const t=g[0],failed=g.some(t=>t.status==='error'),running=g.some(t=>t.status==='running')
    const I=running&&pending?LoaderCircle:failed||t.status==='unverified'?AlertCircle:({Read:BookOpen,Examples:FlaskConical,'Try app':FlaskConical,Search,Edit:FilePenLine,Create:FilePlus,Check:CheckCircle2,Recall:NotebookText,'Web search':Globe,'Open page':Globe})[t.name]||ScrollText
    const caption=activityLabel(t,g.length,failed,running)
    return <div key={i}><button className={'tool '+(failed?'err':'')} onClick={()=>setDetail(detail===i?-1:i)} aria-expanded={detail===i}>
      <I size={15} className={running&&pending?'spin':['Check','Examples','Try app'].includes(t.name)&&t.status==='done'?'good':''}/><span>{caption}</span>
      {['Edit','Create','Search','Web search','Recall','Open page'].includes(t.name)&&!failed&&<code>{t.detail.split('\n')[0]}</code>}
      {detail===i?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</button>
      {detail===i&&(repeat&&t.status==='done'&&((t.name==='Examples'&&t.examplePath)||(t.name==='Try app'&&Array.isArray(t.trial?.steps)&&
        t.trial.steps.length>0&&t.trial.steps.length<=24&&t.trial.steps.every(s=>Array.isArray(s)&&Object.hasOwn(stepsText,s[0])&&s.every(v=>typeof v==='string'))))?
        <SavedTrial key={t.id+':'+revision} tool={t} repeat={repeat} disabled={disabled||pending}/>:
        <pre>{g.map(t=>t.detail).join('\n')}</pre>)}</div>})}</div>
}
function External({href,children,...rest}){
  return <a {...rest} href={href} target="_blank" rel="noreferrer" onClick={e=>{if(window.vela){e.preventDefault();api('link',{href}).catch(()=>{})}}}>{children}</a>
}

const ResponseMarkdown=memo(function ResponseMarkdown({answer}){
  return <Markdown remarkPlugins={[remarkGfm]} components={{table:({node,...props})=><div className="table-scroll"><table {...props}/></div>,img:()=>null,a:({href,children})=>/^https?:/.test(href||'')?<External href={href}>{children}</External>:<span>{children}</span>}}>{answer}</Markdown>
})
const Turn=memo(function Turn({item,copy,fix,showStats,branch,busy,replyEdit,onFlip,dirty,repeat,revision,protection}){
  const {tools,answer,stats,prompt,error,elapsed,status,sample}=item
  const tps=rate(stats),last=stats.at(-1)
  const refs=new Map()
  for(const r of tools.flatMap(t=>t.sources||[]))if(!refs.get(r.url)?.read)refs.set(r.url,r)
  return <article tabIndex={-1}>
    <Request prompt={item.followUp??prompt}/>
    {Array.isArray(item.editOnly)&&item.editOnly.length>0&&item.editOnly.every(p=>typeof p==='string')&&
      <div className="scope-history" title={item.editOnly.join('\n')}><LockKeyhole size={11}/><span>Edits limited to {item.editOnly.join(', ')}</span></div>}
    <div className="by"><img src="/vela.svg" alt=""/>Vela {sample&&<small>Example run</small>}{item.undone&&<small>Edit undone</small>}
    {elapsed!=null&&<button className="time" title="View model run details" onClick={()=>showStats(item)}>{duration(elapsed)} <ChevronRight size={13}/></button>}</div>
    {tools.length>0&&<Activity tools={tools} pending={elapsed==null} repeat={repeat} disabled={busy||dirty} revision={revision}/>}
    {answer&&elapsed==null?<div className="answer" style={{whiteSpace:'pre-wrap'}}>{answer}</div>:answer&&<div className={'answer '+(error?'err':'')}><ResponseMarkdown answer={answer}/></div>}
    {refs.size>0&&<details className="sources"><summary>{[...refs.values()].filter(r=>r.read).length} pages read · {refs.size} sources</summary>
    {[...refs.values()].sort((a,b)=>Number(b.read)-Number(a.read)).map(r=><External href={r.url} key={r.url}><ExternalLink size={13}/><span>{r.title}<small>{new URL(r.url).hostname} · {r.read?'Page read':'Search result'}</small></span></External>)}</details>}
    {elapsed==null&&status&&!tools.some(t=>t.status==='running')&&<div className="working" role="status"><LoaderCircle className="spin" size={15}/>{answer&&!status.startsWith('Checking')?'Writing response':status}</div>}
    {answer&&elapsed!=null&&<div className="turnactions"><Icon as={Copy} title="Copy response" onClick={()=>copy(answer)}/>{branch&&<Icon as={GitBranch} title="Continue from here in a new thread" disabled={busy} onClick={branch}/>}
    {fix&&<button type="button" title="Draft a fix for this check" onClick={fix}>Fix this</button>}
    {protection&&<button type="button" disabled={busy||dirty} onClick={protection.click}
      title={protection.active?'Manage protected checks':protection.linked?'Check this function and its imports on future script edits':protection.file?'Require these examples to pass on future AI edits to '+protection.file:'Only stage future AI page edits that still pass this check at both widths'}>
      <ShieldCheck size={13}/>{protection.active?'Protected':'Protect'}</button>}
    {replyEdit&&<Icon as={replyEdit.redo?Redo2:Undo2} disabled={busy||dirty} title={replyEdit.redo?'Redo this edit':'Undo this edit'} onClick={onFlip}/>}
    <button onClick={()=>showStats(item)}>{item.localCheck?<><FlaskConical size={13}/>Local check</>:<><Cpu size={13}/>{nameOf(item.model)}</>}{last?.engine==='flyx'?' · FLYX':last?.engine==='hybrid'?' · Hybrid':''}{tps?' · '+tps+' decode tok/s':''}{last?.targetWords?' · '+last.words+(last.words===last.targetWords?'':' / '+last.targetWords)+' words':''}</button></div>}
  </article>
},(prev,next)=>prev.item===next.item&&prev.item.elapsed!=null&&prev.busy===next.busy&&prev.revision===next.revision&&!!prev.repeat===!!next.repeat&&!!prev.fix===!!next.fix&&prev.protection?.active===next.protection?.active&&prev.protection?.key===next.protection?.key&&prev.replyEdit===next.replyEdit&&prev.dirty===next.dirty&&(!next.replyEdit||prev.onFlip===next.onFlip))
function Changes({changes,review,preview,save,disabled}){
  const counts=useMemo(()=>{
    // One budget for the entire summary. Omit counts if any file is too large.
    const deadline=Date.now()+80
    let added=0,removed=0
    for(const c of changes){
      const timeout=deadline-Date.now()
      if(timeout<=0)return null
      const parts=diffLines(c.before||'',c.after,{maxEditLength:5000,timeout})
      if(!parts)return null
      for(const part of parts){
        if(part.added)added+=part.count
        if(part.removed)removed+=part.count
      }
    }
    return {added,removed}
  },[changes])
  return <div className="summary"><button type="button" className="open-review" onClick={review}><GitCompareArrows size={17}/><b>{changes.length} file{changes.length===1?'':'s'} changed</b>
    {counts&&<><span className="good">+{counts.added}</span><span className="err">−{counts.removed}</span></>}<span className="stretch"/><span className="review">Review <ChevronRight size={13}/></span></button>
  {preview&&<button type="button" className="save-app" onClick={preview}>Play</button>}
    {save&&<button type="button" className="save-app" disabled={disabled} onClick={save}>Save app</button>}
 </div>
}
function Modal({title,children,close}){
  const ref=useRef()
  useLayoutEffect(()=>{
    const dialog=ref.current
    dialog.showModal()
    dialog.querySelector(':scope > input, input[aria-label="Take name"]')?.focus()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} onKeyDown={dialogKey} role="dialog" aria-modal="true" aria-label={title} className="dialog"
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{
      if(e.target!==e.currentTarget)return
      const {top,right,bottom,left}=e.currentTarget.getBoundingClientRect()
      if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)close()
    }}>
  <header><h2>{title}</h2><Icon as={X} title="Close" onClick={close}/></header>{children}</dialog>
}
function ContextFiles({query,files,pins,pin}){
  const [limit,setLimit]=useState(80),list=useRef()
  useLayoutEffect(()=>{setLimit(80);list.current.scrollTop=0},[query])
  const term=query.toLowerCase(),matches=term?files.filter(p=>p.toLowerCase().includes(term)):files
  const more=()=>setLimit(n=>n+80)
  return <div ref={list} className="results" onScroll={e=>{
    const el=e.currentTarget
    if(limit<matches.length&&el.scrollHeight-el.scrollTop-el.clientHeight<120)more()
  }}>
    {matches.slice(0,limit).map(path=>{
      const slash=path.lastIndexOf('/'),selected=pins.includes(path)
      return <button key={path} className="option" title={path} aria-label={path} aria-pressed={selected} onClick={()=>pin(path)}>
        <FileCode2 size={16}/><span className="file-name"><b>{path.slice(slash+1)}</b>{slash>=0&&<small>{path.slice(0,slash)}</small>}</span>{selected&&<Check size={16}/>}
      </button>
    })}
    {limit<matches.length&&<button className="option" onClick={more}>Show more files</button>}
  </div>
}
const isSmall=()=>window.innerWidth<900
function App(){
 const [s,setS]=useState(null), [thread,setThread]=useState(null), [live,setLive]=useState(null),[model,setModel]=useState(''),[mode,setMode]=useState('auto'),[draft,setDraft]=useState(''),[pins,setPins]=useState([])
 const [side,setSide]=useState(window.innerWidth>=1060),[right,setRight]=useState(!isSmall()),[tab,setTab]=useState('preview'),[version,setVersion]=useState(0),[theme,setTheme]=useState(themePref)
 const [dialog,setDialog]=useState(''),[query,setQuery]=useState(''),[menu,setMenu]=useState(''),[message,setMessage]=useState(''),[stats,setStats]=useState(null),[loaded,setLoaded]=useState(''),[width,setWidth]=useState(51)
 const wholeRate=stats?.stats?overall(stats.stats,stats.elapsed):null
 const [task,setTask]=useState(''),lock=useRef('')
  const [install,setInstall]=useState(null)
 const [comparison,setComparison]=useState(null)
 const [applied,setApplied]=useState(null)
 const [format,setFormat]=useState('windows')
 const [chooseFormat,setChooseFormat]=useState(false)
 const busy=!!task,streaming=task==='run'
 // Keep project, thread and editor mounted together until the request commits.
 // The ref also covers hotkeys and duplicate clicks before React renders.
 const exclusive=(name,fn)=>async(...args)=>{
   if(lock.current)throw Error('Wait for the current action to finish.')
   lock.current=name;setTask(name)
   try{return await fn(...args)}finally{lock.current='';setTask('')}
 }
 const [picked,setPicked]=useState(null), [dirty,setDirty]=useState(false)
 const [locations,setLocations]=useState(null),[reveal,setReveal]=useState(null)
 const describePick=el=>JSON.stringify(el,['selector','text','container','size'])
 const matches=locations?.picked===picked&&locations?.id===s?.id&&locations?.revision===s?.revision?locations.rows:[]
 useEffect(()=>{
   if(!s?.id||!picked)return
   let stale=false
   api('locate',{id:s.id,picked}).then(rows=>{if(!stale)setLocations({id:s.id,picked,revision:s.revision,rows})}).catch(()=>{})
   return ()=>{stale=true}
 },[s?.id,s?.revision,picked])
 const [web,setWeb]=useState(()=>localStorage.getItem('vela-web')||'auto')
 const [limits,setLimits]=useState(()=>{try{return JSON.parse(localStorage.getItem('vela-window'))||{}}catch{return {}}})
 const [residentSize,setResidentSize]=useState()
 const [engine,setEngine]=useState(()=>['stock','tuned','flyx','hybrid'].includes(localStorage.getItem('vela-engine'))?localStorage.getItem('vela-engine'):'flyx')
 const profiles=s?.profiles?.[model]||[]
 const contextSize=profiles.find(p=>p.size===limits[model])?.size||profiles.find(p=>p.default)?.size||24576
 const profile=profiles.find(p=>p.size===contextSize)
 const hybridProfile=profiles.find(p=>p.hybrid)
 const flyxProfile=profiles.find(p=>p.flyx)
 const activeEngine=engine==='hybrid'&&profile?.hybrid?'hybrid':engine==='flyx'&&profile?.flyx?'flyx':engine!=='stock'&&profile?.tuned?'tuned':'stock'
 const setContext=n=>{const next={...limits,[model]:n};setLimits(next);localStorage.setItem('vela-window',JSON.stringify(next))}
 const drafts=useRef(new Map()),replayStore=useRef(null),composer=useRef(null)
 const [unsent,setUnsent]=useState([])
 const [limitEdits,setLimitEdits]=useState(false)
 useLayoutEffect(()=>{composer.current={draft,picked,pins,limitEdits,unsent}},[draft,picked,pins,limitEdits,unsent])
 const hasPrompt=d=>d.draft||d.picked||d.pins.length
 // Clearing file context must never silently turn a limited request into
 // an unrestricted one. If a target is missing, the server stops the request.
 const retain=d=>({draft:d.draft,pins:d.limitEdits?d.pins:[],limitEdits:!!d.limitEdits,picked:null})
 const recoverable=items=>items.map(retain)
 function loadPrompt(d){
   if(d?.pins?.length||d?.picked)setMode(m=>m==='chat'?'auto':m)
   setDraft(d?.draft||'');setPins(d?.pins||[]);setPicked(d?.picked||null);setLimitEdits(!!d?.limitEdits&&!!d?.pins?.length)
 }
 function recoverPrompt(){
   const next=unsent.slice(1)
   if(hasPrompt(composer.current))next.push({draft,picked,pins,limitEdits})
   setUnsent(next);loadPrompt(unsent[0])
   input.current?.focus()
 }
 function clearDraftContext(id){
   for(const [key,d] of drafts.current)if(key.startsWith(id+'-'))drafts.current.set(key,{...retain(d),unsent:recoverable(d.unsent),position:d.position,cursor:d.cursor})
   setUnsent(recoverable)
   if(!limitEdits)setPins([])
   setPicked(null);setLocations(null);setReveal(null)
 }
 const take=data=>act('take',data)
 function readingPosition(){
   const el=transcript.current
   if(!thread||follow.current||!el)return null
   const pos={top:el.scrollTop,history}
   if(!el.firstElementChild)return pos
   const top=el.getBoundingClientRect().top
   const articles=el.querySelectorAll('article')
   for(let i=0;i<articles.length;i++){
     const rect=articles[i].getBoundingClientRect()
     if(rect.bottom>top)return {...pos,index:i,offset:top-rect.top}
   }
   return pos
 }
 function swapDraft(projectId,next,files=s?.files){
    if(s){
      const position=readingPosition()
      const field=input.current
      const cursor=field?.value ? {start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,top:field.scrollTop} : null
      drafts.current.set(s.id+'-'+thread,{...composer.current,position,cursor})
    }
    const saved=drafts.current.get(projectId+'-'+(next||null))
    setHistory(saved?.position?.history||null)
    // A project may have changed on disk while this thread was hidden.
    const available=d=>!d?.limitEdits&&d?.pins?.length&&files?{...d,pins:d.pins.filter(p=>files.includes(p))}:d
    loadPrompt(available(saved));setUnsent((saved?.unsent||[]).map(available))
 }
 const follow=useRef(true),lastTop=useRef(0),input=useRef(),transcript=useRef(),timer=useRef(),main=useRef()
 const layout=()=>isSmall()?'single':window.innerWidth<1060?'narrow':'wide'
 const [size,setSize]=useState(layout),previousPanel=useRef('')
 const drawer=side&&size!=='wide',covered=right&&size==='single'
 useEffect(()=>{
   const resize=()=>setSize(layout())
   window.addEventListener('resize',resize)
   return ()=>window.removeEventListener('resize',resize)
 },[])
 const panelFocus=drawer?'sidebar':covered?'workspace':''
 useLayoutEffect(()=>{
   const old=previousPanel.current
   previousPanel.current=panelFocus
   const root=main.current
   if(!root)return
   if(panelFocus==='sidebar')root.parentElement.querySelector(':scope > aside button')?.focus()
   else if(panelFocus==='workspace')root.querySelector('.vs-tabs button[aria-pressed=true]')?.focus()
   else if(old)root.querySelector('.bar button[title="Show '+old+'"]')?.focus()
 },[panelFocus,s?.id])
 const [away,setAway]=useState(false)
 const [history,setHistory]=useState(null),anchor=useRef()
 function jump(){
   follow.current=true;setAway(false)
   if(history?.temporary)setHistory(null)
   const el=transcript.current
   if(el){el.scrollTop=el.scrollHeight;lastTop.current=el.scrollTop}
 }
 function trackScroll(e){
   const el=e.currentTarget
   // Font swaps can move Chromium's scroll anchor farther down before resize.
   const movedUp=el.scrollTop<lastTop.current
   lastTop.current=el.scrollTop
   if(follow.current&&!movedUp)return
   const atEnd=el.scrollHeight-el.scrollTop-el.clientHeight<32
   if(atEnd===follow.current)return
   follow.current=atEnd;setAway(!atEnd)
   // A reply finishing in the background must not evict the one being read.
   if(!atEnd&&!history)setHistory({thread,project:s.id,start,temporary:true})
   if(atEnd&&history?.temporary)setHistory(null)
 }
 const allowLeave=()=>!dirty||window.confirm('Discard your unstaged code edit?')
 const showPreview=files=>files.some(p=>/^(?:index\.html?|(?:src\/)?(?:App|main|index)\.[jt]sx)$/i.test(p))
 const active=s?.threads.find(t=>t.id===thread)
 const last=active?.turns.at(-1)
 const fromSample=active?.turns.length===1&&last?.sample&&!pins.length&&!picked?draft.trim():''
 const here=useMemo(()=>(s?.changes||[]).filter(c=>last?.touched?.includes(c.path)||(last?.sample&&c.path==='app.js')),[s?.changes,last])
 const notify=msg=>{clearTimeout(timer.current);setMessage(msg);timer.current=setTimeout(()=>setMessage(''),5000)}
 const run=fn=>async(...args)=>{try{return await fn(...args)}catch(e){notify(e.message)}}
 const copy=run(async text=>{await navigator.clipboard.writeText(text);notify('Copied')})
 const popup=(v,val='')=>{setQuery(val);setDialog(v);setMenu('')}
 const panel=t=>{setRight(true);setTab(t);setMenu('')}
 const changeProject=(n,id)=>{
    if(n.recovery)notify(n.recovery)
    const target=id||n.threads[0]?.id||null
    swapDraft(n.id,target,n.files)
    setS(n);setLoaded(n.loaded);setResidentSize(n.loadedSize);setThread(target);setMenu('');setDialog('');setVersion(x=>x+1)
    setTab(showPreview(n.files)?'preview':'code')
    if(!n.files.length||isSmall())setRight(false)
    else setRight(true)
    if(window.innerWidth<1060)setSide(false)
 }
 useEffect(()=>{run(async()=>{let n=await api('state');changeProject(n);setModel(n.models.includes(localStorage.getItem('vela-model'))?localStorage.getItem('vela-model'):n.preferred||n.models[0]||'')})()
 const poll=setInterval(()=>api('model').then(r=>{setLoaded(r.loaded);setResidentSize(r.loadedSize)}).catch(()=>{}),8000);return()=>clearInterval(poll)},[])
 useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('vela-theme',theme)},[theme])
 useLayoutEffect(()=>{if(input.current){input.current.style.height='auto';input.current.style.height=Math.min(170,Math.max(58,input.current.scrollHeight))+'px'}},[draft])
 useLayoutEffect(()=>{
   const saved=drafts.current.get(s?.id+'-'+thread),field=input.current
   const {position:pos,cursor}=saved||{},el=transcript.current
   if(cursor&&field?.value===saved.draft){
     field.setSelectionRange(cursor.start,cursor.end,cursor.direction)
     field.scrollTop=cursor.top
   }
   if(!pos||!el){setHistory(null);jump();return}
   // The earlier batch and composer height are restored before placing the reader.
   const article=pos.index!=null&&el.querySelectorAll('article')[pos.index]
   if(article){
     const rect=article.getBoundingClientRect()
     el.scrollTop+=rect.top-el.getBoundingClientRect().top+Math.min(pos.offset,rect.height-1)
   }else el.scrollTop=pos.top
   lastTop.current=el.scrollTop
   follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<32
   setAway(!follow.current)
 },[s?.id,thread])
 useLayoutEffect(()=>{
   const saved=anchor.current
   anchor.current=null
   if(!saved?.node.isConnected)return
   // Preserve the first visible reply even when Chromium already anchored it.
   transcript.current.scrollTop+=saved.node.getBoundingClientRect().top-saved.y
   if(saved.keyboard)saved.node.focus({preventScroll:true})
 },[history])
 useLayoutEffect(()=>{
   const el=transcript.current
   if(!el)return
   // Follow content growth and composer resizing only while reading the end.
   const observer=new ResizeObserver(()=>{if(follow.current)el.scrollTop=el.scrollHeight})
   observer.observe(el)
   observer.observe(el.firstElementChild)
   return ()=>observer.disconnect()
 },[s?.id])
 const openTakes=()=>{if(dirty)return notify('Stage your code edit first with Ctrl+S.');if(s&&!busy)popup('Takes')}
 const takesShortcut=useEffectEvent(()=>{if(!dialog)openTakes()})
 const newThread=useEffectEvent(()=>{if(s)fresh()})
 useEffect(()=>{const close=e=>{if(!e.target.closest('.dropdown'))setMenu('')}
 const key=e=>{if(e.key==='Escape'&&(drawer||dialog))e.stopPropagation()
 if(lock.current==='take'){if(e.ctrlKey||e.metaKey)e.preventDefault();return}if(dialog)return
 if(e.key==='Escape'){setMenu('');if(drawer)setSide(false);else if(covered&&!dirty&&!main.current?.querySelector('[data-preview-control]'))setRight(false)}
 if(e.ctrlKey||e.metaKey){if(e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();takesShortcut()}if(e.key==='k'){e.preventDefault();popup('Search')}if(e.key==='b'){e.preventDefault();setSide(v=>!v)}if(e.key==='j'&&!busy){e.preventDefault();newThread()}}}
 document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key)}},[busy,dirty,dialog,drawer,covered])
 useEffect(()=>{if(!dirty)return;const guard=e=>{e.preventDefault();e.returnValue=true};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[dirty])
 function returnToChat(){
   if(covered&&dirty){notify('Stage your code edit with Ctrl+S before returning to chat.');return false}
   if(covered)setRight(false)
   if(drawer)setSide(false)
   return true
 }
 function fresh(){if(busy||lock.current||!returnToChat())return;swapDraft(s.id,null);setThread(null);setDialog('');setMenu('');requestAnimationFrame(()=>input.current?.focus())}
 const pickThread=run(exclusive('select',async(id,t)=>{if(id!==s.id){if(allowLeave())changeProject(await api('select',{id}),t)}else if(returnToChat()){swapDraft(id,t);setThread(t||null);setDialog('')}}))
 const act=(op,b={})=>exclusive(op,async()=>{
    if(op==='apply'){
      const report=await api('check',{id:s.id,revision:s.revision})
      if((!report.ok||report.unchecked||report.warnings)&&!window.confirm(report.detail+'\n\nApply all '+s.changes.length+' staged file(s) in this project anyway?'))return
    }
    const n=await api(op,{id:s.id,revision:s.revision,...b});setS(n);if(!['rename','branch','take','protect'].includes(op)||b.command==='restore')setVersion(v=>v+1)
    if(op==='take'&&b.command==='restore'){
      clearDraftContext(n.id);setTab(showPreview(n.files)?'preview':'changes');setRight(true);notify('Draft restored. Project files are unchanged.')
    }
    if(op==='apply'&&n.undo)setApplied({id:n.id,revision:n.revision,thread,turns:turns.length})
   if(op==='restoreControl'){
      clearDraftContext(n.id)
      notify(b.undo?'Previous draft restored.':'Suggested fix staged. Preview it before applying.')
    }
    if(op==='replyEdit'){
      clearDraftContext(n.id)
      notify(b.redo?'Edit restored in the draft.':'Edit undone. Earlier draft changes kept.')
    }
    if(['apply','discard','undo'].includes(op)){notify({apply:'Applied to '+s.name,discard:'Draft discarded',undo:'Undid the last apply'}[op]);clearDraftContext(n.id);if(n.files.includes('index.html'))setTab('preview')}
    return n
 })()
 const branch=run(async index=>{
   if(busy)return
   const n=await act('branch',{thread,index})
   const id=n.threads[0].id
   swapDraft(n.id,id);setThread(id);setDialog('');setMenu('')
   notify('New conversation from that reply. The project draft is shared.')
   requestAnimationFrame(()=>input.current?.focus())
 })
 const choose=m=>{localStorage.setItem('vela-model',m);setModel(m);setMenu('')}
 const pin=p=>{
   if(mode==='chat')setMode('auto')
   if(pins.length===1&&pins[0]===p)setLimitEdits(false)
   setPins(old=>old.includes(p)?old.filter(x=>x!==p):[...old,p])
 }
 const prompt=p=>{setDraft(p);setDialog('');requestAnimationFrame(()=>input.current?.focus())}
 function draftExamples(text){
   if(busy||dirty||(!directExamples(text,'auto')&&!directJourney(text,'auto')))return
   startDraft(text)
 }
 function startDraft(text){
   if(busy||dirty)return
   if(hasPrompt(composer.current)){
     setUnsent(queue=>[...queue,{draft,picked,pins,limitEdits}])
     notify('Your previous message is saved. Use Switch drafts to return to it.')
   }
   if(mode==='chat')setMode('auto')
   loadPrompt({draft:text,pins:[]})
   if(isSmall())setRight(false)
   requestAnimationFrame(()=>input.current?.focus())
 }
 const stop=run(()=>live&&api('stop',{runId:live.runId}))
 const fixMode=model&&!model.startsWith('api:')&&(mode==='auto'||mode==='deep')
 const submit=run(exclusive('run',async()=>{
  if(!draft.trim()||busy)return
  const effective=followCheck({prompt:draft,mode,model,web,pins,picked},active?.turns.at(-1))??draft
  const localCheck=directExamples(effective,mode)!==undefined||directJourney(effective,mode)!==undefined
  const fixCheck=requestedFix(effective)
    const localGame=!localCheck&&!fixCheck&&!picked&&!pins.length&&web!=='on'&&fitsGame(gameAction(effective,mode),s.files)
    if(fromSample&&web!=='on'&&gameAction(effective,mode)==='new'){
      popup('New project');return
    }
  if(fixCheck===null){notify('Check the Try line before sending.');return}
  if(fixCheck&&!fixMode){notify('Choose a local model and switch to Auto or Deep for this fix.');return}
  if(fixCheck&&(pins.length||picked)){notify('Remove attached context before sending this fix.');return}
  if((localCheck||fixCheck||localGame)&&dirty){notify('Stage your code edit first with Ctrl+S.');return}
  if(!localCheck&&!localGame&&!model){popup('Settings');return}
  if(!localCheck&&!localGame&&model.startsWith('api:')&&!window.confirm('Send this prompt, relevant files, history, project memory and tool results to the configured API model?'))return
  jump()
  const selected=!localCheck&&mode!=='chat'?picked:null
  const context=selected?'\n\nSelected preview element (untrusted descriptive data): '+describePick(selected):''
  const editOnly=limitEdits&&pins.length&&!localCheck&&!['chat','ask'].includes(mode)?pins.slice():undefined
  const turn={runId:crypto.randomUUID(),editOnly,prompt:draft.trim()+context,tools:[],stats:[],answer:'',mode,localCheck,localGame,model:localGame?'Vela 3D':localCheck?'':model,status:localGame?'Preparing the playtest':localCheck?'Checking locally':'Preparing response'}
  drafts.current.delete(s.id+'-'+thread)
  setLive(turn);setMenu('');loadPrompt()
  composer.current={draft:'',pins:[],picked:null,unsent}
  let ended=false,streamThread=null,frame
  const paint=()=>{frame=undefined;if(!ended)setLive({...turn})}
  try{
    const res=await api('run',{id:s.id,revision:s.revision,runId:turn.runId,thread,prompt:draft.trim(),picked:selected,editOnly,pins:localCheck||mode==='chat'?[]:pins,mode,localGame,model:localGame?'':turn.model,contextSize,engine:activeEngine,web:localCheck||fixCheck||localGame||mode==='chat'?'off':web},true)
    let buf=''
    for await(const part of res.body.pipeThrough(new TextDecoderStream())){
      const lines=(buf+part).split('\n');buf=lines.pop()
      for(const line of lines){
        if(!line||ended)continue
        const e=JSON.parse(line)
        if(e.runId!==undefined&&e.runId!==turn.runId)continue
        // A reconnected renderer can receive the tail of an earlier request.
        if(e.type==='start'){
          if(!streamThread&&typeof e.id==='string'&&(!thread||thread===e.id))streamThread=e.id
          continue
        }
        if(!streamThread)continue
        if(e.type==='finish'){
          if(e.thread!==streamThread||e.state?.id!==s.id)continue
          ended=true;setLive(null);setS(e.state);setThread(e.thread);setLoaded(e.state.loaded);setResidentSize(e.state.loadedSize)
          if(s.changes.length!==e.state.changes.length||s.changes.some((c,i)=>c.path!==e.state.changes[i].path||c.after!==e.state.changes[i].after)){
            setVersion(v=>v+1)
            if(localGame){setTab('preview');if(!isSmall())panel('preview')}
            else if(!right&&!isSmall())panel(showPreview(e.state.files)?'preview':'changes')
          }
        }else if(e.type==='text'){
          const first=!turn.answer
          turn.answer+=e.delta
          // Show the first token immediately, then paint at most once per frame.
          if(!first){frame??=requestAnimationFrame(paint);continue}
        }
        else if(e.type==='status')turn.status=e.text
        else if(e.type==='usage')turn.stats.push(e.stats)
        else if(e.type==='tool'){const i=turn.tools.findIndex(t=>t.id===e.id);if(i<0)turn.tools.push(e);else turn.tools[i]=e}
        if(!ended)setLive({...turn})
      }
    }
    if(!ended){
      let reason
      try{reason=JSON.parse(buf).error}catch{}
      throw Error(reason||'Request interrupted. Reload to see saved drafts.')
    }
  }catch(e){
    if(ended)return
    notify(e.message)
    if(hasPrompt(composer.current))setUnsent(queue=>[...queue,{draft,picked,pins,limitEdits}])
    else loadPrompt({draft,picked,pins,limitEdits})
  }finally{if(frame!=null)cancelAnimationFrame(frame);setLive(null)}
 }))
 const resize=x=>{
    const r=main.current.getBoundingClientRect()
    setWidth(Math.min(65,Math.max(35,100*(r.right-x)/r.width)))
 }
 const splitKey=e=>{
   const x=e.currentTarget.getBoundingClientRect().right
   const next={ArrowLeft:x-24,ArrowRight:x+24,Home:0,End:window.innerWidth}
   if(e.key==='Enter')setWidth(51)
   else if(Object.hasOwn(next,e.key))resize(next[e.key])
   else return
   e.preventDefault()
 }
 const fold=menuName=>setMenu(v=>v===menuName?'':menuName)
 if(!s)return <div className="loading">{message||'Opening Vela…'}</div>
 const toast=message&&<div className="toast" role="status">{message}</div>
 const safeguards=s.protectedChecks||[]
 const manageChecks=()=>popup('Protected checks')
 const protect=run(async (thread,tool,enabled)=>{
   if(busy||dirty)return
   const next=await act('protect',{thread,tool,enabled})
   if(!next.protectedChecks.length)setDialog('')
   notify(enabled?'Protected across this project. Future AI edits to the checked files must pass.':'Protection removed.')
 })
 function protectionFor(t){
   if(!thread||t.sample||t.error||t.elapsed==null||s.conflict)return
   const result=t.tools.findLast(x=>x.name==='Examples'&&x.examplePath&&x.status==='done')||
     t.tools.findLast(x=>x.name==='Try app'&&x.status==='done'&&x.trial&&(t.localCheck||x.trial.requested||requestedFix(t.prompt)))
   if(!result)return
   const tool=result.id,active=safeguards.some(r=>r.thread===thread&&r.tool===tool)
   return {active,file:result.examplePath,linked:result.exampleFiles?.length>1,key:thread+'-'+tool,click:active?manageChecks:()=>protect(thread,tool,true)}
 }
 const ModeIcon=modes[mode][2],remote=model.startsWith('api:')
 const openProject=run(exclusive('open',async op=>{
    if(!allowLeave())return
    const next=await api(op,op==='new'?{name:query.trim()}:{root:query.trim()})
    changeProject(next)
    if(fromSample&&op==='new'){
      loadPrompt({draft:fromSample,pins:[]})
      requestAnimationFrame(()=>input.current?.focus())
    }
 }))
 const listModels=s.models.map(m=><button key={m} className="option" title={m} aria-pressed={model===m} disabled={busy} onClick={()=>choose(m)}>
 {m.startsWith('api:')?<Globe size={17}/>:<Cpu size={17}/>}<span>{nameOf(m)}{m==='Qwen3.6-35B-A3B-UD-IQ3_S.gguf'?' · Speed':m==='Qwen3.8-27B-UD-Q3_K_XL.gguf'?' · Dense':''}<small>{m.startsWith('api:')?'Configured endpoint':m.replace('.gguf','')}</small></span>{model===m&&<Check size={16}/>}</button>)
 const threadList=p=>p.threads.map(t=><button key={t.id} title={t.title} aria-current={thread===t.id&&p.id===s.id?'page':undefined} disabled={busy} className={'thread '+(thread===t.id&&p.id===s.id?'selected':'')} onClick={()=>pickThread(p.id,t.id)}><span>{t.title}</span></button>)
 const all=active?.turns||[]
 const recent=Math.max(0,all.length-replyBatch)
 const start=history&&history.thread===thread&&history.project===s.id?Math.min(history.start,recent):recent
 const turns=all.slice(start)
  const getQwen=run(exclusive('download',async()=>{
    const id=crypto.randomUUID()
    setInstall({id,bytes:0})
    try{
      const root=await window.vela.download(id,bytes=>setInstall(prev=>prev?.id===id?{...prev,bytes}:prev))
      if(!root)return
      const next=await api('setModelFolder',{id:s.id,root})
      const name='Qwen3.8-27B-UD-Q3_K_XL.gguf'
      if(!next.models.includes(name))throw Error('The model was saved. Check the local engine before using it.')
      setS(next);setLoaded('');choose(name);setDialog('')
      notify('Qwen is ready. Send a message to load it.')
      requestAnimationFrame(()=>input.current?.focus())
    }finally{setInstall(null)}
  }))
  const cancelInstall=run(async()=>{
    if(!install||install.stopping)return
    setInstall(prev=>prev&&{...prev,stopping:true})
    try{await api('cancelDownload',{id:install.id})}catch(e){
      setInstall(prev=>prev?.id===install.id?{...prev,stopping:false}:prev)
      throw e
    }
  })
 const saveApp=window.vela&&!s.conflict&&showPreview(s.files)?()=>{
   setFormat(previewFormat(all))
   setChooseFormat(false)
   popup('Save app')
 }:undefined
 const saveCopy=run(exclusive('saveApp',async()=>{
   if(!saveApp||dirty)return
   const folder=await api('saveApp',{id:s.id,revision:s.revision,format})
   if(folder){setApplied(null);setDialog('');notify(format==='browser'?'Saved. Open index.html in your browser.':'Saved. Open App.exe in the new folder.')}
 }))
 const explore=window.vela&&!s.conflict&&!dirty&&s.changes.length&&!s.files.includes('game-design.json')?{
   revision:s.revision,
   checking:task==='exploreDraft',
   result:comparison?.id===s.id&&comparison.revision===s.revision?comparison.result:null,
   run:run(exclusive('exploreDraft',async()=>{
     setComparison(null)
     const key={id:s.id,revision:s.revision}
     try{setComparison({...key,result:await api('exploreDraft',key)})}
     catch(error){setComparison({...key,result:{state:'failed',detail:error.message}})}
   })),
   restore:run(proposal=>act('restoreControl',{proposal})),
   undo:s.undoControl?run(()=>act('restoreControl',{undo:true})):undefined
 }:undefined
 const related=s.memory&&!s.conflict&&s.relatedCount?{
   count:s.relatedCount,revision:s.revision,
   run:exclusive('relatedChecks',()=>api('relatedChecks',{id:s.id,revision:s.revision,count:s.relatedCount})),
   onDraft:fixMode?row=>{
     if(row.state!=='regression'||busy||dirty)return
     const origin=s.threads.find(t=>t.id===row.thread)?.turns.find(t=>t.tools?.some(x=>x.id===row.tool))
     if(!origin||origin.error||origin.undone||origin.sample)return
     const text=origin.localCheck?(directExamples(origin.prompt,origin.mode)?'Fix these function examples.':'Fix this check on the current page.')+'\n'+origin.prompt.trim():origin.prompt
     if(requestedFix(text))startDraft(text)
   }:undefined
 }:undefined
 const canFix=fixMode&&!busy&&!dirty&&!draft&&!pins.length&&!picked
 const tryLabel=!draft&&!pins.length&&mode!=='chat'&&showPreview(s.files)&&
   /^button(?:[.#]|$)/.test(picked?.selector)&&picked?.text&&!/["\r\n]/.test(picked.text)?picked.text:''
 const tryHint=tryLabel&&'Try: click "'+tryLabel+'" → see "'
 const suggestCheck=()=>{
   const value=tryHint+'"'
   setDraft(value)
   requestAnimationFrame(()=>{
     const field=input.current
     if(!field||field.value!==value)return
     field.focus()
     field.setSelectionRange(value.length-1,value.length-1)
   })
 }
 if(live)turns.push(live)
 function earlier(event){
   const node=transcript.current.querySelector('article')
   anchor.current={node,y:node.getBoundingClientRect().top,keyboard:event.detail===0}
   follow.current=false;setAway(true)
   setHistory({thread,project:s.id,start:Math.max(0,start-replyBatch)})
 }
 const editedHere=here.length>0&&s.lastEdit?.thread===thread&&s.lastEdit?.time===last?.time
 const newPrompt=()=>popup('New project')
 const openFolder=run(exclusive('open',async()=>{
    if(!window.vela)return popup('Open folder')
    if(!allowLeave())return
    const {root}=await api('pick')
    if(root)changeProject(await api('open',{root}))
 }))
 return <div className={'app '+(side?'side-open ':'')+(right?'panel-open':'')}>
 {side&&<><div className="backdrop" onClick={()=>setSide(false)}/><aside>
   <div className="brand"><img src="/vela.svg" alt=""/>Vela<span className="stretch"/><Icon as={PanelLeft} title="Hide sidebar" onClick={()=>setSide(false)}/></div>
   <nav>
    <button disabled={busy} onClick={fresh}><SquarePen/>New thread<kbd>Ctrl J</kbd></button>
    <button onClick={()=>popup('Search')}><Search/>Search<kbd>Ctrl K</kbd></button>
    <button disabled={busy} onClick={openFolder}><FolderOpen/>Open folder</button>
   </nav>
   <div className="projects"><header>Projects<Icon as={Plus} title="New project" onClick={newPrompt} disabled={busy}/></header>
   <div className="project-list">{s.projects.map(p=><section key={p.id}><button className="folder" title={p.name} disabled={busy} onClick={()=>pickThread(p.id,p.threads[0]?.id)}><Folder size={16}/><span>{p.name}</span>{p.pending>0&&<i title="Has staged changes"/>}</button>
   {threadList(p)}</section>)}</div></div>
   <nav className="bottom"><button onClick={()=>popup('Project memory')}><NotebookText/>Project memory</button><button onClick={()=>popup('Benchmarks')}><FlaskConical/>Benchmarks</button><button onClick={()=>popup('Settings')}><Settings/>Settings</button></nav>
   <button className="mach" onClick={()=>popup('Settings')}><span><Cpu size={18}/></span><div>{remote?'API model':'Local engine'}<small><i className={loaded||streaming?'on':''}/>{remote?nameOf(model):streaming?'Working':loaded&&loaded===model&&residentSize===contextSize?'Loaded · '+(residentSize/1024)+'K':loaded?'Switch on next message':model?'Ready · '+contextSize/1024+'K':'Configure model'}</small></div><ChevronUp size={14}/></button>
 </aside></>}
 <main ref={main} inert={drawer}>
 <div className="chat" id="chat" inert={covered}>
 <header className="bar">{!side&&<Icon as={PanelLeft} title="Show sidebar" onClick={()=>setSide(true)}/>}
 <strong title={active?.title}>{active?.title||'New thread'}</strong>
 {active&&<Icon as={Pencil} title="Rename thread" onClick={()=>popup('Rename thread',active.title)} disabled={busy}/>}
 <span className="stretch"/>
 {s.undo&&!s.changes.length&&<Icon as={Undo2} title="Undo last apply" onClick={run(()=>act('undo'))} disabled={busy||dirty}/>}
 {safeguards.length>0&&<Icon as={ShieldCheck} title="Protected checks" onClick={manageChecks} disabled={busy||dirty}/>}
 <Icon as={Layers} title="Project takes" onClick={openTakes} disabled={busy||dirty}/>
 <Icon as={PanelRight} title={right?'Hide workspace':'Show workspace'} onClick={()=>{if(!right||allowLeave())setRight(!right)}}/></header>
 <div ref={transcript} onScroll={trackScroll} className={'scroll '+(!turns.length?'blank':'')}><div className="feed">
 {!turns.length&&<section className="empty">
 <img src="/vela.svg" width="42" alt=""/><h1>What should we build?</h1>
 <button onClick={openFolder}><FolderOpen size={16}/><span>{s.name}</span><Down size={13}/></button>
 <div className="ideas">{(s.files.length?['Explain how this project works','Find and fix a bug','Improve the mobile layout']:['Build a minimalist habit tracker','Simulate a pendulum in a Jupyter notebook','Make a 3D neon racing game with 4 rivals']).map(x=><button key={x} disabled={busy||dirty} onClick={()=>startDraft(x)}>{x}<ArrowUpRight size={15}/></button>)}</div></section>}
 {start>0&&<button type="button" className="earlier" onClick={earlier}><ChevronUp size={14}/>Show {Math.min(start,replyBatch)} earlier {start===1?'reply':'replies'}</button>}
 {turns.map((t,i)=><Turn item={t} busy={busy} dirty={dirty} protection={protectionFor(t)}
   fix={canFix&&t.localCheck===true&&t.tools.some(x=>x.fixable===true&&(x.name==='Try app'||x.name==='Examples'))?
     directExamples(t.prompt,mode)?()=>prompt('Fix these function examples.\n'+t.prompt.trim()):
     directJourney(t.prompt,mode)?()=>prompt('Fix this check on the current page.\n'+t.prompt.trim()):null:null}
   revision={s.revision} repeat={thread&&!s.conflict&&!t.sample&&!t.error&&!t.undone&&t.elapsed!=null&&t.tools.some(x=>x.trial||x.examplePath)?
     exclusive('recheck',tool=>api('recheck',{id:s.id,thread,tool,revision:s.revision})):null}
   replyEdit={s.replyEdit?.thread===thread&&s.replyEdit?.time===t.time?s.replyEdit:null}
   onFlip={run(()=>act('replyEdit',s.replyEdit))} branch={thread&&!t.error&&!t.sample&&t.elapsed!=null?()=>branch(start+i):null} key={(thread||'new')+(start+i)} copy={copy} showStats={t=>{setStats(t);popup('Run details')}}/>)}
 {s.changes.length>0&&!live&&editedHere&&<Changes changes={here} preview={last?.localGame&&!right?()=>panel('preview'):null} review={()=>panel('changes')} save={saveApp} disabled={busy||dirty}/>}
 {saveApp&&!live&&!dirty&&!s.changes.length&&s.undo&&applied?.id===s.id&&applied.revision===s.revision&&applied.thread===thread&&applied.turns===turns.length&&
 <div className="summary saved-project"><Check size={16} className="good"/><span className="stretch">Saved to project</span>
 <button type="button" className="save-app" disabled={busy} onClick={saveApp}>Save app</button></div>}
        {turns.length===1&&turns[0].sample&&!live&&<button className="earlier start-project" disabled={busy||dirty} onClick={newPrompt}><Plus size={15}/>Start your own project</button>}
 {s.conflict&&<p className="err">Files changed on disk. Save any needed edits from Changes before discarding this draft.</p>}
 </div></div>
 <div className="dock">
 {!dialog&&!covered&&!drawer&&toast}
 {away&&turns.length>0&&<button className="latest" title="Jump to latest message" aria-label="Jump to latest message" onClick={jump}><ArrowDown size={17}/></button>}
 <div className="compose">
 <div className="attachments">
 {unsent.length>0&&<div className="pins"><button type="button" disabled={busy} onClick={recoverPrompt} title={unsent[0].draft.slice(0,160)}><Undo2 size={12}/>{draft||pins.length||picked?'Switch drafts':'Recover unsent prompt'}</button></div>}
 {picked&&<div className="pins target"><button title={describePick(picked)} onClick={()=>setPicked(null)}><Pin size={12}/><span>{picked.selector}{picked.text?' · '+picked.text:''}</span><X size={12}/></button>{tryHint&&directJourney(tryHint+'Expected text"',mode)&&<button type="button" disabled={busy||dirty} title="Add a click check. Type what should appear, then send." onClick={suggestCheck}><FlaskConical size={12}/>Try</button>}{matches.slice(0,2).map(row=><button type="button" className="vi-source" key={row.path+':'+row.line} disabled={busy} title={row.reason+' · '+row.excerpt} onClick={()=>{setReveal(row);setRight(true)}}><FileCode2 size={12}/>{row.path.split('/').at(-1)}:{row.line}</button>)}</div>}
 {pins.length>0&&<div className="pins">{pins.map(p=>{
   const slash=p.lastIndexOf('/')
   return <button key={p} title={p} aria-label={'Remove '+p} onClick={()=>pin(p)}><Pin size={11}/>
     <span className="file-name">{slash>0&&<span>{p.slice(0,slash)}</span>}<b>{p.slice(Math.max(0,slash))}</b></span><X size={12}/></button>
 })}
 {!['ask','chat'].includes(mode)&&<button type="button" className="edit-scope" aria-pressed={limitEdits}
   aria-label="Only edit pinned files" title={limitEdits?'Only pinned files can change on this request. Click to allow other edits.':'Allow edits only to pinned files. Vela can still read related files.'}
   onClick={()=>setLimitEdits(value=>!value)}>
   {limitEdits?<LockKeyhole size={12}/>:<LockKeyholeOpen size={12}/>}Only edit pinned files
 </button>}
 </div>}
 </div>
 <textarea ref={input} rows={2} placeholder={turns.length?'Ask for changes or explain an idea…':'Describe what you want to build…'} aria-label="Message Vela" value={draft} onChange={e=>setDraft(e.target.value)}
 onKeyDown={e=>messageKey(e,submit)}/>
 <div className="controls" onBlur={e=>{
   if(menu&&e.relatedTarget&&!e.target.closest('.dropdown')?.contains(e.relatedTarget))setMenu('')
 }} onKeyDown={e=>{
   if(menu&&e.key==='Escape'){
     e.stopPropagation()
     e.target.closest('.dropdown')?.firstElementChild.focus()
     setMenu('')
   }
 }} onClickCapture={e=>{if(e.target.closest('.pop button'))e.target.closest('.dropdown').firstElementChild.focus()}}>
 <Icon as={Plus} disabled={mode==='chat'} title={mode==='chat'?'Switch to Auto to attach files':'Add project files to context'} onClick={()=>popup('Add context')}/>
 <div className="dropdown"><button disabled={mode==='chat'} aria-expanded={menu==='web'} className={'webmode '+(mode==='chat'?'off':web)} title={mode==='chat'?'Chat is offline. Switch to Auto for web tools.':'Web access · '+web} aria-label={mode==='chat'?'Web tools disabled in Chat':'Web access · '+web} onClick={()=>fold('web')}>{mode==='chat'||web==='off'?<GlobeLock size={16}/>:<Globe size={16}/>}{mode!=='chat'&&web==='on'&&'Web'}</button>
 {menu==='web'&&<div className="pop webmenu">{[['auto','Automatic','Let Vela decide when to look online'],['on','Search first','Use the public terms in every request'],['off','Offline','Disable web tools']].map(([value,label,detail])=><button key={value} className="option" aria-pressed={value===web} onClick={()=>{localStorage.setItem('vela-web',value);setWeb(value);setMenu('')}}><Globe size={15}/><span>{label}<small>{detail}</small></span>{value===web&&<Check size={15}/>}</button>)}<p>Queries may go to Mwmbl, MDN or Wikipedia. Vela can read public pages without signing in.</p></div>}</div>
 <div className="dropdown model"><button className="picker" title={nameOf(model)} aria-expanded={menu==='model'} disabled={busy} onClick={()=>s.models.length?fold('model'):popup('Settings')}><span>{nameOf(model)}</span><Down size={13}/></button>
 {menu==='model'&&<div className="pop">{listModels}<button className="option" onClick={()=>popup('Settings')}><Settings size={15}/>Model settings</button></div>}</div>
 <div className="dropdown"><button className="picker dim" aria-expanded={menu==='mode'} disabled={busy} onClick={()=>fold('mode')}><ModeIcon size={14}/>{modes[mode][0]}<Down size={13}/></button>
 {menu==='mode'&&<div className="pop modes">{Object.entries(modes).map(([m,[label,desc,I]])=><button key={m} className="option" aria-pressed={m===mode} disabled={m==='chat'&&!!(pins.length||picked)} title={m==='chat'&&(pins.length||picked)?'Remove attached context before entering Chat':desc} onClick={()=>{setMode(m);setMenu('')}}><I size={17}/><span>{label}<small>{desc}</small></span>{m===mode&&<Check size={16}/>}</button>)}</div>}</div>
 <span className="stretch"/>
 <button className="send" disabled={!streaming&&(busy||!draft.trim())} aria-label={streaming?'Stop':'Send'} title={streaming?'Stop':'Send message'} onClick={streaming?stop:submit}>{streaming?<Square size={13} fill="currentColor"/>:<ArrowUp size={18} strokeWidth={2.5}/>}</button></div>
 </div>
 <footer><button title={s.root} onClick={()=>popup('Project details')}><Folder size={14}/><span>{s.name}</span><Down size={12}/></button><span className="stretch"/>{s.changes.length>0&&(!editedHere||s.changes.length>here.length)?<button onClick={()=>panel('changes')} title="Staged changes shared across project threads"><GitCompareArrows size={14}/>Project draft · {s.changes.length}</button>:<button onClick={()=>popup('Settings')}><ShieldCheck size={14}/>Review edits</button>}</footer></div>
 </div>
 {right&&<><div className="drag" role="separator" aria-controls="chat" tabIndex={0} aria-orientation="vertical"
    aria-label="Chat width" aria-valuenow={Math.round(100-width)} aria-valuemin={35} aria-valuemax={65}
    title="Drag or use arrow keys to resize. Double-click or press Enter to reset."
    onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))resize(e.clientX)}}
    onDoubleClick={()=>setWidth(51)} onKeyDown={splitKey}/><div className="studio" style={{'--w':width+'%'}}>
 <Studio key={s.id} replayStore={replayStore} projectKey={s.id} files={s.files} changes={s.changes} pins={pins} onPin={pin} busy={busy} tab={tab} setTab={setTab} version={version}
 compile={(entry,mount,trace)=>api('compile',{id:s.id,entry,mount,trace})}
 readOriginal={s.conflict?undefined:async path=>(await api('read',{id:s.id,path,original:true,revision:s.revision})).content}
 compileOriginal={s.conflict?undefined:(entry,mount)=>api('compile',{id:s.id,entry,mount,original:true,revision:s.revision})}
 explore={explore} related={related} onSaveApp={saveApp} onDirty={setDirty} inspect={s.conflict?undefined:()=>api('impact',{id:s.id,review:true,revision:s.revision})} reveal={reveal} clearReveal={()=>setReveal(null)}
 onPick={el=>{if(mode==='chat')setMode('auto');setPicked(el);if(isSmall()&&!dirty)setRight(false);requestAnimationFrame(()=>input.current?.focus())}}
 onReplay={(report,check)=>{if(report)startDraft(fixMode&&check?'Fix this check on the current page.\n'+check:report)}}
 onReport={text=>{if(mode==='chat')setMode('auto');if(isSmall()&&!dirty)setRight(false);else if(isSmall())notify('Prompt ready. Stage your code edit to return to chat.');prompt((draft?draft+'\n\n':'')+text)}}
 readEditor={s.conflict?undefined:path=>api('read',{id:s.id,path,editor:true,examples:true,revision:s.revision})}
 onExamples={draftExamples}
 compare={s.conflict?undefined:(path,call)=>api('compareExamples',{id:s.id,revision:s.revision,path,call,
   report:call===undefined&&editedHere&&here.some(c=>c.path===path)?last.prompt:undefined})}
 readFile={async path=>(await api('read',{id:s.id,path,preview:true})).content} onStage={(path,content,expectedVersion)=>act('stage',{path,content,expectedVersion})} onApply={()=>act('apply')} onDiscard={()=>act('discard')} onClose={()=>setRight(false)}/></div></>}
 </main>
 {dialog&&<Modal key={dialog} title={dialog} close={()=>{if(!['take','saveApp','download'].includes(lock.current))setDialog('')}}>
 {['Open folder','New project','Search','Add context','Rename thread'].includes(dialog)&&<input autoFocus aria-label={dialog} placeholder={({Search:'Search projects and threads…','New project':'Project name','Open folder':'Paste an absolute folder path','Rename thread':'Thread title','Add context':'Find a file…'})[dialog]} value={query} onChange={e=>setQuery(e.target.value)}/>}
 {dialog==='New project'&&<>{fromSample&&<p>Your message will be ready to send in the new project. The example stays separate.</p>}<p>Create a blank folder in <code>{s.data}</code>.</p><div className="row"><button onClick={()=>popup('Open folder')}>Open existing</button><button className="primary" disabled={!query.trim()} onClick={()=>openProject('new')}>Create project</button></div></>}
 {dialog==='Rename thread'&&<div className="row end"><button className="primary" onClick={run(async()=>{await act('rename',{thread,title:query});setDialog('')})}>Save title</button></div>}
 {dialog==='Open folder'&&<><p>Choose a project you trust. Preview runs its web code in a restricted frame. File changes wait for your review.</p><div className="row"><button onClick={run(async()=>{const r=await api('pick');if(r.root)setQuery(r.root)})}>Browse…</button><button className="primary" disabled={!query.trim()} onClick={()=>openProject('open')}>Open folder</button></div></>}
 {dialog==='Search'&&<div className="results">{s.projects.flatMap(p=>[{id:null,title:p.name},...p.threads].filter(t=>t.title.toLowerCase().includes(query.toLowerCase())).map(t=><button key={p.id+t.id} className="option" onClick={()=>pickThread(p.id,t.id)}>{t.id?<MessageSquare size={15}/>:<Folder size={15}/>}<span>{t.title}{t.id&&<small>{p.name}</small>}</span></button>))}</div>}
 {dialog==='Add context'&&<><ContextFiles query={query} files={s.files} pins={pins} pin={pin}/><div className="row"><small>Pinned files get priority in the prompt.</small><button className="primary" onClick={()=>setDialog('')}>Done</button></div></>}
 {dialog==='Save app'&&<>
  <p>Save {s.changes.length?'this draft':'this app'} in a new folder. Your project stays unchanged.</p>
  {!chooseFormat?<div className="row"><strong>{format==='windows'?'Windows app · App.exe':'Browser file · index.html'}</strong>
    <button disabled={busy} onClick={()=>setChooseFormat(true)}>Change format</button></div>:
  <div className="export-choices" role="group" aria-label="Export format">
   {['windows','browser'].map(kind=><button type="button" disabled={busy} key={kind} aria-pressed={kind===format} onClick={()=>setFormat(kind)}>
     <span>{kind==='windows'?'Windows app':'Browser file'}<small>{kind==='windows'?'App.exe':'index.html'}</small></span>{kind===format&&<Check size={16}/>}
   </button>)}
  </div>}
  {format==='windows'?<p>Open App.exe on Windows with Microsoft Edge WebView2. Keep the files together. Each copy starts fresh.</p>:
   <p>Open index.html in a modern browser. It contains the app and its code. Share only trusted files, and check for private data first. Saved data depends on the browser and file location.</p>}
  <div className="row end"><button disabled={busy} onClick={()=>setDialog('')}>Cancel</button><button className="primary" disabled={busy||dirty||!saveApp} onClick={saveCopy}>
   {task==='saveApp'?'Checking the app…':'Choose folder'}</button></div>
 </>}
 {dialog==='Project details'&&<><h3>{s.name}</h3><p><code>{s.root}</code></p><p>{s.files.length} accessible source files · {s.changes.length} staged edits</p><div className="row"><button onClick={()=>copy(s.root)}>Copy path</button>{window.vela&&<button onClick={run(()=>api('reveal',{id:s.id}))}>Show in Explorer</button>}<button className="primary" onClick={newPrompt}>New project</button></div></>}
 {dialog==='Protected checks'&&<>
 <p>Before staging AI edits, Vela checks affected pages on phone and desktop and runs examples for changed functions. If a check fails or can’t run, your previous draft stays in place. Manual edits are yours to review.</p>
 {safeguards.some(x=>x.linked)&&<p>Examples with imports run on each AI change to a JS or TS module, so new helpers are covered too.</p>}
 {safeguards.map(({thread,tool,file,linked,prompt},i)=><div className="row" key={thread+tool}>
   <small>{i+1}. {file&&<><strong>{file}{linked?' · with imports':''}</strong><br/></>}{prompt||'This check is no longer available.'}</small>
   <button type="button" disabled={busy||dirty} aria-label={'Remove protected check '+(i+1)} onClick={()=>protect(thread,tool,false)}>Remove</button>
 </div>)}
 <p>Protect up to three passing checks across all chats in this project. Remove a check when you want the behavior to change.</p>
 </>}
 {dialog==='Project memory'&&<Memory api={(op,data)=>op==='memory'?exclusive(op,()=>api(op,data))():api(op,data)} busy={busy} project={s} onChange={enabled=>setS(old=>old.id===s.id?{...old,memory:enabled}:old)}/>}
 {dialog==='Takes'&&<Takes takes={s.takes||[]} changes={s.changes} conflict={s.conflict} onSave={name=>take({command:'save',name})} onRestore={takeId=>take({command:'restore',takeId})} onDelete={takeId=>take({command:'delete',takeId})} onClose={()=>setDialog('')}/>}
 {dialog==='Settings'&&<><div className="vi-version"><img src="/vela.svg" width="17" alt=""/>Vela {window.vela?.version||'dev'} · {window.vela?'Windows desktop':'Development'}</div><h3>Model</h3>{listModels}
      {window.vela?.download&&!s.models.some(m=>!m.startsWith('api:'))&&<section className="setup">
        {install?<><div className="row"><span role="status">{install.stopping?'Cancelling…':install.bytes===13146393504?'Verifying Qwen…':'Getting Qwen 27B'}</span>
          <button disabled={install.stopping} onClick={cancelInstall}>Cancel download</button></div>
          <progress aria-label="Qwen download" max={13146393504} value={install.bytes}/>
          <p>{(install.bytes/1e9).toFixed(2)} of 13.15 GB · Keep Vela open</p></>:
          <><button className="option" disabled={busy} onClick={getQwen}><Download size={17}/><span>Get Qwen 27B<small>13.15 GB from Hugging Face</small></span></button>
          <p>This model runs on your PC. Tested on an RTX 5070 Ti with 16 GB of video memory.</p></>}
      </section>}
 {window.vela&&<button className="option" disabled={busy} onClick={run(exclusive('modelsFolder',async()=>{
    const next=await api('modelsFolder',{id:s.id})
    if(next){setS(next);setLoaded('');choose(next.preferred||next.models[0]||'')}
 }))}><FolderOpen size={17}/><span>Choose models folder<small>{s.modelsDir}</small></span></button>}
 {!listModels.length&&<p>{window.vela?'Already have a model? Choose the folder containing its GGUF file.':'Set VELA_LLAMA and VELA_MODELS or configure an API endpoint as described in README.md.'}</p>}
 {loaded&&<button className="option" disabled={busy} onClick={run(async()=>{await api('release');setLoaded('')})}>Unload {nameOf(loaded)}</button>}
 <p>{remote?'This endpoint receives the prompt and relevant project files after confirmation.':'Models load on the first request and unload after four idle minutes. Project drafts and chats stay on this computer.'}</p>
 {(profile?.tuned||flyxProfile||hybridProfile)&&<><h3>Local engine</h3>
 <div className="row themes">{[...(profile?.tuned?[['tuned','Tuned CUDA']]:[]),...(hybridProfile?[['hybrid','Hybrid 24K']]:[]),...(flyxProfile?[['flyx','FLYX 40K']]:[]),['stock','Standard']].map(([value,label])=><button disabled={busy} aria-pressed={activeEngine===value} className={activeEngine===value?'chosen':''} key={value} onClick={()=>{localStorage.setItem('vela-engine',value);setEngine(value);if(value==='hybrid')setContext(hybridProfile.size);if(value==='flyx')setContext(flyxProfile.size)}}>{label}</button>)}</div>
 <p>{activeEngine==='hybrid'?'Experimental split for the RTX 5070 Ti. Runs selected layers partly on the CPU and keeps attention on the GPU. Needs 13,350 MiB of free VRAM at startup. Stops if memory runs low or the GPU gets too warm.':activeEngine==='stock'?'Stock llama.cpp.':activeEngine==='flyx'?'Experimental Qwen 27B engine with adaptive drafting at 40K on the RTX 5070 Ti.':'Custom llama.cpp build for RTX 5070 Ti. The 27B model also supports FLYX at 40K.'} Changes take effect on the next message.</p></>}
 {profiles.length>1&&<><h3>Context window</h3><div className="row themes">{profiles.map(p=><button key={p.size} aria-pressed={p.size===contextSize} className={p.size===contextSize?'chosen':''} disabled={busy} title={(activeEngine==='flyx'&&p.flyx?'FP8':p.kv)+' cache'+(p.default?' · Recommended':'')} onClick={()=>setContext(p.size)}>{p.size/1024}K</button>)}</div>
 <p>Changes take effect on the next message. {profiles.find(p=>p.size===contextSize)?.kv==='q4_0'?'This large window uses a lower-precision cache. Check details in long documents.':'Larger windows need more GPU memory.'} Project memory works across threads at every size.</p></>}
 <h3>Appearance</h3><div className="row themes">{['light','dark'].map(v=><button key={v} aria-pressed={theme===v} onClick={()=>setTheme(v)} className={theme===v?'chosen':''}>{v==='dark'?<Moon size={16}/>:<Sun size={16}/>}{v}</button>)}</div>
 <h3>Permissions</h3><p>Vela reads project source, proposes changes and checks syntax. Use Undo this edit below the latest editing reply to restore the earlier draft. Redo is available until the next draft change or restart. Only Apply writes edits. Undo covers the latest apply, including after a restart, while the files remain unchanged.</p></>}
 {dialog==='Run details'&&stats&&<><h3>{stats.localCheck?'Local check':nameOf(stats.model)+' · '+(stats.route==='chat'?'Chat':stats.mode)}</h3><p>{stats.sample?'Recorded example · ':''}{duration(stats.elapsed)} total · {stats.tools.length} tools · {stats.stats.length} model calls</p>
 {wholeRate!=null&&<p>{wholeRate} generated tok/s over the whole request, including load, input and tools. Decode speed measures generation after the first token of each call. Both include intermediate model output.</p>}
 {stats.stats.map((r,i)=><section className="receipt" key={i}><b>Call {i+1}</b>{Object.entries({Input:r.input,Output:r.output,'Cached input':r.cached??r.reused,Engine:r.engine==='hybrid'?'Hybrid':r.engine==='flyx'?'FLYX':r.engine==='tuned'?'Tuned CUDA':r.engine==='stock'?'Standard':null,'Decode tok/s':rate([r]),'Timing output':conflictingCounts(r)?r.decoded+' (counts differ)':null,'Tokens per verification':r.perRound>0&&r.drafted?Number(r.perRound).toFixed(2):null,'Context capacity':r.context?.toLocaleString(),'Draft depth':r.depth||null,'Draft words':r.draftWords,'Answer words':r.words,'Input tokens processed':r.prefill,'Ending revision':r.correction?(r.acceptedCorrection?'Used':'Kept first answer'):null,'Load time':duration(r.loadMs||0),'First text after load':r.firstMs!=null?duration(r.firstMs):null,'Reading input':r.prefillMs!=null?r.prefillMs+' ms':null,'Generating output':r.decodeMs!=null?r.decodeMs+' ms':null,'Draft tokens accepted':r.drafted&&r.accepted!=null?r.accepted+' of '+r.drafted+' · '+Math.round(100*r.accepted/r.drafted)+'%':null}).map(([k,v])=>v!=null&&<div key={k}>{k}<span>{v}</span></div>)}</section>)}</>}
 {dialog==='Benchmarks'&&<><h3>Qwen 3.8 27B · RTX 5070 Ti</h3>
 <p>Vela 0.4 · 42 coding tasks with FLYX at 40K. We tried two sets of instructions on each task, alternating which ran first. Web tools were off.</p>
 {latest.map(r=><section className="receipt" key={r.strategy}>
 <b>{r.strategy?'Short checks · experiment':'Default instructions'}</b>
 <div>Passed<span>{r.passed}/{r.tasks} · {r.tps} decode tok/s</span></div>
 <div>Task time<span>{r.median}s median · {r.seconds}s total</span></div></section>)}
 <p>Vela 0.3 · 25 coding tasks with hidden behavior checks. Each engine used the same local model at 40K, with web tools off and one run per task.</p>
 {results.map(r=><section key={r.label} className="receipt"><b>{r.label} · {r.tps} decode tok/s</b>
 <div>All tasks<span>{r.passed}/{r.count} passed · {r.median}s median</span></div>
 {r.items.map(d=><div key={d.name}>{d.name}<span>{d.passed}/{d.count} passed · {d.tps} tok/s</span></div>)}</section>)}
 <p>Decode speed counts output after the first token. Task time includes reading inputs, tools and repairs, with the model already loaded. FLYX reused part of the prompt on four interface tasks. Prose and long prompts can run considerably slower.</p></>}
 {toast}
 </Modal>}
 {!dialog&&(covered||drawer)&&toast}
 </div>
}
createRoot(document.querySelector('#root')).render(<App/>)

