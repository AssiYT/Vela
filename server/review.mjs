import { posix as path } from 'node:path'
import { SourceMap } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { build, transform } from 'esbuild'
import { parse } from 'parse5'
import { checkImports } from './imports.mjs'

const loaders = {'.js':'jsx','.jsx':'jsx','.ts':'ts','.tsx':'tsx','.mjs':'js','.mts':'ts'}
const script = file => loaders[path.extname(file)] && !/\.d\.[mt]?ts$/.test(file)
const page = file => /\.html?$/i.test(file)
const safe = file => typeof file==='string' && file.length<=1024 &&
  !/^[\/\\]|[:\\\p{Cc}]|(?:^|\/)(?:\.|node_modules\/|dist\/|vendor\/)|(?:^|[\/_.-])(?:secrets?|credentials?|passwords?|passwd|tokens?|env|private[-_]?keys?|api[-_]?keys?)(?:[\/_.-]|$)/iu.test(file)
const validId = id => /^[\w:-]{1,96}$/.test(id)
const reference = /^(?:for|list|form|headers|aria-(?:controls|labelledby|describedby|details|owns|activedescendant|errormessage))$/

function documentInfo(source, collect) {
  const ids=new Set(), links=[], scripts=[], anchors=new Set()
  const pending=[parse(source,{sourceCodeLocationInfo:collect})]
  let base=false
  while(pending.length){
    const node=pending.pop()
    for(const child of node.childNodes||[])pending.push(child)
    if(!node.tagName)continue
    const attrs=Object.fromEntries(node.attrs.map(a=>[a.name,a.value]))
    if(validId(attrs.id||''))ids.add(attrs.id)
    if(!collect)continue
    const loc=node.sourceCodeLocation, tag=node.tagName
    if(!loc?.startTag)continue
    if(tag==='base'&&attrs.href)base=true
    if(tag==='a'&&attrs.name)anchors.add(attrs.name)
    for(const [name,value] of Object.entries(attrs)){
      const line=loc.attrs?.[name]?.startLine||loc.startLine
      if(name==='href'&&value.startsWith('#'))links.push({id:value.slice(1),line,name})
      else if(reference.test(name))for(const id of value.split(/\s+/))links.push({id,line,name})
    }
    if(tag==='script'&&/^(?:module|(?:text|application)\/(?:java|ecma)script|)$/i.test((attrs.type||'').trim())){
      scripts.push({src:attrs.src,body:node.childNodes[0]?.value||'',offset:loc.startTag.endLine-1})
    }
  }
  return {ids,links,scripts,anchors,base}
}

