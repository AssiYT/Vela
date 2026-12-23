// Resolve only files already listed by the workspace. Imported CSS and SVG
// remain inert data. No network request or project code runs here.
export function previewAssets(paths,readFile,checking=false,portable=false) {
  const cache=new Map(),sprites=new Map()
  let imports=0,imported=0,encoded=0,images=0,spriteNodes=0
  function local(ref,owner) {
    if(typeof ref!=='string') return null
    // Resolve each URL segment once, without decoding separators or allowing
    // excess parent segments to silently fall back to a root-level file.
    const name=ref.trim().split(/[?#]/,1)[0]
    if(!name||/^(?:[\w+.-]+:|\/\/)|[\\\p{C}]/u.test(name)) return null
    const parts=name.startsWith('/')?[]:owner.split('/').slice(0,-1)
    for(const segment of name.split('/')){
      let part
      try{part=decodeURIComponent(segment)}catch{return null}
      if(!part||part==='.') continue
      if(/[\\/:?\p{C}]/u.test(part)) return null
      if(part==='..'){
        if(!parts.length) return null
        parts.pop()
      }else parts.push(part)
    }
    const path=parts.join('/')
    return paths.has(path)?path:null
  }
  function load(path) {
    if(!paths.has(path)) throw Error('Missing local preview file.')
    if(!cache.has(path)){
      if(cache.size>=48) throw Error('This page has too many dependencies for a static preview.')
      cache.set(path,Promise.resolve(readFile(path)))
    }
    return cache.get(path)
  }
  function data(text){
    if(text.length>524288||++images>512) throw Error('Preview image is too large or used too often.')
    const src='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(text).replaceAll("'",'%27')
    if((encoded+=src.length)>4194304) throw Error('Expanded preview images exceed the limit.')
    return src
  }
  async function svgUrl(ref,owner){
    const path=local(ref,owner)
    if(!path||!/\.svg$/i.test(path)) return null
    const fragment=ref.match(/#[\w.:-]{1,120}$/)?.[0]||''
    const text=await load(path)
    if(portable){
      if(/\bhref\s*=\s*["'](?!#|data:)|<\?xml-stylesheet\b/i.test(text))
        throw Error('A project SVG links to another file. Embed the image in the SVG for offline use.')
      checkPortableStyles(text)
    }
    return data(text)+fragment
  }
  // CSS imports must precede ordinary rules. Expand only direct strings and
  // url() references, with simple media conditions. Repeated imports remain
  // in source order. The current ancestry breaks cycles without deduping.
  async function styles(text,owner,chain=[owner]){
    const pieces=[]
    const rule=/@import\s*(?:(["'])([^"'\\\r\n]+)\1|url\(\s*(?:(["'])([^"'\\\r\n]+)\3|([^\s"'\\()]+))\s*\))([^;{}]{0,192})(?:;|$)/iy
    let pos=0
    if(chain){
      pos=/^\s*@charset\s+"[^"\r\n]+";/i.exec(text)?.[0].length||0
      while(pos<text.length){
        while(/\s/u.test(text[pos]||''))pos++
        if(text.startsWith('/*',pos)){
          const end=text.indexOf('*/',pos+2)
          if(end===-1) break
          pieces.push(text.slice(pos,end+2))
          pos=end+2
          continue
        }
        rule.lastIndex=pos
        const m=rule.exec(text)
        if(!m) break
        pos=rule.lastIndex
        if(++imports>48) throw Error('Too many CSS imports for a static preview.')
        const path=local(m[2]||m[4]||m[5],owner),media=m[6].trim()
        if(portable&&(!path||!/\.css$/i.test(path)))throw Error('Use a project CSS file for every offline @import, including fonts.')
        if(checking&&(!path||!/\.css$/i.test(path)))throw Error('An imported stylesheet is unavailable in this check.')
        if(!path||!/\.css$/i.test(path)||chain.includes(path)) continue
        if(media&&!/^(?:(?:not|only)\s+)?(?:screen|print|all|\()[\w\s(),./:%<>=-]*$/i.test(media)){
          if(portable)throw Error('Simplify the CSS @import condition or inline the imported styles for offline use.')
          continue
        }
        const body=await load(path)
        if((imported+=body.length)>1048576) throw Error('CSS imports exceed the static preview limit.')
        const content=await styles(body,path,[...chain,path])
        pieces.push(media?'@media '+media+' {\n'+content+'\n}':content)
      }
    }
    const source=text.slice(pos)
    let at=0
    const urls=/url\(\s*(?:(["'])([^"'()\r\n]+)\1|([^\s"'()]+))\s*\)/gi
    for(const m of source.matchAll(urls)){
      const ref=m[2]||m[3]
      if(!/\.svg(?:[?#]|$)/i.test(ref)) continue
      const url=await svgUrl(ref,owner)
      if(!url) continue
      pieces.push(source.slice(at,m.index)+'url("'+url+'")')
      at=m.index+m[0].length
    }
    pieces.push(source.slice(at))
    const resolved=pieces.join('').replace(/<\/style/gi,'<\\/style')
    if(portable)checkPortableStyles(resolved)
    return resolved
  }
  // Chromium cannot display <use href="data:...#id">. Turn local sprites
  // into SVG images so their symbols resolve inside the image document.
  async function sprite(el,ref,owner){
    const path=local(ref,owner)
    if(!path||!/\.svg$/i.test(path))return
    const id=ref.match(/#([A-Za-z_][\w.:-]{0,100})$/)?.[1]
    if(!id)return
    const ns='http://www.w3.org/2000/svg'
    if(!sprites.has(path))sprites.set(path,(async()=>{
      const text=await load(path)
      if(text.length>262144||/<!doctype|<!entity|<\?xml-stylesheet/i.test(text))return
      const doc=new DOMParser().parseFromString(text,'image/svg+xml')
      const root=doc.documentElement
      if(root.namespaceURI!==ns||root.localName!=='svg'||doc.querySelector('parsererror'))return
      // Only a static shape subset. No document embedding, events, scripts,
      // nested external resource links or remote stylesheets.
      const nodes=doc.querySelectorAll('*')
      if(nodes.length>4096)return
      for(const node of nodes){
        if(node.namespaceURI!==ns||!/^(svg|defs|symbol|title|desc|g|path|circle|rect|line|polyline|polygon|ellipse|linearGradient|radialGradient|stop|clipPath|mask)$/.test(node.localName))return
        for(const a of node.attributes){
          if(/^(?:on|style$|href$|src$|base$)/i.test(a.localName)||/url\((?!#[\w.:-]+\))/i.test(a.value))return
        }
      }
      return {root,count:nodes.length}
    })())
    const parsed=await sprites.get(path)
    if(!parsed)return
    const {root,count}=parsed
    const target=root.ownerDocument.getElementById(id)
    if(!target||target===root||!root.contains(target))return
    if((spriteNodes+=count)>16384) throw Error('Expanded sprite nodes exceed the static preview limit.')
    // Keep imported XML in an image, never in the preview's executable DOM.
    const xml=root.ownerDocument
    const outer=xml.createElementNS(ns,'svg'),defs=xml.createElementNS(ns,'defs'),use=xml.createElementNS(ns,'use')
    const view=target.getAttribute('viewBox')||root.getAttribute('viewBox')
    if(view)outer.setAttribute('viewBox',view)
    const dimensions=view?.trim().split(/[\s,]+/).map(Number)
    const image=el.ownerDocument.createElementNS(ns,'image')
    for(const [name,index] of [['width',2],['height',3]]){
      const size=dimensions?.[index]||parseFloat(root.getAttribute(name))
      const value=Number.isFinite(size)&&size>0&&size<=8192?String(size):'100%'
      outer.setAttribute(name,value)
      image.setAttribute(name,el.getAttribute(name)||value)
    }
    use.setAttribute('href','#'+id)
    defs.append(root.cloneNode(true))
    outer.append(defs,use)
    for(const attribute of ['id','class','x','y','transform','opacity','aria-label','aria-hidden','role']){
      if(el.hasAttribute(attribute))image.setAttribute(attribute,el.getAttribute(attribute))
    }
    image.setAttribute('href',data(new XMLSerializer().serializeToString(outer)))
    el.replaceWith(image)
  }
  return {local,load,styles,svgUrl,sprite}
}

function checkPortableStyles(text){
  const source=text.replace(/\/\*[\s\S]*?\*\//g,'')
  if(/@import\b|\b(?:url|src)\((?!\s*["']?(?:data:|#))|\bimage-set\(\s*["']/i.test(source))
    throw Error('Offline styles need embedded fonts and images. Use system fonts, data URLs or a local SVG.')
}

// Check static dependencies before preview cleanup, then inspect the final
// inlined resources. The offline host still enforces its own network policy.
export function checkPortableAssets(doc,inlined){
  if(!inlined){
    if(doc.querySelector('base,iframe,frame,object,embed,meta[http-equiv="refresh" i],[srcset]'))
      throw Error('Remove embedded pages, redirects, base URLs and image srcset lists before exporting an offline app.')
    for(const script of doc.querySelectorAll('script[type]')){
      if(/^(?:importmap|speculationrules)$/i.test(script.getAttribute('type').trim()))
        throw Error('Offline apps cannot load import maps or speculation rules. Use local module files instead.')
    }
    for(const link of doc.querySelectorAll('link[rel]')){
      if(/\b(?:preload|modulepreload|prefetch|preconnect|dns-prefetch|manifest|icon)\b/i.test(link.rel))
        throw Error('Remove linked manifests, icons and preloads before exporting an offline app.')
    }
    return
  }
  const embedded=ref=>/^(?:#|data:)/i.test(ref.trim())
  const roots=[doc]
  for(const root of roots){
    for(const el of root.querySelectorAll('template'))if(el.content)roots.push(el.content)
    for(const el of root.querySelectorAll('[src],[poster],[background],[href],[*|href],style,[style],script')){
      if(el.localName==='style')checkPortableStyles(el.textContent)
      if(el.hasAttribute('style'))checkPortableStyles(el.getAttribute('style'))
      for(const attr of el.attributes){
        if(!['src','poster','background','href'].includes(attr.localName))continue
        if(attr.localName==='href'&&['a','area'].includes(el.localName))continue
        if(el.localName==='script'||!embedded(attr.value))
          throw Error('This '+el.localName+' needs a linked file. Use an embedded asset or a local SVG for offline use.')
      }
      if(el.localName!=='script'||/^(?:application|text)\/(?:ld\+)?json\b/i.test(el.getAttribute('type')||''))continue
      const code=el.textContent
      if(/\bimport\b\s*(?:[("'{*]|[\w$]+\s*(?:,|\bfrom\b))|\bexport\s*(?:\*|\{[^}]*\})\s*from\s*["']/.test(code))
        throw Error('Offline scripts cannot load additional modules. Move imports to a local script with type="module".')
      if(/\b(?:fetch|importScripts)\s*\((?!\s*["'\x60]data:)|\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker)\s*\(|\b(?:src|poster|srcset)\s*[:=]\s*["'\x60](?!data:|#)[^"'\x60]/i.test(code))
        throw Error('A script loads resources at runtime. Embed those resources in the project for offline use.')
    }
  }
}
