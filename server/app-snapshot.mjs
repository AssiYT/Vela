import {isDeepStrictEqual} from 'node:util'
import {parse} from 'parse5'
import {previewAssets} from '../ui/preview-assets.js'
import {entryFile} from './preview-entry.mjs'
import {compiledPage} from './compiled-page.mjs'

// Capture the overlay without marking any file read by the editor. Keep disk
// identities as well as text, even for staged files and absent import probes.
export async function appSnapshot(workspace,entry,signal=new AbortController().signal){
  signal.throwIfAborted()
  const names=workspace.list()
  if(!entry||entryFile(names,true)!==entry)throw Error('The preview entry changed. Reopen Preview before saving.')
  const changes=()=>new Map(workspace.changes().map(c=>[c.path,c.after]))
  const draft=changes(),originals=new Map(),files=Object.create(null)
  let bytes=0,count=0,invalid
  function read(path){
    signal.throwIfAborted()
    if(originals.has(path))return files[path]
    try{
      if(/(?:^|\/)(?:private|appdata)\//i.test(path)||!/\.(?:html?|m?[jt]s|[jt]sx|svg|css|json)$/i.test(path))
        throw Error('Unsupported or protected preview file.')
      const disk=workspace.originalSnapshot(path)
      const content=draft.get(path)??disk.content
      originals.set(path,disk)
      if(content===null)return
      if(++count>112||(bytes+=Buffer.byteLength(content))>2*1024*1024)
        throw Error('The offline app exceeds 112 source files or 2 MiB.')
      return files[path]=content
    }catch(error){
      // The compiler may catch failed probes and try a different extension.
      // Only a genuinely absent file may be ignored.
      invalid=error
      throw error
    }
  }
  function validate(){
    signal.throwIfAborted()
    if(invalid)throw invalid
    if(!isDeepStrictEqual(names,workspace.list())||!isDeepStrictEqual(draft,changes()))
      throw Error('The project changed. Reopen Preview before saving.')
    for(const [path,disk] of originals){
      if(!isDeepStrictEqual(disk,workspace.originalSnapshot(path)))
        throw Error('A preview dependency changed. Reopen Preview before saving.')
    }
  }

  const html=/\.html?$/i.test(entry)
  let compile=!html
  const {local,load,styles,svgUrl}=previewAssets(new Set(names),path=>{
    const text=read(path)
    if(typeof text!=='string')throw Error('Missing local preview file.')
    return text
  },true,true)
  if(html){
    // Capture direct references before yielding. The same CSS resolver used
    // by Studio discovers nested imports and SVG dependencies from there.
    const stack=[parse(read(entry))],assets=[()=>load(entry)]
    while(stack.length){
      signal.throwIfAborted()
      const node=stack.pop()
      if(['iframe','object','embed','frame'].includes(node.tagName))continue
      for(const child of node.childNodes||[])stack.push(child)
      if(!node.tagName)continue
      const a=Object.fromEntries(node.attrs.map(attr=>[attr.name,attr.value]))
      if(/\.svg/i.test(a.style))assets.push(()=>styles(a.style,entry,null))
      const script=node.tagName==='script'
      const sheet=node.tagName==='link'&&a.rel?.split(/\s+/).some(s=>s.toLowerCase()==='stylesheet')
      if(node.tagName==='style'){
        assets.push(()=>styles(node.childNodes.map(n=>n.value||'').join(''),entry))
      }else if(script||sheet){
        const type=a.type?.trim().toLowerCase()
        if(script&&type==='speculationrules')continue
        if(script&&type==='importmap')throw Error('Import maps are unsupported for offline apps.')
        if(script&&a.src===undefined&&type!=='module')continue
        const path=local(script?a.src:a.href,entry)
        if(!path||!(script?/\.(?:m?[jt]s|[jt]sx)$/i:/\.css$/i).test(path))
          throw Error('Use a local project file for every script and stylesheet.')
        read(path)
        if(sheet)assets.push(async()=>styles(await load(path),path))
        else if(type==='module'||/\.(?:tsx?|jsx|mjs)$/i.test(path))compile=true
        else assets.push(()=>load(path))
      }else if(node.tagName==='img'||node.tagName==='use'){
        const ref=a.src||a.href
        const path=local(ref,entry)
        if(path&&/\.svg$/i.test(path)){
          read(path)
          assets.push(()=>svgUrl(ref,entry))
        }else if(/\.svg(?:[?#]|$)/i.test(ref))throw Error('A local preview image is missing.')
      }
      if(assets.length>513)throw Error('Too many linked preview assets.')
    }
    await Promise.all(assets.map(async resolve=>resolve()))
  }
  let preview={entry,bundles:Object.create(null)}
  if(compile){
    const page=await compiledPage({list:()=>names,inspect:read},names,signal,false,workspace)
    if(!page)throw Error('Use a supported module entry or a root index.html for this app.')
    preview=page.preview
  }
  validate()
  return {files,preview,validate}
}
