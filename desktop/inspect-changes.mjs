import {tryPage} from './try-page.mjs'

import {differences} from './compare-actions.mjs'

function scriptChanged(a,b){
  if(typeof a==='string'||typeof b==='string')return true
  const code=/\.(?:html?|m?[jt]s|[jt]sx)$/i
  return [...Object.keys(a.files),...Object.keys(b.files)].some(path=>code.test(path)&&a.files[path]!==b.files[path])
}

const result=(state,detail,checks=0)=>({state,detail,checks})
export async function inspectChanges({before,after,signal,lookForFix}){
  const started=Date.now()
  // Probe common normalization edits with case variants and whitespace.
  // Source only selects a fixed input family. No source text is executed here.
  const source=x=>typeof x==='string'?x:Object.values(x.files).join('\n')
  const a=source(before),b=source(after)
  const changed=re=>(a.match(re)?.length||0)!==(b.match(re)?.length||0)
  const cases=Number(changed(/\.(?:to(?:Locale)?(?:Upper|Lower)Case|localeCompare|normalize)\s*\(/g))+
    2*Number(changed(/\.(?:trim(?:Start|End)?|replaceAll)\s*\(/g))
  const history=[],labels=new Set()
  let original,extend=false
  const check=async(input,index,width=1040,extra=extend)=>{
    const source=typeof input==='string'?{files:{'index.html':input}}:input
    return tryPage(source.files,[],signal,{startup:true,probe:'compare',width,preview:source.preview,index,cases,extend:extra,timeoutMs:index===undefined?11000:3400})
  }
  async function pair(index,second=index){
    signal.throwIfAborted()
    const out=await Promise.all([check(before,index),check(after,second)])
    signal.throwIfAborted()
    if(out.some(r=>r?.skipped))return 'skipped'
    if(out[0]?.reason==='uncaught')return 'original'
    if(out[1]?.reason==='uncaught'&&out[0]?.samples)return 'crash'
    if(out.some(r=>!r?.samples))return 'unavailable'
    if(!original&&index===undefined)original=out[0].samples
    return differences(out[0].samples,out[1].samples)
  }
  // A candidate must reproduce the selected path after the change,
  // keep every previously comparable action, and cause no new alerts.
  async function recovered(candidate,change,probes){
    const agrees=(saved,trial,one)=>{
      if(!saved||!trial)return false
      const {probes:now}=differences(saved,trial)
      if(!now.length||now.some(p=>p.cause))return false
      return probes.filter(p=>one?p.i===change.i&&p.j<=change.j:true).every(p=>{
        const match=now.find(r=>r.i===(one?0:p.i)&&r.j===p.j)
        return match&&match.right.kind===p.right.kind&&match.right.id===p.right.id&&
          !match.right.error&&match.left.markers===match.right.markers
      })
    }
    const quick=await check(candidate,change.k)
    if(!agrees([original[change.i]],quick?.samples,true))return false
    const full=await check(candidate)
    if(!agrees(original,full?.samples,false))return false
    // Also check the same route at phone width, starting from clean storage.
    // The extra scenarios run only after the first pass found no clear
    // change. Preserve its matching paths as well.
    for(const baseline of history){
      const base=await check(candidate,undefined,1040,false)
      if(!base?.samples)return false
      const prior=differences(baseline.original,base.samples).probes
      if(prior.some(p=>p.cause)||!baseline.probes.every(p=>prior.some(q=>q.i===p.i&&q.j===p.j&&q.right.id===p.right.id)))return false
    }
    const [saved,trial]=await Promise.all([check(before,change.i,390),check(candidate,change.k,390)])
    if(!agrees(saved?.samples,trial?.samples,true))return false
    if(change.partner){
      const i=change.partner.i
      const [old,now]=await Promise.all([check(before,i,390),check(candidate,change.partner.k,390)])
      if(!old?.samples||!now?.samples)return false
      const pair=differences([old.samples[0],saved.samples[0]],[now.samples[0],trial.samples[0]])
      if(!pair.probes.some(p=>p.i===0&&p.right.id===change.partner.right.id)||pair.probes.some(p=>p.cause))return false
    }
    return true
  }
  let first=await pair()
  if(first==='crash'&&await pair(0)==='crash')return result('failed','The draft hit a startup error twice. The saved app opened.',1)
  if(typeof first==='string')return result('uncertain',first==='skipped'?'No eligible offline controls. Sensitive forms are skipped.':'I couldn’t compare both screens reliably.')
  const count=group=>{
    for(const p of group.probes)if(p.left.kind!==3||p.left.words||p.right.words||p.cause)labels.add(p.steps)
  }
  count(first)
  let broader=first.broader
  if(!first.probes.some(p=>p.cause)&&Date.now()-started<12000&&scriptChanged(before,after)){
    history.push({original,probes:first.probes})
    extend=true
    original=undefined
    const next=await pair()
    if(typeof next==='string')return result('uncertain','I couldn’t complete the extra control checks.',labels.size)
    first=next
    count(first)
    broader=broader||next.broader
  }
  const {probes}=first,checked=labels.size
  if(!checked)return result('uncertain','I couldn’t find the same controls on both screens.')
  const change=probes.find(p=>p.cause&&!p.partner)||probes.find(p=>p.cause)
  if(change){
    const repeat=change.partner?await pair():await pair(change.i,change.k)
    const evidence=repeat?.probes?.find(p=>p.j===change.j&&p.steps===change.steps&&p.cause===change.cause)
    if(!evidence||JSON.stringify(evidence.left)!==JSON.stringify(change.left)||JSON.stringify(evidence.right)!==JSON.stringify(change.right)||
        JSON.stringify(evidence.partner)!==JSON.stringify(change.partner))
      return result('uncertain','The same actions gave inconsistent results. Try these steps in Preview. '+change.steps+'.',checked)
    if(lookForFix)await lookForFix(candidate=>recovered(candidate,change,probes))
    return result('changed',change.steps+'. '+change.cause+' I saw this twice. Check whether you intended it.',checked)
  }
  if(broader)return result('uncertain','Some controls or words differed. The comparison couldn’t establish whether the behavior changed.',checked)
  return result('same','The responses I could compare matched at desktop width. Other paths may behave differently.',checked)
}

