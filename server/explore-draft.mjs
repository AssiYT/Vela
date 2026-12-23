import {isDeepStrictEqual as equal} from 'node:util'
import {check} from './checks.mjs'
import {earlierFragments} from './earlier-fragments.mjs'
import {appSnapshot} from './app-snapshot.mjs'
import {entryFile} from './preview-entry.mjs'
import {Workspace} from './workspace.mjs'

const skip=detail=>({state:'uncertain',detail,checks:0})
const stale=()=>Error('The project changed. Reopen Review and compare again.')

export async function exploreDraft(w,inspectChanges,signal,current,prepare,guard){
  signal.throwIfAborted()
  if(current()===false)throw stale()
  if(!inspectChanges)return skip('Open Vela Desktop to compare the previews.')
  const pending=w.exportPending()
  if(!pending.length)return skip('No staged changes to compare.')
  const names=w.list(),entry=entryFile(names,true)
  // The draft catalog can shadow newly occupied paths or truncate the
  // listing. Use a separate disk catalog and keep pending identities too.
  const disk=new Workspace(w.root)
  if(!entry||entry!==entryFile(disk.list(),true))
    return skip('The saved project and draft need the same preview entry.')
  const originals=pending.map(({path})=>w.originalSnapshot(path))
  const validate=()=>{
    signal.throwIfAborted()
    if(current()===false||!equal(w.exportPending(),pending)||!equal(names,w.list()))throw stale()
    for(const [i,{path}] of pending.entries()){
      if(!equal(originals[i],w.originalSnapshot(path)))throw stale()
    }
  }
  const [saved,draft]=await Promise.allSettled([appSnapshot(disk,entry,signal),appSnapshot(w,entry,signal)])
  validate()
  if(saved.status!=='fulfilled'||draft.status!=='fulfilled')
    return skip('Both previews need supported local scripts, styles and assets.')
  const ready=()=>{
    saved.value.validate()
    draft.value.validate()
  }
  ready()
  const input=({files,preview})=>({files,preview})
  const before=input(saved.value),after=input(draft.value)
  if(equal(before,after))return skip('No changes to the preview source.')
  let result,offer
  const started=Date.now()
  async function lookForFix(matches){
    validate()
    ready()
    for(const edit of earlierFragments(w.changes(),after.files)){
      signal.throwIfAborted()
      if(Date.now()-started>19500)break
      const {path,content,from,to,insert,line}=edit
      const previous=w.editorSnapshot(path)
      if(previous.content!==after.files[path])throw stale()
      const {workspace}=w.isolateDraft()
      workspace.stage(path,content,false,previous.version)
      let candidate,protectedAgain
      try{
        // A whole helper restored inside a multi-file edit drops out of
        // changes(). Still validate its actual content against the overlay.
        const candidateFiles=workspace.changes().filter(x=>x.path!==path)
        const view={
          changes:()=>[...candidateFiles,{path,before:previous.content,after:content}],
          list:()=>workspace.list(),read:name=>workspace.read(name)
        }
        const report=await check(view,new Set([path]))
        if(!report.ok||!report.checked||report.unchecked)continue
        candidate=await appSnapshot(workspace,entry,signal)
        if(!Object.hasOwn(candidate.files,path)||!await matches(input(candidate)))continue
        protectedAgain=await guard?.(workspace,path)
      }catch{signal.throwIfAborted();continue}
      const confirm=()=>{validate();ready();candidate.validate();protectedAgain?.()}
      confirm()
      offer={path,content,version:previous.version,confirm,line,removed:previous.content.slice(from,to),insert}
      return
    }
  }
  try{
    result=await inspectChanges({before,after,signal,lookForFix:prepare?lookForFix:undefined})
  }finally{
    // Neither a comparison nor an error may outlive its originating draft.
    validate()
    ready()
  }
  if(!['same','changed','uncertain','failed'].includes(result?.state)||
     typeof result.detail!=='string'||!Number.isSafeInteger(result.checks)||result.checks<0)
    return skip('The preview comparison did not finish.')
  const {state,detail,checks}=result
  if(offer&&state==='changed'&&checks>0)prepare(offer)
  return {state,detail,checks}
}
