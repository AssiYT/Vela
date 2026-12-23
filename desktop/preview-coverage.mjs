// Optional, single-action coverage on a disposable check window. This helper
// cannot attach to the editor, enumerate other targets, evaluate expressions
// or read script contents. Only ranges for exact local bundle hashes survive.
export async function beginCoverage(wc,frame,scripts) {
  const dbg=wc.debugger
  if(!Array.isArray(scripts)||!scripts.length||scripts.length>8||dbg.isAttached())return
  const allowed=new Map(scripts.map(({hash,size},index)=>[hash,{size,index}]))
  if(allowed.size!==scripts.length)return
  const known=new Map(),seen=new Set()
  let owner,child,loading,active=true
  function message(_event,method,params,session){
    if(!active)return
    if(method==='Target.attachedToTarget'){
      const t=params.targetInfo
      if(session||child||t?.type!=='iframe'||t.url!=='about:srcdoc'||
         t.parentFrameId!==owner||t.parentId!==owner||!t.targetId||!params.sessionId)active=false
      else child={id:t.targetId,session:params.sessionId}
    }else if(method==='Target.detachedFromTarget'||method==='Page.frameNavigated')active=false
    else if(method==='Debugger.scriptParsed'&&child&&session===child.session){
      const entry=allowed.get(params.hash)
      if(!entry||entry.size!==params.length)return
      if(seen.has(entry.index)||known.has(params.scriptId))active=false
      seen.add(entry.index)
      known.set(params.scriptId,entry)
    }
  }
  const eligible=()=>active&&!wc.isDestroyed()&&wc.getURL()==='vela://try/'&&
    wc.mainFrame.frames.length===1&&wc.mainFrame.frames[0]===frame&&frame.url==='about:srcdoc'
  const ask=(cmd,params={})=>dbg.sendCommand(cmd,params,child.session)
  const close=()=>{
    active=false
    dbg.removeListener('message',message)
    try{if(dbg.isAttached())dbg.detach()}catch{}
  }
  async function current(){
    if(!child||!eligible())return false
    const {frameTree}=await ask('Page.getFrameTree')
    const view=frameTree.frame
    if(!loading)loading=view.loaderId
    return !!loading&&loading===view.loaderId&&view.id===child.id&&view.parentId===owner&&
      view.url==='about:srcdoc'&&!frameTree.childFrames?.length&&eligible()
  }
  async function read(){
    try{
      const {result}=await ask('Profiler.takePreciseCoverage')
      if(result.length>256||!await current())return []
      const ranges=[]
      for(const row of result){
        const script=known.get(row.scriptId)
        if(!script||row.functions.length>10000)continue
        for(const fn of row.functions){
          if(fn.ranges.length!==1)continue
          const {startOffset:start,endOffset:end,count}=fn.ranges[0]
          if(count>0&&Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&start<end&&end<=script.size)
            ranges.push([script.index,start,end])
          if(ranges.length>=4096)return []
        }
      }
      return ranges
    }catch{return []}
    finally{close()}
  }
  try{
    if(!eligible())return
    dbg.attach('1.3')
    owner=(await dbg.sendCommand('Page.getFrameTree')).frameTree.frame.id
    if(!owner)throw Error()
    dbg.on('message',message)
    await dbg.sendCommand('Target.setAutoAttach',{autoAttach:true,flatten:true,waitForDebuggerOnStart:false,
      filter:[{type:'iframe'},{exclude:true}]})
    if(!await current())throw Error()
    // scriptParsed gives the digest computed by Chromium. A source URL or
    // a name supplied by the page cannot identify trusted code.
    await ask('Debugger.enable')
    await ask('Debugger.setSkipAllPauses',{skip:true})
    await ask('Debugger.disable')
    if(!known.size||!await current())throw Error()
    await ask('Profiler.enable')
    await ask('Profiler.startPreciseCoverage',{callCount:true,detailed:false})
    await ask('Profiler.takePreciseCoverage')
    return {read,close}
  }catch{close()}
}