// Mark only unshadowed DOM calls. esbuild leaves comments, strings and local
// bindings alone. A source map restores the original line after formatting.
const define={}
for(const prefix of ['document','window.document']){
  for(const name of ['getElementById','querySelector','querySelectorAll'])define[prefix+'.'+name]='__velaReview_'+name
}
async function selectors(source,loader) {
  if(!/getElementById|querySelector/.test(source))return []
  if(source.includes('__velaReview_'))throw Error('Ambiguous selector')
  const result=await transform(source,{loader,define,sourcemap:'external',sourcefile:'review',sourcesContent:false,logLevel:'silent'})
  const map=new SourceMap(JSON.parse(result.map)), found=[]
  const pattern=/\b__velaReview_(getElementById|querySelector(?:All)?)\(\s*(["'])(#?[\w:-]{1,97})\2\s*\)/g
  let start=0,line=0
  for(const match of result.code.matchAll(pattern)){
    const id=match[1]==='getElementById'?match[3]:/^#[a-z_][\w-]*$/i.test(match[3])?match[3].slice(1):null
    if(!id||!validId(id))continue
    while(true){
      const end=result.code.indexOf('\n',start)
      if(end<0||end>match.index)break
      start=end+1;line++
    }
    const original=map.findEntry(line,match.index-start)
    if(Number.isInteger(original.originalLine))found.push({id,line:original.originalLine+1,name:match[1]})
  }
  return found
}

// Get explicit runtime names without resolving or executing dependencies.
// Most edits keep their exports, so no reverse consumer scan is needed.
async function exportsOf(file,contents){
  const result=await build({stdin:{contents,loader:loaders[path.extname(file)]},
    tsconfigRaw:{},bundle:false,format:'esm',write:false,metafile:true,logLevel:'silent'})
  return new Set(Object.values(result.metafile.outputs)[0].exports)
}
const commonJS=/\b(?:module\.exports|exports\s*[.\[]|require\s*\()/

/** On-demand advisory scan. No project imports, scripts or package config run.
 * Only direct module consumers and DOM references on the edited page itself. */
export async function reviewChanges(workspace,{files,signal}={}){
  signal?.throwIfAborted()
  const changes=workspace.changes()
  const staged=new Map(changes.map(c=>[c.path,c.after]))
  const sources=new Map(), items=[], seen=new Set(), domCache=new Map()
  const scanned=new Set()
  let bytes=0,partial=false,blocks=0
  const report=()=>({items:items.sort((a,b)=>a.path.localeCompare(b.path)||a.line-b.line),partial,scanned:scanned.size})
  function add(file,line,message){
    const key=file+'\n'+message
    if(seen.has(key))return
    if(items.length>=24){partial=true;return}
    seen.add(key)
    items.push({path:file,line,message})
  }
  const providers=[], pages=[], removedNames=new Map()
  for(const c of changes){
    signal?.throwIfAborted()
    if(typeof c.before!=='string'||typeof c.after!=='string'||!safe(c.path))continue
    const html=page(c.path)
    if(!html&&(!script(c.path)||!/\bexport\b/.test(c.before)))continue
    if(!html&&(commonJS.test(c.before)||commonJS.test(c.after))){partial=true;continue}
    const length=Buffer.byteLength(c.before)+Buffer.byteLength(c.after)
    if(bytes+length>2*1024*1024||length>512*1024){partial=true;continue}
    bytes+=length
    scanned.add(c.path)
    try {
      if(!html){
        const [before,after]=await Promise.all([exportsOf(c.path,c.before),exportsOf(c.path,c.after)])
        for(const name of after)before.delete(name)
        if(before.size){
          removedNames.set(c.path,before)
          // Keep the source in ESM mode when its last export disappears.
          providers.push({...c,after:c.after+'\nexport {};\n'})
        }
        continue
      }
      const removed=documentInfo(c.before,false).ids
      if(!removed.size)continue
      const current=documentInfo(c.after,true)
      for(const id of current.ids)removed.delete(id)
      if(removed.size)pages.push({...current,file:c.path,removed})
    }catch{partial=true}
  }
  signal?.throwIfAborted()
  if(!providers.length&&!pages.length)return report()
  const needsFiles=providers.length||pages.some(p=>!p.base&&p.scripts.some(s=>s.src))
  const listed=needsFiles?(files??workspace.list()):[]
  if(listed.length>=2000)partial=true
  const known=new Set([...listed.filter(safe),...staged.keys()])
  function read(file){
    if(sources.has(file))return sources.get(file)
    if(sources.size>=160||bytes>=4*1024*1024){partial=true;return}
    sources.set(file,undefined)
    try {
      const source=staged.has(file)?staged.get(file):workspace.read(file)
      bytes+=Buffer.byteLength(source)
      if(bytes>4*1024*1024){partial=true;return}
      sources.set(file,source)
      scanned.add(file)
      return source
    }catch{partial=true}
  }
  for(const {file,removed,links,anchors,scripts,base} of pages){
    const warn=(consumer,line,name,id)=>{
      if(removed.has(id))add(consumer,line,name+' still references #'+id+' removed from '+file+'.')
    }
    for(const {name,id,line} of links){
      if(name==='href'&&(base||anchors.has(id)))continue
      warn(file,line,name,id)
    }
    for(const {src,body,offset} of scripts){
      signal?.throwIfAborted()
      if(++blocks>32){partial=true;break}
      let consumer=file, source=body
      if(src!==undefined){
        const ref=src.trim().split(/[?#]/)[0]
        if(base||!ref||ref.startsWith('//')||/[:\\%{}\p{Cc}]/u.test(ref))continue
        consumer=ref.startsWith('/')?path.normalize(ref.slice(1)):path.join(path.dirname(file),ref)
        if(!safe(consumer)||!script(consumer)||!known.has(consumer))continue
        source=read(consumer)
      }
      if(!source)continue
      try{
        const refs=domCache.get(consumer)??await selectors(source,loaders[path.extname(consumer)]||'js')
        if(src!==undefined)domCache.set(consumer,refs)
        for(const {id,line,name} of refs)warn(consumer,line+(src===undefined?offset:0),name,id)
      }catch{partial=true}
    }
  }
  if(providers.length){
    const names=providers.map(c=>path.parse(c.path).name)
    const candidates=[...known].filter(f=>!staged.has(f)&&script(f))
    const consumers=[]
    for(const file of candidates){
      signal?.throwIfAborted()
      if(sources.size>=160||bytes>=4*1024*1024){partial=true;break}
      if(sources.size&&sources.size%24===0)await setImmediate(undefined,{signal})
      const source=read(file)
      if(source&&/\bfrom\b/.test(source)&&names.some(n=>n==='index'||source.includes(n))){
        consumers.push({path:file,before:source,after:source})
      }
    }
    if(consumers.length){
      // Reuse Vela's before/after ESM checks with unchanged callers as roots.
      // Resolve only within our visible file set. No source-directed disk reads.
      const errors=[],warnings=[]
      const overlay={read(name){
        if(!known.has(name))return null
        const source=staged.get(name)??sources.get(name)
        if(source===undefined)throw Error('Not scanned')
        return source
      }}
      try{
        // Leave room for the imported modules in each 48-file parser batch.
        for(let i=0;i<consumers.length;i+=24){
          signal?.throwIfAborted()
          const batch=[...providers,...consumers.slice(i,i+24)]
          await checkImports(overlay,batch,batch,errors,warnings)
        }
        for(const issue of errors){
          const m=/^([^:]+):(\d+):\d+ No matching export in "([^"]+)" for import "([^"]+)"$/.exec(issue)
          if(!m||staged.has(m[1])||!removedNames.get(m[3])?.has(m[4]))continue
          add(m[1],Number(m[2]),m[3]+' no longer exports “'+m[4]+'”.')
        }
        if(warnings.some(w=>w.startsWith('Local import checks limited')||w.startsWith('Some local dependencies')))partial=true
      }catch{partial=true}
    }
  }
  signal?.throwIfAborted()
  return report()
}
