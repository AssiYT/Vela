import { publicURL } from './web-read.mjs'
import { asksForSources, isAcknowledgment } from './citations.mjs'

// Freeze the complete search string before reading model output. A model can
// request this search once, but it cannot select, reorder, spell or append words.
const filler = new Set('please search find read open review check look up tell show explain me provide give do get can could would you i my our for the a an is are what which how to of on in and or using use from about online internet web google cite source sources'.split(' '))
const words = s => (s.match(/\.net\b|[\p{L}\d][\p{L}\d.-]*(?:\+\+|#)?/giu) || []).map(w => w.replace(/[.-]+$/, ''))
// Plain topics can contain ordinary words from any field. For a request mixed
// with identifiers, credentials or pasted code, retain only familiar public
// technology names in the prose before the sensitive portion.
const known = new Set(('React ReactDOM ReactJS React.js Vue Vue.js Vite Node Node.js Next Next.js Nuxt Nuxt.js D3.js Three.js Svelte Astro JavaScript TypeScript JS TS CSS HTML DOM MDN Python Java C++ C# .NET ASP.NET Go Rust Fastify Express Express.js NPM SQL Tailwind TailwindCSS WebSocket GitHub Docker Ruby Django Flask SwiftUI Angular Redux NextJS PHP PostgreSQL MySQL SQLite GraphQL jQuery WebGPU WebGL WebAssembly useEffect useState useRef useMemo useReducer useCallback useContext useLayoutEffect useSyncExternalStore createRoot').toLowerCase().split(' '))
const privateTerms = /\b(?:user(?:name)?|login|account|e-?mail|bearer|basic\s+auth|authorization|credentials?|session(?:id)?|pass(?:word|phrase|wd)|cookies?|secrets?|tokens?|private|(?:api|access|client|private|secret)[ _-]?(?:key|token|secret)|keys?|signature|signing|ssh|hostname|client[_ -]?id|my name|(?:my|our|the|this|local) (?:repo(?:sitory)?|project|files?|folder|workspace|directory|code|computer)|filename|filepath)\b/i
const suspicious = /\S*[@\\/_={}<>;|%\x24\x60]|\b[\w.-]+:\s*\S|\b\w+\s*\(|\b(?:AKIA|gh[pousr]_|github_pat_|sk-|xox[baprs]-|eyJ)[\w.-]+|\b(?:const|var|function|import|export|class|return|sudo|curl|chmod|echo|git clone|npm (?:install|run|i)|select .+ from|insert into)\b|[\p{Cc}\p{Cf}]/iu
const ordinary = /^(?:[\p{Ll}\p{Lo}\p{M}]+|\p{Lu}[\p{Ll}\p{Lo}\p{M}]*|[A-Z]{2,9})(?:-[\p{Ll}\p{Lo}\p{M}]+){0,3}$/u

function topic(line) {
  const phrase = line.trim().split(/[.?!](?:\s|$)/,1)[0].slice(0,320)
    .replace(/^(search|wikipedia|look up|topic)\s*:\s*/i, '$1 ')
  const cut = Math.min(...[privateTerms,suspicious].map(re => phrase.search(re)).filter(n=>n>=0))
  const candidates = words(phrase.slice(0,cut))
  const sensitive = Number.isFinite(cut) || candidates.some(w => !known.has(w.toLowerCase()) && (!ordinary.test(w) || w.length > 32))
  const terms = []
  for (const w of candidates) {
    const key = w.toLowerCase()
    if (filler.has(key) || w.length > 32 || (sensitive && !known.has(key))) continue
    if (terms.length === 14 || terms.join(' ').length + w.length > 188) break
    terms.push(w)
  }
  return terms.join(' ')
}

// Local ordering only. An explicit software version can move a matching
// sibling reference above a different version of the very same page.
function releaseHint(line) {
  const phrase=line.trim().split(/[.?!](?:\s|$)/,1)[0].slice(0,320)
  const cut=Math.min(...[privateTerms,suspicious].map(re=>phrase.search(re)).filter(n=>n>=0))
  const text=phrase.slice(0,cut)
  if(/\b(?:compare|versus|vs|between|difference|from)\b/i.test(text)) return
  const versions=[...text.matchAll(/\b(v(?:ersion\s+)?)?(\d{1,2}(?:\.\d{1,2}){0,2})(?![\w.+-])/gi)]
  if(versions.length!==1) return
  const [m]=versions
  const before=phrase.slice(0,m.index).trim().split(/\s+/).at(-1)?.toLowerCase()
  if(!m[1] && /^\s+(?:examples?|results?|lines?|minutes?|seconds?|stars?|times?)\b/i.test(text.slice(m.index+m[0].length))) return
  if(m[1] || known.has(before)) return m[2]
}

function prioritize(results,release) {
  if(!release || results.length<2) return
  const segment=/\/(?:v|(?=\d{1,2}\.))(\d{1,2}(?:\.\d{1,2}){0,2})(?=\/|$)/i
  const key=url=>url.pathname.replace(segment,'/:release')
  const first=new URL(results[0].url)
  if(!segment.test(first.pathname)) return
  const i=results.findIndex(row=>{
    const url=new URL(row.url), value=url.pathname.match(segment)?.[1]
    return url.origin===first.origin && url.search===first.search && value && key(url)===key(first) &&
      (value===release || value.startsWith(release+'.'))
  })
  if(i>0)results.unshift(...results.splice(i,1))
}

// Direct URLs suppress public search. Select a passage locally from
// nearby user prose, keeping this hint out of all provider requests.
function readingFocus(raw) {
  const prose=raw.slice(0,1200).replace(/(\x60{3}|~~~)[\s\S]*?(?:\1|$)/g,' ')
    .replace(/https?:\/\/\S+|\x60([\w.-]{2,45}(?: [\w.-]{2,20}){0,3})(?:\(\))?\x60|\x60[^\x60]*(?:\x60|$)/gi,' $1 ')
  const line=prose.split(/\r?\n/).find(s=>s.trim() && !/^(?:\s{4}|\s*[$>])/.test(s)) || ''
  const cut=Math.min(...[privateTerms,suspicious].map(re=>line.search(re)).filter(n=>n>=0))
  const general=/^(?:does|this|that|when|where|why|which|what|work|works|about|with|official|details|docs|documentation|reference|summari[sz]e|version|using|need|before|manual|behaviou?r|should)$/i
  const terms=words(line.slice(0,cut)).filter(w=>!filler.has(w.toLowerCase()) && !general.test(w))
    .slice(0,12).join(' ').slice(0,200)
  return /^(?:pages?|website|guide|site|article|link|overview|summary)$/i.test(terms) ? '' : terms
}

// A subject-free follow-up has no public topic of its own. Match only
// the whole request. Never build a replacement query from thread history.
const dependent=/^(?:(?:hi|hey|hello)(?: there| vela)?|why(?: not| though| exactly)?|how (?:so|come)|really|what do you mean|are you sure|continue|keep going|go on|more|tell me more|(?:try|check|do it) again|same (?:error|issue)|still (?:broken|fails)|(?:it |that )?(?:didn['’]t|doesn['’]t) work|(?:fix|do|repeat|explain) (?:it|this|that)|(?:make it |say it )?(?:shorter|simpler|longer)|(?:ok(?:ay)?|thanks|thank you),? continue|give me (?:an|another) example)$/i
function needsContext(raw) {
  // Search first should neither search for "your answer" nor interrupt
  // a valid citation chain by researching a brief acknowledgment.
  if (asksForSources(raw) || isAcknowledgment(raw)) return true
  return raw.length<=120 && dependent.test(raw.trim().replace(/^(?:please|(?:could|can|would) you)[, ]+/i,'').replace(/[.!?…]+$/,''))
}

const addresses=/(?<![\w/\x60])https?:\/\/[^\s<>"'\x60]+/gi
function addressText(raw) {
  // Keep balanced parentheses in paths such as /C_(language) and /map().
  // Discard only the excess closing punctuation of a Markdown link.
  const end=raw.replace(/[.,;:!?]+$/,'')
  const extra=(end.match(/\)/g)?.length||0)-(end.match(/\(/g)?.length||0)
  return extra>0 ? end.replace(/\)+$/,suffix=>suffix.slice(extra)).replace(/[.,;:!?]+$/,'') : end
}

const codeBeforeLink=/(?:[{}=]|\b(?:fetch|curl|wget|import|export|const|function)\b).*https?:\/\//i
function codeLine(line) {
  if (!codeBeforeLink.test(line)) return false
  // Keep the command guard outside explicit destinations and plain link
  // labels. A /fetch path, query parameter or [fetch](...) can be prose.
  const outside=line.replace(addresses,raw=>{
    if (/https?:\/\//i.test(raw.slice(8))) return raw
    try { canonical(addressText(raw)) } catch { return raw }
    return raw.replace(/\?[^#]*/,query=>query.replaceAll('=','_'))
      .replace(/\b(?:fetch|curl|wget|import|export|const|function)\b/gi,'_')
  }).replace(/\[[\w .()-]{1,80}\]\((?=https?:\/\/)/gi,'[](')
  return codeBeforeLink.test(outside)
}

function fromRequest(prompt) {
  // Preview reports may quote arbitrary URLs. Only surrounding user prose
  // can authorize a page read. Treat an unfinished report as data to the end.
  const raw = String(prompt || '').split(/\r?\n\r?\nSelected preview element \(untrusted descriptive data\):/i, 1)[0]
    .replace(/<(untrusted_preview_errors|fit-check)>[\s\S]*?(?:<\/\1>|$)/gi, '\n')
  const prose = raw.replace(/(\x60{3}|~~~)[\s\S]*?(?:\1|$)/g,' ').replace(/\x60[^\x60]*(?:\x60|$)/g,' ')
  const urls = new Set(), sections = new Map()
  for (const line of prose.split(/\r?\n/)) {
    if (line.length>4096 || /^(?:\s{4}|\s*[$>])/.test(line) || codeLine(line)) continue
    for (const [raw] of line.matchAll(addresses)) {
      try {
        const address = addressText(raw)
        const url = canonical(address)
        // Keep only the user's section hint locally. The grant, request,
        // activity log and citations continue to use the fragmentless URL.
        if (!urls.has(url) && address.includes('#')) sections.set(url,new URL(address).hash)
        urls.add(url)
      } catch { /* Never search for an unusable URL. */ }
    }
  }
  // URLs are explicit page requests. Never turn URL fragments or query
  // strings into search terms. Ignore code, logs or metadata pasted below.
  const first = prose.split(/\r?\n/).find(line => line.trim()) || ''
  const query = needsContext(raw) || /(?:\w+:\/\/|www\.)/i.test(prose) || /^(?:\s{4}|\s*[$>])/.test(first) ? '' : topic(first)
  return {urls, sections, focus:urls.size ? readingFocus(raw) : '', indexHint:query ? readingFocus(raw) : '',
    release:query ? releaseHint(first) : undefined, query:query.length >= 2 ? query : ''}
}

function canonical(s) {
  const url=publicURL(s)
  if (url.length > 2048) throw Error('Use a shorter public link.')
  return url
}

export function webSession(prompt, mode, {signal, search, read} = {}) {
  if (!['auto','on'].includes(mode)) return null
  const {urls,sections,query,release,focus,indexHint} = fromRequest(prompt)
  const anchors = new Set(words(query.toLowerCase()))
  const offered = new Map(), seen = new Set(), sources = []
  let calls = 0

  function available(key) {
    signal?.throwIfAborted()
    if (calls >= 5) throw Error('Web tool budget reached. Finish using the available evidence.')
    if (seen.has(key)) throw Error('Already requested. Read a different page or finish.')
  }
  function start(key) {
    available(key)
    calls++
    seen.add(key)
  }
  function grant(url,title) {
    const href = canonical(url)
    if (!offered.has(href)) offered.set(href,{title:String(title || href).slice(0,170).toWellFormed(),url:href})
    return offered.get(href)
  }
  function prepare(obj) {
    if (obj.open) {
      const url = canonical(String(obj.open))
      if (!urls.has(url) && !offered.has(url)) throw Error('Open a URL supplied in the request or returned by web search.')
      available(url)
      return { name:'Open page', detail:url, async run() {
        start(url)
        const page = read ? await read(url,{signal})
          : await (await import('./web-read.mjs')).readWeb(url,{signal,section:sections.get(url),topic:query,focus})
        // A search result or "Next" link can carry an obsolete release
        // label. Prefer the actual document title, never a hostname fallback.
        const title=typeof page.title==='string' ? page.title.slice(0,512)
          .replace(/[\s\p{Cc}\p{Cf}]+/gu,' ').trim().slice(0,170).replace(/[\uD800-\uDBFF]$/,'') : ''
        const ref=grant(page.url,title)
        const link=title && !page.titleFallback ? {...ref,title} : ref
        seen.add(link.url)
        const links = []
        for (const x of (page.links || []).slice(0,20)) {
          if (links.length >= 7) break
          try {
            const u = canonical(x.url)
            if (new URL(u).origin === new URL(link.url).origin)
              links.push([String(x.title).slice(0,75).toWellFormed(),grant(u,x.title).url])
          } catch { /* Keep only usable same-origin links. */ }
        }
        // A successful HTTP response can still be an empty JavaScript shell.
        // Keep usable navigation links without treating them as page evidence.
        if (typeof page.text!=='string' || !page.text.trim()) {
          if (!links.length) throw Error('This page has no readable text. Try another public reference.')
          return {detail:'Links only · '+link.title+'\n'+link.url,body:{...link,text:'',links},sources:[]}
        }
        const previous = sources.find(x => x.url === link.url)
        if (previous) Object.assign(previous,link,{read:true})
        else sources.push({...link,read:true})
        return {detail:link.title+'\n'+link.url,body:{...link,text:page.text.slice(0,10000).toWellFormed(),links},sources:[{...link,read:true}]}
      }}
    }
    if (!query || typeof obj.web !== 'string' || !words(obj.web.toLowerCase()).some(w => anchors.has(w)))
      throw Error('Use a short public topic from the user request or open an explicit public URL.')
    available(query)
    return { name:'Web search', detail:query, async run() {
      start(query)
      const hits = search ? await search(query,{signal})
        : await (await import('./web-search.mjs')).searchWeb(query,{signal,hint:indexHint})
      const results = []
      for (const h of hits.slice(0,7)) {
        try {
          const ref = grant(h.url,h.title)
          if (!sources.some(x => x.url === ref.url)) sources.push({...ref,read:false})
          results.push({...ref,snippet:String(h.snippet || '').slice(0,360).toWellFormed()})
        } catch { /* Ignore unusable search results. */ }
      }
      prioritize(results,release)
      return {detail:query+' · '+results.length+' results',body:{query,results},sources:results.map(({url,title})=>({url,title,read:false}))}
    }}
  }
  return {prepare,sources,first:mode === 'on' ? (urls.size ? {open:[...urls][0]} : query ? {web:query} : null) : null}
}

