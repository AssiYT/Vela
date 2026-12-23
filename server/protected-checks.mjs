import {moduleFile} from './compiled-page.mjs'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {casesFrom,inspectRequestExamples,runLocalExamples,savedReport,repeatReport} from './request-examples.mjs'
import {directExamples,directJourney,requestedFix,requestedInteraction} from './journey.mjs'
import {checkRequestedPage,describe,pageFile,repeatPageCheck} from './page-qa.mjs'

// The original user message is the only source of assertions. A function
// reference also records which file the checker actually ran, for routing
// even if the original turn becomes unavailable.
const same=(a,b)=>a.thread===b.thread && a.tool===b.tool
const key=s=>process.platform==='win32'?s.toLowerCase():s
const saved=p=>Array.isArray(p.protectedChecks)?p.protectedChecks.slice(0,3)
  .filter(r=>typeof r?.thread==='string' && typeof r.tool==='string')
  .map(({thread,tool,file,linked})=>typeof file==='string'&&file?{thread,tool,file,...(linked===true?{linked:true}:{})}:{thread,tool}):[]

function resolve(project,{thread,tool,file}){
  const chat=project.threads.find(t=>t.id===thread)
  const turn=chat?.turns.find(t=>t.tools?.some(x=>x.id===tool))
  const result=turn?.tools.find(t=>t.id===tool)
  if(!turn||turn.error||turn.sample||result?.status!=='done')return
  if(result.name==='Examples'&&typeof result.examplePath==='string'&&result.examplePath){
    if(file!==undefined&&file!==result.examplePath)return
    try{
      const fix=turn.localCheck?undefined:requestedFix(turn.prompt)
      const trial=turn.localCheck?directExamples(turn.prompt,turn.mode):fix
      if((turn.localCheck||fix!==undefined)&&trial?.file!==result.examplePath)return
      const request=trial?trial.request:turn.prompt
      const report=!trial&&savedReport(request,result)
      const cases=report||casesFrom(request)
      if(!cases)return
      const labels=cases.map(({fn,args,expected})=>fn+'('+JSON.stringify(args).slice(1,-1)+') → '+JSON.stringify(expected))
      const linked=!!(trial||result.callerCheck===true&&!report)&&Array.isArray(result.exampleFiles)&&
        result.exampleFiles.length>1&&result.exampleFiles[0]===result.examplePath
      const replay=linked&&!trial?labels.join('\n'):request
      return {file:result.examplePath,request:replay,cases,report:!!report,reportLocal:result.reportLocal,linked,explicit:!!trial,prompt:labels.join(' · ')}
    }catch{return}
  }
  if(file!==undefined||result.name!=='Try app'||!result.trial)return
  const steps=turn.localCheck===true?directJourney(turn.prompt,turn.mode):result.trial.requested?requestedInteraction(turn.prompt):requestedFix(turn.prompt)
  if(!Array.isArray(steps)||JSON.stringify(steps.map(describe))!==JSON.stringify(result.trial.steps))return
  return {steps,entry:result.trial.entry,prompt:turn.prompt.trim().split(/\r?\n/).at(-1)}
}

export {resolve as resolveCheck,retest as retestCheck}

export function protectedChecks(p){
  return saved(p).map(entry=>({...entry,prompt:resolve(p,entry)?.prompt}))
}

async function retest(w,check,tryPage,signal,retain){
  if(!check.file)return checkRequestedPage(w,check.steps,tryPage,signal,{entry:check.entry,retain})
  // Use only the selected entry and its current imports. Historical lists
  // describe the earlier result and never authorize individual file reads.
  if(check.linked)return runLocalExamples(w,check,signal)
  const path=check.file
  // Reuse the same loader for explicit single-file checks, including a
  // named export list. A new dependency needs its own protected check.
  if(check.explicit)return runLocalExamples({inspect(name){
    if(name!==path)throw Error('This saved example only covers one file.')
    return w.inspect(path)
  }},check,signal)
  signal.throwIfAborted()
  const source=w.inspect(path)
  const result=check.report?await repeatReport(path,source,check.cases,check.reportLocal):
    await inspectRequestExamples(check.request,new Map([[path,source]]))
  signal.throwIfAborted()
  if(w.inspect(path)!==source)throw Error('The file changed during the check.')
  return result??{ok:false,detail:'The saved example could not run on '+path+'.'}
}

