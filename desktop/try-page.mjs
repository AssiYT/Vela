// Run one proposed interaction in Vela's real, isolated preview. The main
// process accepts a count and a fixed result code. The optional profile
// comes from the isolated Chromium instance, never from page-supplied text.
import {app,BrowserWindow,session} from 'electron'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {beginCoverage} from './preview-coverage.mjs'
import {exerciseDraft} from './flow-probe.mjs'
import {probeGame} from './game-probe.mjs'
import {interactionRound,observation,reopenedObservation} from './interaction-round.mjs'
import {variations} from './variations.mjs'
import {appStep} from './app-step.mjs'

const page='vela://try/'
const policy="default-src 'none'; script-src 'unsafe-inline'; frame-src about: 'self'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
const codes=['text-spacing','not-visible','still-visible','not-enabled','not-disabled','not-found','ambiguous','disabled','not-clickable','readonly','option-disabled','option-not-found','value-rejected']
const script='('+appStep.toString()+')'

// Runs in the hidden preview frame. Text must occupy space on the first
// screen. The bounding box of a paragraph can include empty padding.
function hasStartupContent(){
  if(!document.body)return false
  const styles=new Map()
  const style=el=>{
    if(!styles.has(el))styles.set(el,getComputedStyle(el))
    return styles.get(el)
  }
  function onScreen(r,ancestor){
    let left=Math.max(0,r.left),right=Math.min(innerWidth,r.right)
    let top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom)
    if(left>=right||top>=bottom)return false
    for(let p=ancestor;p&&p!==document.documentElement;p=p.parentElement){
      const css=style(p)
      if(css.clipPath==='inset(50%)'||css.clip==='rect(0px, 0px, 0px, 0px)')return false
      // Full-screen games often position a fixed canvas in a zero-height
      // body whose overflow setting applies to the viewport itself.
      if(css.position==='fixed'||(p===document.body&&style(document.documentElement).overflow==='visible'))break
      if(css.display==='contents'||css.display==='inline'||css.overflow==='visible')continue
      const box=p.getBoundingClientRect()
      if(css.overflowX!=='visible'){left=Math.max(left,box.left);right=Math.min(right,box.right)}
      if(css.overflowY!=='visible'){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom)}
      if(left>=right||top>=bottom)return false
    }
    return true
  }
  const visible=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true})
  const range=document.createRange()
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT)
  for(let node=walk.nextNode();node;node=walk.nextNode()){
    if(node.nodeType===Node.ELEMENT_NODE){
      if(!node.matches('img,svg,canvas,video,input,select,textarea,button'))continue
      if(node.localName==='canvas'&&(!node.width||!node.height))continue
      if(visible(node)&&onScreen(node.getBoundingClientRect(),node))return true
    }else if(node.data.trim()){
      let el=node.parentElement
      if(el.closest('script,style,noscript,canvas,select,textarea'))continue
      while(el&&style(el).display==='contents')el=el.parentElement
      if(!el||!visible(el))continue
      const css=style(el)
      if(css.webkitTextFillColor==='rgba(0, 0, 0, 0)'&&css.backgroundClip!=='text'&&css.textShadow==='none')continue
      range.selectNodeContents(node)
      for(const rect of range.getClientRects())if(onScreen(rect,el))return true
    }
  }
  return false
}

let ses,compiled
function previewSession(){
  if(ses)return ses
  const partition=session.fromPartition('vela-preview-checks',{cache:false})
  partition.setPermissionRequestHandler((_wc,_permission,done)=>done(false))
  partition.setPermissionCheckHandler(()=>false)
  partition.on('will-download',e=>e.preventDefault())
  partition.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!(
    d.url===page&&d.resourceType==='mainFrame'||d.url==='about:srcdoc'||d.url==='about:blank'||
    /^(data:|blob:)/.test(d.url)&&['image','media','font'].includes(d.resourceType)
  )}))
  partition.protocol.handle('vela',req=>req.url===page?new Response('<!doctype html><body style="margin:0">',{headers:{
    'Content-Type':'text/html','Content-Security-Policy':policy,'Referrer-Policy':'no-referrer'
  }}):new Response('',{status:404}))
  return ses=partition
}

