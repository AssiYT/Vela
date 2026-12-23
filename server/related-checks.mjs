import {resolveCheck} from './protected-checks.mjs'
import {entryFile} from './preview-entry.mjs'

const key=path=>process.platform==='win32'?path.toLowerCase():path
const repaired=/^Fix (?:these function examples|this check on the current page)\.\r?\n/
const action=new Set(['click','fill','choose','check','reopen'])

// Expectations can change while the inputs stay the same. A successful
// newer assertion replaces the older one, even across a fork or another chat.
function assertions(check){
  if(check.file)return check.cases.map(({fn,args,expected})=>
    [JSON.stringify([key(check.file),fn,args]),JSON.stringify(expected)])
  const inputs=check.steps.filter(s=>action.has(s.op))
  return [[JSON.stringify([check.entry??'index.html',inputs]),JSON.stringify(check.steps)]]
}

// Pure selection only. Historical paths indicate relevance, never permission
// to load a file. The runner resolves the live graph again on each side.
export function relatedChecks(p,changes,files){
  if(p.memory===false||!changes.length)return []
  const changed=new Set(changes.map(c=>key(typeof c==='string'?c:c.path)))
  const names=[...files],entry=entryFile(names,true),available=new Set(names.map(key))
  const seen=new Set(),latest=new Map(),candidates=[]
  function reserve(project,ref){
    seen.add(ref.tool)
    const check=resolveCheck(project,ref)
    if(check)for(const [input] of assertions(check))latest.set(input,{reserved:true})
  }
  for(const ref of (p.protectedChecks??[]).slice(0,3))reserve(p,ref)
  // The staged repair already checked this draft. Reserve its inputs before
  // scanning forks so neither a copied tool nor an older expectation returns.
  const edit=p.lastEdit
  const current=edit&&p.threads.find(t=>t.id===edit.thread)?.turns.findLast(t=>t.time===edit.time)
  if(current&&!current.undone){
    const project={threads:[{id:edit.thread,turns:[current]}]}
    for(const result of (current.tools??[]).slice(-32)){
      if(result.status==='done'&&['Examples','Try app'].includes(result.name))
        reserve(project,{thread:edit.thread,tool:result.id})
    }
  }
  const recent=p.threads.slice(0,32).flatMap(chat=>chat.turns.slice(-96).reverse()
    .filter(t=>!t.error&&!t.sample&&!t.undone&&(t.localCheck===true||repaired.test(t.prompt)))
    .map(turn=>({thread:chat.id,turn,time:turn.time??0})))
  recent.sort((a,b)=>b.time-a.time)
  let remaining=96
  for(const {thread,turn,time} of recent){
    for(const result of (turn.tools??[]).slice(-32).reverse()){
      if(result.status!=='done'||!['Examples','Try app'].includes(result.name)||
         typeof result.id!=='string'||seen.has(result.id))continue
      if(!remaining)break
      remaining--
      seen.add(result.id)
      const ref={thread,tool:result.id}
      // Avoid rescanning an entire chat for every turn already in hand.
      const check=resolveCheck({threads:[{id:thread,turns:[turn]}]},ref)
      if(!check)continue
      if(check.file){
        if(!check.explicit||!available.has(key(check.file)))continue
      }else if((check.entry??'index.html')!==entry)continue
      const pairs=assertions(check)
      for(const [input,expected] of pairs){
        const prior=latest.get(input)
        if(!prior)latest.set(input,{time,expected,tool:ref.tool})
        else if(prior.time===time&&prior.expected!==expected)prior.ambiguous=true
      }
      const paths=check.file?(check.linked?result.exampleFiles:[check.file]):result.trial.paths
      if(!Array.isArray(paths)||paths.length>112||!paths.some(s=>typeof s==='string'&&changed.has(key(s))))continue
      const label=((check.file?check.file+' · ':'')+check.prompt).replace(/\s+/g,' ').slice(0,140)
      candidates.push({pairs,item:{...ref,label,check}})
    }
    if(!remaining)break
  }
  // Keep the original validated batch intact. Never run just its convenient
  // subset or resolve conflicting expectations by arbitrary thread order.
  return candidates.filter(({pairs,item})=>pairs.every(([input])=>{
    const owner=latest.get(input)
    return !owner.ambiguous&&owner.tool===item.tool
  })).slice(0,3).map(c=>c.item)
}
