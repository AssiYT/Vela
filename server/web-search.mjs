import { setTimeout as delay } from 'node:timers/promises'
import { parseFragment } from 'parse5'
import { publicGet, publicURL } from './web-read.mjs'

// Each document index is a fixed public URL. Match it locally so a query for
// an API such as useEffect can surface its reference even on a sparse web index.
const indexes = [
  [/\bnext\.?js\b/i, 'https://nextjs.org/docs/llms.txt', 'Next.js'],
  [/\bvite\b/i, 'https://vite.dev/llms.txt', 'Vite'],
  [/\breact(?:js)?\b/i, 'https://react.dev/llms.txt', 'React']
]
const browserTopic = /\b(?:mdn|css|html|dom|browser|javascript|js|web api|html5|fetch|canvas|svg|aria|indexeddb|websocket)\b/i
const filler = new Set('the for from with and how can you does what search find web please docs documentation official reference example examples use'.split(' '))
const words = text => Array.from(new Set(text.toLowerCase().match(/[\p{L}\d]{2,}/gu) || [])).filter(w => !filler.has(w))

function plain(value, limit) {
  if (typeof value !== 'string') return ''
  function collect(node) {
    if (node.nodeName === '#text') return node.value
    if (['script','style','template','noscript'].includes(node.nodeName)) return ''
    return node.childNodes?.map(collect).join('') || ''
  }
  return collect(parseFragment(value.slice(0, 1800))).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, limit)
}

function entries(rows) {
  const found = []
  for (const row of rows.slice(0, 600)) {
    try {
      if (typeof row?.url !== 'string') continue
      const url = new URL(publicURL(row.url))
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:utm_.*|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
      }
      const title = plain(row.title, 150), snippet = plain(row.snippet, 320)
      if (!title || !snippet || url.href.length > 2048 || /\b(?:404|access denied|page not found|captcha)\b/i.test(title)) continue
      const head = (title + ' ' + url.pathname).toLowerCase()
      const body = snippet.toLowerCase()
      found.push({head, body, hit:{url:url.href, title, snippet}})
    } catch { /* Skip unusable or private destinations without losing the rest. */ }
  }
  return found
}

function ranked(rows, terms) {
  const found = []
  for (const {head, body, hit} of rows) {
    const score = terms.reduce((n,w) => n + (head.includes(w) ? 2 : body.includes(w) ? 1 : 0), 0)
    if (score || !terms.length) found.push({score, hit})
  }
  return found.sort((a,b) => b.score - a.score).map(x => ({...x.hit}))
}

function indexLinks(text, index) {
  const [, base, provider] = index
  const rows = []
  let section = ''
  for (const line of text.split('\n')) {
    if (/^#{1,5} /.test(line)) section = line.slice(0, 320).replace(/^#+ /,'').trim()
    const m = line.match(/^- \[([^\]]{1,160})\]\(([^\s)]{1,1024})\)(?:: (.+))?/)
    if (!m) continue
    try {
      const u = new URL(m[2], base)
      if (u.origin !== new URL(base).origin) continue
      rows.push({ url:u.href, title:m[1], snippet:m[3] || [provider + ' documentation', section, m[1]].filter(Boolean).join(' · ') })
    } catch { /* Ignore incomplete index entries. */ }
  }
  return rows
}

