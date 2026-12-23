import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import os from 'node:os'
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib'
import { Transform, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { parse, defaultTreeAdapter } from 'parse5'

const MiB = 1024 * 1024
const reserved = new BlockList()
// Exclude IPv4 special-purpose ranges and cloud infrastructure addresses.
for (const cidr of [
  '0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '168.63.129.16/32','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.31.196.0/24',
  '192.52.193.0/24','192.88.99.0/24','192.168.0.0/16','192.175.48.0/24',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3',
  '2001::/23','2001:db8::/32','2002::/16','2620:4f:8000::/48','3fff::/20'
]) {
  const [addr, bits] = cidr.split('/')
  reserved.addSubnet(addr, Number(bits), isIP(addr) === 6 ? 'ipv6' : 'ipv4')
}
const global6 = new BlockList()
global6.addSubnet('2000::', 3, 'ipv6')
function publicIP(addr) {
  if (isIP(addr) === 4) return !reserved.check(addr, 'ipv4')
  // Only global unicast. This also excludes mapped IPv4, NAT64 and scoped addresses.
  return isIP(addr) === 6 && !addr.includes('%') && global6.check(addr, 'ipv6') && !reserved.check(addr, 'ipv6')
}

const blocked = () => Error('Only public HTTP and HTTPS pages on their default ports are allowed.')
const hostOf = url => url.hostname.replace(/^\[|\]$/g, '')
// Check decoded parameter names at every URL boundary, including redirects.
// Match credential fields without rejecting ordinary author or tokenizer filters.
function credentialField(name) {
  const key=name.split(':',1)[0].toLowerCase().replace(/[\s._[\]-]/g,'')
  return /(?:token|secret|password|passwd|signature|(?:api|auth|access|private|session|subscription)key(?:id)?)$/.test(key) ||
    /^(?:auth|authorization|bearer|jwt|key|pwd|sig|sessionid|x(?:amz|goog)credential)$/.test(key)
}
function destination(raw, base) {
  const input = String(raw)
  if (input.length > 4096 || /[\\\p{Cc}]/u.test(input) || (!base && !/^https?:\/\//i.test(input))) throw blocked()
  let url
  try { url = new URL(input, base) } catch { throw blocked() }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 4096) throw blocked()
  for (const name of url.searchParams.keys()) if (credentialField(name)) throw blocked()
  url.hash = ''
  url.hostname = url.hostname.replace(/\.$/, '')
  const host = hostOf(url)
  if (isIP(host)) {
    if (!publicIP(host)) throw blocked()
  } else if (host.length > 253 || !host.includes('.') ||
    host.split('.').some(s => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)) ||
    /\.(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|onion|invalid|test|example)$/i.test(host)) {
    throw blocked()
  }
  return url
}

// For displaying candidate links only. Every actual request also validates DNS.
export const publicURL = raw => destination(raw).href

async function addressFor(host, signal) {
  const local = new BlockList()
  for (const nic of Object.values(os.networkInterfaces()).flat()) {
    if (nic && publicIP(nic.address)) local.addAddress(nic.address, isIP(nic.address) === 6 ? 'ipv6' : 'ipv4')
  }
  const allowed = ip => publicIP(ip) && !local.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')
  if (isIP(host)) {
    if (!allowed(host)) throw blocked()
    return host
  }
  // A trailing dot avoids trying the machine's private DNS search suffixes.
  const { promise, reject } = Promise.withResolvers()
  const abort = () => reject(signal.reason)
  signal.addEventListener('abort', abort, {once:true})
  try {
    const records = await Promise.race([dns.lookup(host + '.', {all:true}), promise])
    if (!records.length || records.some(r => !allowed(r.address))) throw blocked()
    return (records.find(r => isIP(r.address) === 4) || records[0]).address
  } finally { signal.removeEventListener('abort', abort) }
}

function requestHeaders(headers) {
  const allowed = { accept:'text/html, text/plain, application/json, application/xml, */*;q=0.1',
    'user-agent':'Vela/1.0 (public document reader)', 'accept-encoding':'gzip, deflate, br' }
  for (const [k,v] of Object.entries(headers || {})) {
    if (!/^(?:accept|accept-language|user-agent)$/i.test(k) || typeof v !== 'string' || v.length > 512 || /[^\x20-\x7e]/.test(v))
      throw Error('Unsupported web request header.')
    allowed[k.toLowerCase()] = v
  }
  return allowed
}

async function body(response, limit, signal) {
  const large = () => Error('Web response exceeds the size limit.')
  if (Number(response.headers['content-length']) > limit) throw large()
  const encoding = response.headers['content-encoding']?.toLowerCase() || 'identity'
  const decoder = new Map([['gzip', createGunzip], ['deflate',createInflate], ['br',createBrotliDecompress]]).get(encoding)
  if (!decoder && encoding !== 'identity') throw Error('Unsupported response compression.')
  let wire = 0, decoded = 0
  const chunks = []
  const counter = new Transform({ transform(chunk, _, next) {
    wire += chunk.length
    next(wire > limit ? large() : null, chunk)
  }})
  const sink = new Writable({ write(chunk, _, next) {
    decoded += chunk.length
    if (decoded > limit) return next(large())
    chunks.push(chunk)
    next()
  }})
  await pipeline([response, counter, ...(decoder ? [decoder()] : []), sink], {signal})
  const charset = /charset\s*=\s*["']?([\w.-]+)/i.exec(response.headers['content-type'])?.[1] || 'utf-8'
  let text
  try { text = new TextDecoder(charset).decode(Buffer.concat(chunks)) }
  catch { text = Buffer.concat(chunks).toString('utf8') }
  if (text.includes('\0')) throw Error('Expected a text document.')
  return text
}

export async function publicGet(input, {signal, headers, maxBytes = 2 * MiB} = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw Error('Invalid web response size limit.')
  const limit = Math.min(maxBytes, 4 * MiB)
  const deadline = AbortSignal.timeout(12_000)
  const stop = signal ? AbortSignal.any([deadline, signal]) : deadline
  const fields = requestHeaders(headers)
  let url = destination(input)
  for (let hop=0; hop<=4; hop++) {
    stop.throwIfAborted()
    const host = hostOf(url)
    const ip = await addressFor(host, stop)
    stop.throwIfAborted()
    const tls = url.protocol === 'https:'
    // Connect directly to the vetted address. Preserve Host, certificate name and SNI.
    const res = await new Promise((ok, no) => {
      const req = (tls ? https : http).get({
        agent:false, hostname:ip, family:isIP(ip), port:tls ? 443 : 80, method:'GET',
        path:url.pathname + url.search, headers:{...fields,host:url.host},
        ...(tls ? {servername:isIP(host) ? '' : host,rejectUnauthorized:true} : {}),
        maxHeaderSize:32768, signal:stop
      },ok)
      req.once('error',no)
      req.once('upgrade', (_res, socket) => { socket.destroy(); no(Error('Web protocol upgrade blocked.')) })
    })
    try {
      if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) {
        url = destination(res.headers.location, url)
        continue
      }
      if (res.statusCode < 200 || res.statusCode >= 300) throw Error('Web server returned HTTP ' + res.statusCode)
      const type = (res.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      if (!/^(?:text\/[\w.+-]+|application\/(?:javascript|(?:[\w.-]+\+)?(?:json|xml)))$/.test(type)) throw Error('Expected a web page or text document.')
      return {url:url.href, type, text:await body(res, limit, stop)}
    } finally { res.destroy() }
  }
  throw Error('Too many web redirects.')
}

const attr = (node,key) => node.attrs?.find(a => a.name === key)?.value
const omit = new Set(['script','style','template','noscript','svg','iframe','object','canvas','audio','video','nav','footer','aside'])
const block = new Set(['h1','h2','h3','h4','h5','h6','p','li','pre','blockquote','div','section','tr','dt','dd','br'])
const hidden = node => omit.has(node.tagName) || attr(node,'hidden') !== undefined || attr(node,'aria-hidden') === 'true'

// Walk the parsed tree without evaluating scripts, styles, embedded media, or requests.
function visible(root, max, collect, start) {
  const stack = [{node:root, pre:false}], chunks = []
  let length = 0, skip = !!start
  const add = text => {
    const piece = text.slice(0, Math.max(0, max * 2 - length))
    if (piece) { length += piece.length; chunks.push(piece) }
  }
  while (stack.length && length < max * 2) {
    const item = stack.pop()
    if (!item) { if (!skip) add('\n'); continue }
    const node = item.node
    if (node === start) skip = false
    if (node.nodeName === '#text') {
      if (!skip) add(item.pre ? node.value : node.value.replace(/\s+/g,' '))
      continue
    }
    if (node.tagName === 'head' || hidden(node)) continue
    if (!skip) {
      if (block.has(node.tagName)) { add('\n'); stack.push(null) }
      if (node.tagName === 'td' || node.tagName === 'th') add(' ')
      // Some syntax highlighters rely on CSS for line breaks between spans.
      if (item.pre && node.tagName === 'span' &&
          (attr(node,'data-line') !== undefined || /(?:^|\s)(?:line|token-line|code-line)(?:\s|$)/.test(attr(node,'class') || '')) &&
          length && !chunks.at(-1)?.endsWith('\n')) add('\n')
      if (node.tagName === 'a' && length < 40000) collect?.(node)
    }
    const pre = item.pre || node.tagName === 'pre'
    for (let i=(node.childNodes?.length || 0)-1; i>=0; i--) stack.push({node:node.childNodes[i], pre})
  }
  return chunks.join('').split('\n').map(line => line.trimEnd()).join('\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,max)
}

// The agent may only see the first few thousand bytes. Prioritize a specific
// passage locally without enlarging its prompt, issuing extra requests or
// expanding the set of outbound links. Never synthesize text from the hint.
const scanLimit = 160000
function excerpt(text, topic, local) {
  const head = text.slice(0,20000)
  if (!topic || text.length <= 2400) return head
  const pattern = local ? /[\p{L}\d]{3,}(?:\.[\p{L}\d]{2,})*/gu : /[\p{L}\p{N}]{3,}/gu
  const terms = [...new Set(topic.slice(0,200).toLowerCase().match(pattern))].slice(0,14)
  if (!terms.length) return head
  const windows = [], counts = terms.map(()=>0)
  for (let at=0; at<text.length; at+=384) {
    const chunk = text.slice(at,at+768).toLowerCase()
    const matches = []
    for (let i=0; i<terms.length; i++) {
      if (chunk.includes(terms[i])) { matches.push(i); counts[i]++ }
    }
    windows.push(matches)
  }
  // Rare terms distinguish a requested option from a framework name that
  // appears on every screen. Public queries keep the first matching window.
  const scores = []
  let best = 0, offset = 0
  for (const [i,matches] of windows.entries()) {
    const score = matches.reduce((n,j)=>n+1/Math.sqrt(counts[j]),0)
    if (local) scores.push(score)
    if (score > best) { best = score; offset = i*384 }
  }
  // An index entry can tie the reference itself. Keep both the first
  // and last strong mentions rather than silently dropping the latter.
  if (local && best>0 && text.length>7500) {
    const peaks=[]
    for (const [i,matches] of windows.entries()) {
      if (scores[i]<best*.85) continue
      const at=i*384, chunk=text.slice(at,at+768).toLowerCase()
      const pos=at+Math.min(...matches.map(j=>chunk.indexOf(terms[j])))
      if (!peaks.length || pos-peaks.at(-1)>3800) peaks.push(pos)
    }
    // Earlier pages keep only a short prefix after context compaction.
    // Lead with the reference when the other mention is a contents list.
    if (peaks.length===2 && peaks[0]<1250 &&
        /(?:^|\n)\s*(?:#{1,4} +)?(?:table of contents|on this page|contents|index)\s*(?::|\n)/i.test(text.slice(0,peaks[0]))) peaks.reverse()
    if (peaks.length>2) peaks.splice(1,peaks.length-2)
    const span=peaks.length===1 ? 7100 : 3600
    return peaks.map(pos=>{
      let from=Math.max(0,pos-190),to=Math.min(text.length,pos+span)
      if (/[\uDC00-\uDFFF]/.test(text[from])) from--
      if (/[\uDC00-\uDFFF]/.test(text[to])) to--
      return (from?'…\n':'')+text.slice(from,to).trim()+(to<text.length?'\n…':'')
    }).join('\n')
  }
  if (offset < 1152) return head
  const from = Math.max(offset-240, text.lastIndexOf('\n',offset)+1)
  const passage = text.slice(from,from+7000).trim()
  return ('…\n'+passage+'\n…\n'+text.slice(0,Math.min(from,2000)).trim()).slice(0,20000)
}

function fragment(raw) {
  if (!raw || raw.length > 512) return ''
  try {
    const id = decodeURIComponent(raw.replace(/^#/,''))
    return /^[\p{L}\p{M}\p{N}_.:-]{1,160}$/u.test(id) ? id : ''
  } catch { return '' }
}

function extract(page, section, topic, focus) {
  const {url, type, text} = page
  const fallback = new URL(url).hostname
  const links = [], seen = new Set()
  if (type !== 'text/html' && type !== 'application/xhtml+xml') {
    const content = text.trim().slice(0,scanLimit)
    const markdown=/^text\/(?:x-)?markdown$/.test(type) || /\.(?:md|markdown)$/i.test(new URL(url).pathname)
    const title=markdown && content.match(/^#[ \t]+([^\r\n]{1,220})/)?.[1].trim()
    return {url, title:title || fallback, titleFallback:!title, text:excerpt(content,section || topic || focus,!section && !!focus), links}
  }

  const deadline = performance.now() + 750
  let total = 0
  const doc = parse(text, {treeAdapter:{...defaultTreeAdapter, createElement(...args) {
    if (++total > 50000 || performance.now() > deadline) throw Error('Page too complex to read.')
    return defaultTreeAdapter.createElement(...args)
  }}})
  let main, article, heading, title, base, target
  const stack = [doc]
  while (stack.length) {
    const node = stack.pop()
    if (hidden(node)) continue
    if (section && !target && (attr(node,'id')===section || (node.tagName==='a' && attr(node,'name')===section))) target = node
    if (node.tagName === 'title') title ??= visible(node,220)
    if (node.tagName === 'h1') heading ??= visible(node,220)
    if (node.tagName === 'main' || attr(node,'role') === 'main') main ??= node
    if (node.tagName === 'article') article ??= node
    if (node.tagName === 'base' && attr(node,'href')) {
      try { base ??= destination(attr(node,'href'),url) } catch { /* Ignore unusable bases. */ }
    }
    for (let i=(node.childNodes?.length || 0)-1; i>=0; i--) stack.push(node.childNodes[i])
  }
  const root = main || article || doc
  const content = visible(root, topic || focus ? scanLimit : 20000, node => {
    const href = attr(node,'href')?.trim()
    if (links.length >= 24 || !href || href.startsWith('#')) return
    let target
    try { target = destination(href, base || url).href } catch { return }
    if (seen.has(target) || target === url || target.length > 1500) return
    const label = visible(node,140) || attr(node,'aria-label')?.slice(0,140)
    if (label) { links.push({url:target, title:label}); seen.add(target) }
  })
  const selected = target && visible(root,20000,undefined,target)
  return {url, title:title || heading || fallback, titleFallback:!title && !heading, text:selected || excerpt(content,topic || focus,!!focus), links}
}

export async function readWeb(url, {signal, section, topic, focus} = {}) {
  const page = await publicGet(url, {signal})
  signal?.throwIfAborted()
  return extract(page, fragment(section || new URL(url).hash), topic, focus)
}