export async function tryPage(files,steps,signal,{width=390,timeoutMs=4800,startup=false,preview,coverage,standalone=false,probe,index,cases=0,extend=false}={}){
  signal?.throwIfAborted()
  if(!app.isReady()||![390,1040].includes(width)||!Array.isArray(steps)||startup!==(steps.length===0)||steps.length>24||
     !files||typeof files!=='object'||Array.isArray(files))return null
  let bundles
  if(preview===undefined){
    if(!Object.hasOwn(files,'index.html')||Object.keys(files).length>12)return null
  }else{
    if(!preview||typeof preview.entry!=='string'||!preview.entry||!Object.hasOwn(files,preview.entry)||
       !preview.bundles||typeof preview.bundles!=='object'||Array.isArray(preview.bundles)||
       Object.keys(files).length>112)return null
    let bytes=0
    for(const text of Object.values(files)){
      if(typeof text!=='string'||(bytes+=Buffer.byteLength(text))>2*1024*1024)return null
    }
    bundles=JSON.stringify({entry:preview.entry,bundles:preview.bundles})
  }
  const source=JSON.stringify(files)
  if(bundles===undefined?Buffer.byteLength(source)>160000:
    Buffer.byteLength(source)+Buffer.byteLength(bundles)>8*1024*1024)return null
  compiled??=readFileSync(join(import.meta.dirname,'../public/try-page.js'),'utf8')
  const win=new BrowserWindow({width,height:850,useContentSize:true,show:false,skipTaskbar:true,focusable:false,
    webPreferences:{session:previewSession(),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
      offscreen:true,backgroundThrottling:false,devTools:false,webviewTag:false,disableDialogs:true,navigateOnDragDrop:false}})
  const wc=win.webContents
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-frame-navigate',e=>{if(!['about:blank','about:srcdoc'].includes(e.url))e.preventDefault()})
  const stop=()=>{if(!win.isDestroyed())win.destroy()}
  signal?.addEventListener('abort',stop,{once:true})
  let profile,earlierRanges
  const run=async()=>{
    await wc.loadURL(page)
    await wc.executeJavaScript(compiled+';void 0')
    const args=[source,width]
    if(bundles!==undefined)args.push(bundles)
    let html
    if(standalone){
      if(!startup||bundles===undefined)return null
      html=await wc.executeJavaScript('previewCheck.standalone(...'+JSON.stringify([source,bundles])+')')
      if(typeof html!=='string'||!html.startsWith('<!doctype html>')||Buffer.byteLength(html)>8*1024*1024)
        throw Error('The saved app must fit in 8 MiB. Try smaller assets.')
    }
    const resumes=steps.filter(step=>step.op==='reopen').length
    if(resumes>1)return null
    async function mount(saved){
      const params=saved===undefined?args:[source,width,bundles??null,saved]
      const ready=await wc.executeJavaScript('previewCheck.mount(...'+JSON.stringify(params)+')')
      if(!ready||win.isVisible()||wc.getURL()!==page||wc.mainFrame.frames.length!==1)return null
      const frame=wc.mainFrame.frames[0]
      if(frame.url!=='about:srcdoc')return null
      await wait(standalone?300:60)
      // A late resize must never imply that the initial layout was correct.
      if(!await frame.executeJavaScript(`window.__velaCheckWidth===${width}&&window.innerWidth===${width}`))return null
      return frame
    }
    async function restart(frame){
      // Clone only the bounded synthetic local store. A new iframe drops
      // the DOM, globals, timers and sessionStorage of the first instance.
      const saved=await frame.executeJavaScript('window.__velaSavePoint()')
      let units=0
      if(!Array.isArray(saved)||saved.length>4096||saved.some(pair=>
        !Array.isArray(pair)||pair.length!==2||pair.some(v=>typeof v!=='string'||(units+=v.length)>524288)))return null
      return mount(saved)
    }
    const smoke=startup&&!standalone&&['action','persist'].includes(probe)
    let frame=await mount(resumes||smoke||probe==='compare'?[]:undefined)
    if(!frame)return null
    if(startup){
      const crashed=await frame.executeJavaScript('typeof window.__velaUncaught==="boolean"?window.__velaUncaught:null')
      if(crashed==null||wc.getURL()!==page||frame.url!=='about:srcdoc')return null
      if(crashed)return {count:0,reason:'uncaught'}
      if(probe==='compare'){
        const samples=[]
        const start=Number.isSafeInteger(index)&&index>=0&&index<10?index:0
        let end=index===undefined?10:start+1
        for(let i=start;i<end;i++){
          signal?.throwIfAborted()
          if(i!==start)frame=await mount([])
          if(!frame||wc.getURL()!==page||frame.url!=='about:srcdoc')return null
          const plans=extend?',('+variations.toString()+'),'+(index===undefined):''
          const run=await frame.executeJavaScript('('+interactionRound.toString()+')('+i+',false,'+(cases&3)+plans+')')
          if(run==null)return {skipped:true}
          const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff)
          if(!Array.isArray(run)||run.length!==4)return null
          const [limit,rows,last,dirty]=run
          if(!Number.isInteger(limit)||limit<1||limit>10||!Array.isArray(rows)||rows.length>10||
             !vector(last,4)||![0,1].includes(dirty)||rows.some(r=>!Array.isArray(r)))return null
          const checked=rows.map(observation)
          if(checked.some(r=>!r))return null
          if(index===undefined)end=Math.min(end,limit)
          if(checked.length&&(dirty||checked.at(-1).markers>0)&&!checked.at(-1).error){
            frame=await restart(frame)
            if(!frame)return null
            const reopened=await frame.executeJavaScript('('+interactionRound.toString()+')(0,true)')
            if(!vector(reopened,6))return null
            checked.push(reopenedObservation(reopened,last))
          }
          samples.push(checked)
        }
        return {samples}
      }
        if(probe==='game-audit'){
          const code=await frame.executeJavaScript(`(() => {
            const result=document.documentElement.dataset.velaAudit
            return /^\\d{1,8}$/.test(result)?Number(result):null
          })()`)
          signal?.throwIfAborted()
          if(wc.getURL()!==page||frame.url!=='about:srcdoc'||!Number.isSafeInteger(code)||code<0)return null
          return {count:0,code}
        }
        if(probe==='game'){
          const result=await frame.executeJavaScript('('+probeGame.toString()+')()')
          signal?.throwIfAborted()
          if(wc.getURL()!==page||frame.url!=='about:srcdoc')return null
          if(await frame.executeJavaScript('window.__velaUncaught!==false'))return {count:0,reason:'uncaught'}
          if(result!=='ok')return {count:0,reason:['play','canvas','boot','pixels','move','pause','resume','restart'].includes(result)?result:'unknown'}
          if(!standalone)return {count:0,tested:'played'}
        }
      if(standalone){
        const visible=await frame.executeJavaScript('('+hasStartupContent.toString()+')()')
        return visible?{count:0,html}:{count:0,reason:'blank'}
      }
      if(smoke){
        const exercise=async reopened=>{
          const code=await frame.executeJavaScript('('+exerciseDraft.toString()+')('+reopened+')')
          signal?.throwIfAborted()
          if(wc.getURL()!==page||frame.url!=='about:srcdoc')return
          if(await frame.executeJavaScript('window.__velaUncaught!==false'))return 'uncaught'
          return code
        }
        let tested=await exercise(false)
        if(tested==='record'&&probe==='persist'){
          frame=await restart(frame)
          if(!frame)return null
          tested=await exercise(true)
          if(!['restored','missing','uncaught'].includes(tested))return null
        }else if(!['record','changed','none','uncaught'].includes(tested))return null
        if(tested==='uncaught')return {count:0,reason:'uncaught',tested:true}
        return {count:0,tested}
      }
      return {count:0}
    }
    for(const [count,step] of steps.entries()){
      if(step.op==='reopen'){
        if(!count||count===steps.length-1)return null
        await wait(250)
        signal?.throwIfAborted()
        if(wc.getURL()!==page||frame.url!=='about:srcdoc')return null
        if(await frame.executeJavaScript('window.__velaUncaught!==false'))return {count,reason:'uncaught'}
        if(profile){earlierRanges=await profile.read();profile=undefined}
        frame=await restart(frame)
        if(!frame)return null
        continue
      }
      if(coverage?.at===count)profile=await beginCoverage(wc,frame,coverage.scripts)
      const assertion=['visible','absent','enabled','disabled'].includes(step.op)
      const end=Date.now()+450
      let code,confirmed=false
      do{
        signal?.throwIfAborted()
        if(wc.getURL()!==page||frame.url!=='about:srcdoc')return null
        // A missing probe is inconclusive. An error before or during a step
        // takes precedence over a matching label left on screen.
        code=await frame.executeJavaScript(`(() => {
          if (typeof window.__velaUncaught !== 'boolean') return 'unknown'
          if (window.__velaUncaught) return 'uncaught'
          const r = ${script}(${JSON.stringify(step)}, true)
          if (window.__velaUncaught) return 'uncaught'
          return r?.ok === true ? 'ok' : typeof r?.reason === 'string' && r.reason.length < 40 ? r.reason : 'unknown'
        })()`)
        if(code==='uncaught')return {count,reason:'uncaught'}
        // Rendering can finish after the load event. Only poll a missing
        // target before dispatch, never repeat a submitted browser action.
        // A final confirmation can be optimistic. Probe that same outcome
        // again after the page settles, without repeating a submitted action.
        // Intermediate outcomes can intentionally be transient, e.g. Loading.
        if(code==='ok'&&step.op!=='absent'){
          if(!assertion||count<steps.length-1||confirmed)break
          confirmed=true
          await wait(220)
          continue
        }
        confirmed=false
        if(Date.now()>=end)break
        if(!assertion&&code!=='not-found')break
        await wait(38)
      }while(true)
      if(code!=='ok')return codes.includes(code)?{count,reason:code}:null
      if(!assertion)await wait(26)
    }
    return {count:steps.length}
  }
  let timer
  try{
    const checked=async()=>{
      const result=await run()
      if(result?.reason&&(profile||earlierRanges))result.ranges=profile?await profile.read():earlierRanges
      return result
    }
    return await Promise.race([checked(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs)})])
  }catch(error){
    signal?.throwIfAborted()
    if(standalone)throw Error(String(error.message||'Could not prepare this app.').replace(/^Error: /,'').slice(0,320))
    return null
  }
  finally{
    clearTimeout(timer)
    profile?.close()
    signal?.removeEventListener('abort',stop)
    stop()
  }
}