// Only preprocessed links from the three fixed public indexes above. No
// queries, page bodies, private context, failed requests or DNS approvals.
const indexCache = new WeakMap()
let nextWebRequest = 0
export async function searchWeb(query, {signal, get = publicGet, hint} = {}) {
  signal?.throwIfAborted()
  if (typeof query !== 'string' || query.length > 200 || query.trim().length < 2) throw Error('Use 2–200 public search characters.')
  const topic = query.trim().replace(/^(?:please )?(?:search(?: the web)?|look up|find) (?:for )?/i, '').trim()
  const q = topic.replace(/^wikipedia(?:\s*:\s*|\s+)/i, '').trim()
  if (!q) throw Error('Enter a search topic.')
  const terms = words(q)
  let received = false
  const general = new AbortController()
  async function fetchHits(endpoint, decode, isWeb = false, keywords = terms) {
    const fixed = indexes.some(([,url]) => url === endpoint)
    const cached = fixed && indexCache.get(get)?.get(endpoint)
    if (cached && cached.until > performance.now()) {
      received = true
      return ranked(cached.rows, keywords)
    }
    const stop = AbortSignal.any([signal, AbortSignal.timeout(4200), isWeb && general.signal].filter(Boolean))
    try {
      // https://developer.mwmbl.org/ permits one anonymous request per second.
      if (isWeb && get === publicGet) {
        // Reserve only when dispatching. Cancelled waiting searches don't
        // push later requests out of their network deadline.
        while (nextWebRequest > performance.now())
          await delay(nextWebRequest - performance.now(), undefined, {signal:stop})
        stop.throwIfAborted()
        nextWebRequest = performance.now() + 1050
      }
      const {text,url} = await get(endpoint, {signal:stop, maxBytes:512 * 1024})
      stop.throwIfAborted()
      if (fixed && url && new URL(url).origin !== new URL(endpoint).origin) return []
      const rows = entries(decode(text))
      if (fixed && rows.length) {
        if (!indexCache.has(get)) indexCache.set(get, new Map())
        indexCache.get(get).set(endpoint, {rows, until:performance.now() + 600_000})
      }
      received = true
      return ranked(rows, keywords)
    } catch {
      signal?.throwIfAborted()
      return []
    }
  }
  const queryText = encodeURIComponent(q)
  const mdn = () => fetchHits('https://developer.mozilla.org/api/v1/search?locale=en-US&q=' + queryText, text =>
    JSON.parse(text).documents.filter(d => d?.mdn_url?.startsWith('/en-US/docs/')).map(d =>
      ({url:'https://developer.mozilla.org' + d.mdn_url, title:d.title, snippet:d.summary || d.highlight?.body?.[0]})))
  const wiki = () => fetchHits('https://en.wikipedia.org/w/rest.php/v1/search/page?limit=7&q=' + queryText, text =>
    JSON.parse(text).pages.filter(p => p?.key).map(p =>
      ({url:'https://en.wikipedia.org/wiki/' + encodeURIComponent(p.key), title:p.title, snippet:p.excerpt || p.description})))
  if (topic !== q) {
    const hits = await wiki()
    if (!received) throw Error('Wikipedia search is unavailable. Try a direct link.')
    return hits.slice(0, 7)
  }
  const index = indexes.find(([pattern]) => pattern.test(q)) || (/\buse[A-Z]\w+\b/.test(q) && indexes[2])
  const useMDN = !index && browserTopic.test(q)
  const keywords = index ? words(q.replace(index[0],'')) : terms.filter(t => t !== 'mdn')
  const official = index ? fetchHits(index[1], text => indexLinks(text,index), false, keywords)
    : useMDN ? mdn() : Promise.resolve([])
  // Give general search time to supplement a strong official match. A weak
  // or empty index result must still wait for the full search deadline.
  let grace
  const [docs, web] = await Promise.all([
    official.then(rows => {
      const strong = keywords.length && rows.slice(0,2).some(row => {
        const title = words(row.title)
        return title.length && (title.every(w => keywords.includes(w)) || keywords.every(w => title.includes(w)))
      })
      if (strong && !signal?.aborted) grace = setTimeout(() => general.abort(), 550)
      return rows
    }),
    fetchHits('https://api.mwmbl.org/api/v2/search/?q=' + queryText, text =>
      JSON.parse(text).results.map(row => ({url:row?.url, title:row?.title, snippet:row?.content})), true)
  ]).finally(() => clearTimeout(grace))
  signal?.throwIfAborted()
  // A version or inline identifier can reduce a public query to the
  // framework alone. Match an exact API title locally in that case.
  if (index && !keywords.length && hint) {
    const wanted=new Set(words(hint).filter(w=>w.length>=4 && !terms.includes(w) && /\p{L}/u.test(w)))
    let best=0, selected=0
    for (const [i,row] of docs.entries()) {
      const title=words(row.title)
      if (title.length>best && title.every(w=>wanted.has(w))) { best=title.length; selected=i }
    }
    if (selected) docs.unshift(...docs.splice(selected,1))
  }
  const hits = new Map()
  for (const hit of [...docs.slice(0,2), ...web, ...docs.slice(2)]) {
    if (!hits.has(hit.url)) hits.set(hit.url, hit)
    if (hits.size === 7) break
  }
  if (hits.size) return [...hits.values()]
  const fallback = await wiki()
  if (!received) throw Error('Public search providers are unavailable. Try a direct documentation URL.')
  return fallback.slice(0, 7)
}
