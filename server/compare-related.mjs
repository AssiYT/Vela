import {isDeepStrictEqual} from 'node:util'
import {Workspace} from './workspace.mjs'
import {retestCheck} from './protected-checks.mjs'

const stale=()=>Error('The project changed. Reopen Review and compare again.')
const unavailable='Could not run this check on the current files.'

export async function compareRelated(w,selected,tryPage,signal,validate){
  if(!Array.isArray(selected)||selected.length>3)throw Error('Choose up to three related checks.')
  const pending=w.exportPending(),observed=new Map(),catalogs=new Map()
  let baseline
  function current(){
    signal.throwIfAborted()
    if(validate()===false||!isDeepStrictEqual(w.exportPending(),pending))throw stale()
    for(const [workspace,names] of catalogs){
      if(!isDeepStrictEqual(workspace.list(),names))throw stale()
    }
    for(const [path,snapshot] of observed){
      if(!isDeepStrictEqual(w.originalSnapshot(path),snapshot))throw stale()
    }
  }
  function view(disk){
    return {
      list(){
        // Removing new paths from the capped draft list can hide a disk
        // entry. Enumerate the actual baseline only if the check needs it.
        const workspace=disk?(baseline??=new Workspace(w.root)):w
        if(!catalogs.has(workspace))catalogs.set(workspace,workspace.list())
        return catalogs.get(workspace).slice()
      },
      inspect(path){
        // Keep disk identities even for overlaid files and remember missing
        // module candidates. Neither view acknowledges a new editor version.
        if(!observed.has(path)){
          observed.set(path,undefined)
          observed.set(path,w.originalSnapshot(path))
        }
        const original=observed.get(path)
        if(!original)throw stale()
        if(!disk)return w.inspect(path)
        if(original.content===null)throw Error('File not found on disk.')
        return original.content
      }
    }
  }
  const proposed=view(false),original=view(true)
  async function run(workspace,check){
    let result
    try{result=await retestCheck(workspace,check,tryPage,signal)}
    catch{result={ok:false,detail:unavailable}}
    // Loaders can catch a missing or invalidated dependency internally.
    // Always check the whole batch outside their error handlers.
    current()
    return result
  }
  current()
  // A new staged file can become occupied even if a check never imports it.
  for(const {path} of pending)observed.set(path,w.originalSnapshot(path))
  const rows=[]
  for(const {thread,tool,label,check} of structuredClone(selected)){
    const draft=check&&await run(proposed,check)
    let state='unavailable',detail=draft?.detail||unavailable
    if(draft?.ok)state='passed'
    else if(draft?.fixable===true){
      const disk=await run(original,check)
      if(disk.ok)state='regression'
      else if(disk.fixable===true){
        state='existing'
        detail='Draft: '+detail+'\nDisk: '+disk.detail
      }else detail='Could not verify the disk version. '+(disk.detail||unavailable)
    }
    rows.push({thread,tool,label,state,detail})
  }
  current()
  return rows
}