export async function repeatCheck(p,w,b,tryPage,signal){
  const check=resolve(p,{thread:b.thread,tool:b.tool})
  if(!check?.file)return repeatPageCheck(p,w,b,tryPage,signal)
  const current=()=>{
    if(p.conflict||b.revision!==(p.revision||0))throw Error('The project changed. Reload before checking again.')
  }
  current()
  const result=await retest(w,check,tryPage,signal)
  current()
  return result
}

export async function changeProtection(p,w,b,tryPage,signal){
  if(typeof b.thread!=='string'||typeof b.tool!=='string'||typeof b.enabled!=='boolean')throw Error('Choose a saved check.')
  const list=saved(p)
  if(!b.enabled){
    if(!list.some(x=>same(x,b)))throw Error('This check is no longer protected.')
    return list.filter(x=>!same(x,b))
  }
  const ref={thread:b.thread,tool:b.tool}
  const check=resolve(p,ref)
  if(!check)throw Error('Protect a passing Try check or a verified function example you wrote.')
  if(list.some(x=>same(x,b)))throw Error('This check is already protected.')
  if(list.length===3)throw Error('Three checks are protected. Remove one to protect another.')
  if(list.some(x=>{
    const other=resolve(p,x)
    if(!other)return false
    return check.file ? other.file&&key(other.file)===key(check.file)&&isDeepStrictEqual(other.cases,check.cases)
      : isDeepStrictEqual(other.steps,check.steps)
  }))throw Error('These steps are already protected.')
  const result=await retest(w,check,tryPage,signal)
  signal.throwIfAborted()
  if(!result.ok)throw Error('Check not added. '+result.detail)
  return [...list,check.file?{...ref,file:check.file,...(check.linked?{linked:true}:{})}:ref]
}

// This gate runs after the model finishes, on the isolated draft, across
// threads. The verifier adds nothing to the model's prompt.
export async function verifyProtected(p,draft,touched,tryPage,signal,emit){
  const pathsChanged=new Set(touched.map(key))
  const touchesPage=touched.some(pageFile)
  const touchesModule=touched.some(moduleFile)
  // Imports change between edits, including manual edits. Rebuild linked
  // checks for any relevant script, even a helper added after protection.
  const script=touched.some(path=>/\.m?[jt]s$/i.test(path))
  const list=saved(p).filter(x=>x.file?pathsChanged.has(key(x.file))||x.linked&&script:touchesPage||touchesModule&&resolve(p,x)?.entry)
  if(!list.length)return
  const observed=new Map(),validators=[]
  let paths
  const page={
    list(){
      const now=draft.list().filter(moduleFile)
      if(paths && JSON.stringify(now)!==JSON.stringify(paths))throw Error('Project changed.')
      paths=now
      return now
    },
    inspect(name){
      const text=draft.inspect(name)
      if(observed.has(name)&&observed.get(name)!==text)throw Error('Page or function changed.')
      observed.set(name,text)
      return text
    }
  }
  for(const [index,entry] of list.entries()){
    signal.throwIfAborted()
    const base={type:'tool',id:randomUUID(),name:'Check'}
    const label='Protected check '+(index+1)+' of '+list.length
    emit({...base,status:'running',detail:label+(entry.file?' in '+entry.file:' on phone and desktop')})
    let result
    try{
      const check=resolve(p,entry)
      if(check&&!!entry.linked===!!check.linked)result=await retest(page,check,tryPage,signal,fn=>validators.push(fn))
      signal.throwIfAborted()
    }finally{
      if(!result?.ok||signal.aborted)emit({...base,status:'error',detail:label+' did not pass.'})
    }
    if(!result?.ok)throw Error(label+' did not pass on the proposed edit. '+(result?.detail??'The saved steps are unavailable.')+' Review Protected checks.')
    emit({...base,status:'done',detail:label+(entry.file?' passed in '+entry.file+'.':' passed at both widths.')})
  }
  // A later check can yield while an earlier check's source changes.
  const validateAll=()=>{
    for(const validate of validators)validate()
    if(paths)page.list()
    for(const name of observed.keys())page.inspect(name)
  }
  validateAll()
  return validateAll
}

