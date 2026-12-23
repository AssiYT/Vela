// Preview descriptors and source are untrusted. Never turn a selector into
// executable JS, a regular expression, or a filename.
import { previewOrigin, jsxOffset } from './preview-source.mjs'

const clean = s => typeof s === 'string' ? s.slice(0,115).replace(/[<>\p{Cc}\p{Cf}]/gu,'').trim().toWellFormed() : ''
const plain = s => s.replace(/[\p{Cc}\p{Cf}\s]+/gu,' ').trim()
const entities = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'",nbsp:' '}
const label = s => plain(s.replace(/&([a-z]+|#39);/g,(raw,key)=>entities[key] ?? raw)).toLowerCase()
const styles = /\.(?:css|scss|less|sass)$/i
const source = /\.(?:html?|[cm]?[jt]sx?|vue|svelte|astro|css|scss|less|sass)$/i
const skip = /[\\:\p{Cc}\p{Cf}]|(?:^|\/)(?:[\/.]|(?:private|appdata|vendor|dist|build|node_modules|__tests__|fixtures)\/)|\.(?:min|spec|test|stories|d)\./iu

// Pass cached preview paths with any index candidates first to avoid a scan.
function candidates(w, extra, pick) {
  const cached = Array.isArray(extra) && extra.length
  const paths = cached ? extra : w.list()
  const words = [pick.id,...pick.classes,pick.text,...pick.parent].join(' ').toLowerCase().match(/[\p{L}\d]{3,}/gu) || []
  const ranked = []
  for (const [i,path] of [...new Set(paths.slice(0,2048))].entries()) {
    if (typeof path !== 'string' || path.length>1024 || !source.test(path) || skip.test(path)) continue
    const name=path.split('/').at(-1).toLowerCase()
    const score=(cached && i<6 ? 4 : 0) + (words.some(w=>name.includes(w)) ? 5 : 0)
      + (/^(?:app|main|index|page|styles?|globals?)\./.test(name) ? 3 : 0)
      + (styles.test(name) || /\.(?:html?|[jt]sx)$/.test(name) ? 1 : 0)
    ranked.push({path,score})
  }
  return ranked.sort((a,b)=>b.score-a.score).slice(0,24)
}

function attributes(raw) {
  const attrs=Object.create(null)
  for (const [,name,d,s,t,bare] of raw.matchAll(/\s([\w:-]+)\s*=\s*(?:\{\s*)?(?:"([^"]*)"|'([^']*)'|`([^`]*)`|([^\s"'`<>}]+))/g)) {
    attrs[name.toLowerCase()]=d ?? s ?? t ?? bare
  }
  return attrs
}

const voidTag = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/
const classNames = attrs => (attrs.classname || attrs.class || '').split(/\s+/).filter(Boolean)

// Account for quoted '>' and JSX callbacks in multiline opening tags.
function tagEnd(body, start) {
  let quote='',braces=0
  for (let i=start;i<body.length && i<start+2048;i++) {
    const c=body[i]
    if (quote) {
      if (c==='\\') i++
      else if (c===quote) quote=''
    } else if (c==='"' || c==="'" || c==='`') quote=c
    else if (c==='{') braces++
    else if (c==='}' && braces) braces--
    else if (!braces && c==='<') break
    else if (!braces && c==='>') return i+1
  }
  return -1
}

function markup(body, pick, add) {
  const tags=/<(\/?)([a-z][\w:.-]*)(?=[\s/>])/ig
  const stack=[]
  let m,remaining=8192
  while (remaining-- && (m=tags.exec(body))) {
    const tag=m[2].toLowerCase()
    if (m[1]) {
      const pos=stack.findLastIndex(p=>p.tag===tag)
      if (pos>=0) stack.length=pos
      continue
    }
    const end=tagEnd(body,tags.lastIndex)
    if (end<0) continue
    tags.lastIndex=end
    const raw=body.slice(m.index,end)
    const parent=stack.at(-1)
    if (!voidTag.test(tag) && !raw.endsWith('/>') && stack.length<48) stack.push({tag,raw})
    if (tag!==pick.tag && !/^[A-Z]/.test(m[2])) continue
    const attrs=attributes(raw)
    if (pick.id && attrs.id && attrs.id!==pick.id) continue
    const id=!!pick.id && attrs.id===pick.id
    const names=classNames(attrs)
    const classes=pick.classes.filter(c=>names.includes(c))
    for (const name of names) {
      const local=name.match(/^(?:styles?|css)\.([\w-]+)$/)?.[1]
      if (local && pick.classes.some(c=>('_'+c+'_').includes('_'+local+'_'))) classes.push(local)
    }
    const inner=voidTag.test(tag) || raw.endsWith('/>') ? '' : body.slice(end,end+800).split('</'+m[2]+'>',1)[0]
    const text=inner.replace(/<[^<>]*>/g,'').replace(/\{\s*["']([^"']*)["']\s*\}/g,'$1')
    const visible=label(attrs['aria-label'] || attrs.placeholder || text)
    const match=!!pick.text && visible===pick.text
    if (!id && !match && (!classes.length || pick.id || (pick.text && visible && !visible.includes('{')))) continue
    const owner=attributes(parent?.raw || '')
    const near=pick.parent.some(c=>owner.id===c || classNames(owner).includes(c))
    const reasons=[id && 'id',match && 'label',classes.length && 'class',near && 'container'].filter(Boolean)
    const score=(id?150:0)+(match?45:0)+classes.length*15+(near?12:0)+(tag===pick.tag?8:0)
    add(m.index,score,raw+(match && !attrs['aria-label'] && !attrs.placeholder && !inner.includes('<') ? inner : ''),reasons.join(' + '),
      {attrs,classes,parentTag:parent?.tag})
  }
}

function rules(body,pick,best,add) {
  const names=new Set([...pick.classes,...(best?.classes || [])])
  let remaining=8192
  for (const block of body.matchAll(/[^{};]+[{};]?/g)) {
    if (!block[0].endsWith('{') || block[0].length>2048) continue
    const head=block[0].slice(0,-1)
    if (head.trimStart().startsWith('@')) continue
    for (const part of head.matchAll(/[^,]+/g)) {
      if (!remaining--) return
      const selector=part[0].trim()
      if (!selector) continue
      const components=selector.replace(/\[[^\[\]]*\]/g,'').split(/[\s>+~]+/)
      const target=components.pop().split(/(?<!\\):/)[0]
      const tag=target.match(/^[\w-]+/)?.[0]
      if (tag && tag!==pick.tag) continue
      const id=target.match(/#([\w-]+)/)?.[1]
      if (id && id!==pick.id || !best && pick.id && !id) continue
      const classes=[...target.matchAll(/\.((?:[\p{L}\p{N}_-]|\\.)+)/gu)].map(m=>m[1].replaceAll('\\',''))
      if (classes.some(c=>!names.has(c))) continue
      const parent=components.at(-1)
      const near=parent && (parent===best?.parentTag || pick.parent.some(c=>parent==='.'+c || parent==='#'+c))
      const attrs=[...selector.matchAll(/\[([\w-]+)(?:\s*=\s*["']?([^\]"']+)["']?)?\]/g)]
      if (attrs.some(([,name,value])=>value && best?.attrs[name]!=null && best.attrs[name]!==value)) continue
      const data=attrs.some(([,name])=>best?.attrs[name]!=null)
      const plainTag=best && !pick.id && !pick.classes.length && selector===pick.tag
      if (!id && !classes.length && !data && !(tag && near) && !plainTag) continue
      const start=block.index+part.index+part[0].indexOf(selector)
      const next=block.index+block[0].length
      const declarations=body.slice(next,next+400).split('}',1)[0]
      const size=pick.size.some((n,i)=>n && declarations.replace(/\s/g,'').includes((i?'height:':'width:')+n+'px'))
      const score=(id?100:0)+classes.length*20+(data?35:0)+(near?12:0)+(size?6:0)
        - (selector.includes(':')?5:0) - (parent && !near?8:0)
      const first=declarations.split(';',1)[0]
      add(start,score,body.slice(start,next+first.length+(first.length<400 ? 1 : 0)),
        'CSS '+(id?'id':data?'attribute':classes.length?'class':near?'container':'tag')+(size?' + size':''))
    }
  }
}

export function locate(w, picked, extraPaths=[]) {
  const selector=clean(picked?.selector)
  const m=selector.match(/^([a-z][\w-]*)(?:#([^.#\s]+))?((?:\.[^.#\s]+)*)$/i)
  if (!m) return []
  const pick={tag:m[1].toLowerCase(),id:m[2],classes:m[3].split('.').slice(1,4),
    text:label(clean(picked.text)),parent:clean(picked.container).split(/\s+/).filter(Boolean),
    size:clean(picked.size).match(/^(\d+)\s*×\s*(\d+)$/)?.slice(1) || []}
  const hint=picked?.source
  const exact=typeof hint?.file==='string' && !skip.test(hint.file) && previewOrigin(w,hint,pick.tag)
  if (!exact && !pick.id && !pick.classes.length && !pick.text) return []
  const hits=[],sheets=[]
  let budget=1024*1024,best
  if (exact) {
    const {point,body}=exact
    const after=jsxOffset(body,point)
    const start=after-pick.tag.length-1
    const end=tagEnd(body,after)
    const raw=body.slice(start,end>0?end:start+170)
    const value={...point,reason:'Rendered JSX',excerpt:plain(raw).slice(0,170).toWellFormed()}
    best={value,score:Infinity,origin:{attrs:attributes(raw),classes:pick.classes}}
  }
  for (const {path} of candidates(w,extraPaths,pick)) {
    if (budget<=0) break
    let raw
    if (exact && !styles.test(path) && !/\.html?$/i.test(path)) continue
    try { raw=w.inspect ? w.inspect(path) : w.read(path) } catch { continue }
    if (typeof raw!=='string') continue
    budget-=Buffer.byteLength(raw)
    const body=raw.replace(/<!--[\s\S]*?(?:-->|$)|\/\*[\s\S]*?(?:\*\/|$)/g,s=>s.replace(/[^\n]/g,' '))
    // Keep only the best opening tag and four distinct CSS lines, even in a
    // generated stylesheet containing many thousands of copies of a rule.
    let offset=0,line=1
    const add=(start,score,excerpt,reason,origin)=>{
      if (origin && best?.score>=score || !origin && hits.length===4 && hits.at(-1).score>=score) return
      if (offset>start) { offset=0; line=1 }
      while (offset<start) if (body[offset++]==='\n') line++
      const value={path,line,excerpt:plain(excerpt).slice(0,170).toWellFormed(),reason}
      if (origin) { best={score,origin,value}; return }
      if (best?.value.path===path && best.value.line===line) return
      const duplicate=hits.findIndex(h=>h.value.path===path && h.value.line===line)
      if (duplicate>=0) {
        if (hits[duplicate].score>=score) return
        hits.splice(duplicate,1)
      }
      hits.push({score,value})
      hits.sort((a,b)=>b.score-a.score)
      if (hits.length>4) hits.pop()
    }
    if (styles.test(path)) sheets.push({body,add})
    else {
      if (!exact) markup(body,pick,add)
      for (const style of body.matchAll(/<style\b[^<>]*>([\s\S]*?)(?:<\/style>|$)/ig)) {
        const base=style.index+style[0].indexOf('>')+1
        sheets.push({body:style[1],add:(start,...args)=>add(start+base,...args)})
      }
    }
  }
  for (const {body,add} of sheets) rules(body,pick,best?.origin,add)
  return (best ? [best,...hits] : hits).slice(0,4).map(hit=>hit.value)
}
