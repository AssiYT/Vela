import {parse} from 'parse5'
import {previewAssets} from '../ui/preview-assets.js'

// Inspect the same local script URLs as Studio, without loading or running
// project code. Template contents are inert and are not ordinary child nodes.
export function moduleEntries(html,files,assets=new Set()) {
  const paths=files instanceof Map||files instanceof Set ? files :
    new Set(Array.isArray(files)?files:Object.keys(files))
  const {local}=previewAssets(paths)
  const duplicates=[]
  const doc=parse(html,{sourceCodeLocationInfo:true,onParseError(error){
    if(error.code==='duplicate-attribute')duplicates.push(error.startOffset)
  }})
  const entries=new Set(),classic=new Set(),stack=[doc]
  let duplicate=false,importmap=false
  while(stack.length){
    const node=stack.pop()
    if(['iframe','object','embed','frame'].includes(node.tagName))continue
    const children=node.childNodes||[]
    for(let i=children.length-1;i>=0;i--)stack.push(children[i])
    if(node.tagName!=='script'&&node.tagName!=='link')continue
    const attrs=Object.fromEntries(node.attrs.map(a=>[a.name,a.value]))
    if(node.tagName==='link'&&!attrs.rel?.split(/\s+/).some(s=>s.toLowerCase()==='stylesheet'))continue
    const type=attrs.type?.trim().toLowerCase()
    const tag=node.sourceCodeLocation?.startTag
    if(!duplicate&&tag)duplicate=duplicates.some(pos=>pos>=tag.startOffset&&pos<tag.endOffset)
    if(node.tagName==='link'){
      const path=local(attrs.href,'index.html')
      if(path)assets.add(path)
      continue
    }
    if(type==='importmap')importmap=true
    if(type==='module'&&!attrs.src?.trim())throw Error('Use a project file instead of an inline module.')
    if(!attrs.src||type==='speculationrules')continue
    const path=local(attrs.src,'index.html')
    if(path)assets.add(path)
    if(type!=='module'&&!/\.(tsx?|jsx|mjs)$/i.test(path||attrs.src.trim().split(/[?#]/,1)[0])){
      if(path)classic.add(path)
      continue
    }
    if(!path)throw Error('Module unavailable. Check the local script source in index.html.')
    if(!/\.(?:m?[jt]s|[jt]sx)$/.test(path)||/\.d\.m?ts$/.test(path)||
       type&&type!=='module'&&!/^(?:text|application)\/(?:java|ecma)script$/.test(type))
      throw Error('Use a supported JS, JSX, TS or TSX module in index.html.')
    entries.add(path)
    if(entries.size>8)throw Error('Too many module entry points. Import dependencies from one main module instead.')
  }
  if(!entries.size)return []
  if(duplicate)throw Error('A script or stylesheet has duplicate attributes.')
  if(importmap)throw Error('Import maps are unsupported in local page checks.')
  if(assets.size>16)throw Error('A module page can link up to 16 local scripts and stylesheets in a check.')
  for(const path of entries)if(classic.has(path))throw Error('A script cannot be both a module and a classic script in this check.')
  return [...entries]
}
