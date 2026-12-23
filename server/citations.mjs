import {publicURL} from './web-read.mjs'

// Only complete, subject-free requests qualify. A new search, an edit,
// a quote, or a request to verify a claim still needs the ordinary route.
const normalized = text => typeof text === 'string' && text.length <= 180 ?
  text.trim().toLowerCase().replaceAll('’',"'").replace(/\s+/g,' ').replace(/[.!?…]+$/,'') : ''
const thanks = /^(?:thanks(?: a lot| so much)?|thank you(?: so much)?|ok(?:ay)?|got it|i see|makes sense)(?:,? (?:thanks|thank you))?$/
export const isAcknowledgment = text => thanks.test(normalized(text))
const list = /^(?:(?:show|send|give|provide|share|list)(?: me)? )?(?:(?:the|your|a|those) )?(?:(?:source|reference|citation)s?(?: links?)?|links?|urls?)(?: for (?:it|that|this|your (?:last )?(?:answer|reply)))?(?: again)?$/
const cite = /^cite (?:it|this|that|(?:(?:the|your) )?(?:source|reference)s?)$/
const origin = /^(?:(?:what|which) (?:sources?|references?|pages?|links?|websites?) did you (?:use|read|consult|check)|(?:what is|what's|what are) (?:the|your) sources?|which source says (?:that|this)|where did you (?:get|find|read) (?:this|that|it|that information)(?: from)?|where is (?:this|that) from)$/
export function asksForSources(text) {
  const q = normalized(text).replace(/^(?:thanks|thank you|ok|okay)[,!. ]+/, '')
    .replace(/^(?:(?:please|(?:can|could|would) you)[, ]+){1,2}/,'').replace(/,? please$/,'')
  return list.test(q) || cite.test(q) || origin.test(q)
}

function receiptURL(url) {
  if(typeof url!=='string' || url.length>2048) return
  try { return publicURL(url) } catch { return }
}

// Older versions may have stored signed URLs. Redact activity on the
// renderer boundary without editing prompts, replies or the saved profile.
const visibleTools=new WeakMap()
const privateLink=text=>typeof text==='string' && (text.match(/https?:\/\/[^\s<>]+/gi)||[]).some(url=>!receiptURL(url))
export function activityTool(tool) {
  if(tool?.name!=='Open page' && tool?.name!=='Web search') return tool
  if(visibleTools.has(tool)) return visibleTools.get(tool)
  const rows=Array.isArray(tool.sources)?tool.sources:[]
  const sources=rows.filter(s=>receiptURL(s?.url)).map(s=>privateLink(s.title)?{...s,title:s.url}:s)
  const valid=(!tool.sources||tool.sources===rows) && sources.length===rows.length && sources.every((s,i)=>s===rows[i])
  const safe=valid && !privateLink(tool.detail) ? tool :
    {...tool,detail:'Private or unsupported link omitted.',sources}
  visibleTools.set(tool,safe)
  return safe
}

function activityTurn(turn) {
  if(!Array.isArray(turn?.tools)) return turn
  let tools
  for(let i=0;i<turn.tools.length;i++){
    const safe=activityTool(turn.tools[i])
    if(safe!==turn.tools[i]) (tools??=turn.tools.slice())[i]=safe
  }
  return tools ? {...turn,tools} : turn
}

export const activityHistory=threads=>threads.map(thread=>Array.isArray(thread?.turns)
  ? {...thread,turns:thread.turns.map(activityTurn)} : thread)

export function handleSourceFollowup(prompt, thread) {
  if (!asksForSources(prompt) || !Array.isArray(thread?.turns)) return null
  let acknowledged=false
  for (const turn of thread.turns.slice(-4).reverse()) {
    if (!turn || turn.sample || turn.error || turn.undone || typeof turn.answer !== 'string' || !turn.answer.trim()) return null
    const tools = turn.tools ?? []
    if (!Array.isArray(tools)) return null
    if (!turn.touched?.length && !tools.length && turn.route==='citation' && asksForSources(turn.prompt)) continue
    if (!acknowledged && isAcknowledgment(turn.prompt) && !turn.touched?.length &&
        tools.every(t=>t?.name==='Read'||t?.name==='Recall')) {
      acknowledged=true
      continue
    }

    // Use completed read receipts only. Text, titles, prior links and search
    // snippets cannot provide provenance. Re-check URL syntax without DNS.
    const links = new Set()
    for (const tool of tools) {
      if (tool?.name!=='Open page' || tool.status!=='done' || !Array.isArray(tool.sources)) continue
      for (const source of tool.sources) {
        const url=source?.read===true && receiptURL(source.url)
        if (url) links.add(url)
        if (links.size===5) break
      }
      if (links.size===5) break
    }
    if (!links.size) return null
    // Autolinks display the checked destination without untrusted titles.
    const intro = links.size===1 ? 'I read this page for that reply.' : 'I read these pages for that reply.'
    return intro+'\n\n'+[...links].map(url=>'- <'+url+'>').join('\n')
  }
  return null
}
