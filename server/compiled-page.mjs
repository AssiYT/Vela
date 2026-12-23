import {bundle} from './bundle.mjs'
import {componentPath, entryFile} from './preview-entry.mjs'
import {moduleEntries} from './module-entries.mjs'

export const moduleFile=p=>/\.(?:m?[jt]s|[jt]sx|html?|json|css)$/i.test(p)

// Compile just the import graph Preview would open. A missing higher-priority
// module becoming available during the run also invalidates the snapshot.
export async function compiledPage(workspace,names,signal,trace=false,cacheScope=workspace) {
  const entry=entryFile(names,true)
  const html=/\.html?$/i.test(entry)
  if(!entry||html&&entry!=='index.html')return
  const files=Object.create(null),bundles=Object.create(null)
  const absent=new Set()
  let size=0,overflow=false
  const read=path=>{
    signal.throwIfAborted()
    if(Object.hasOwn(files,path))return files[path]
    let text
    try{text=workspace.inspect(path)}catch{}
    if(typeof text!=='string'){
      absent.add(path)
      if(absent.size>1500)overflow=true
      throw Error('Missing local preview file.')
    }
    if(absent.has(path)||Object.keys(files).length>=112||(size+=Buffer.byteLength(text))>2*1024*1024){
      overflow=true
      throw Error('The preview needs a smaller set of modules.')
    }
    return files[path]=text
  }
  const assets=new Set()
  const entries=html?moduleEntries(read(entry),names,assets):[entry]
  if(!entries.length)return
  for(const path of assets){
    if(!moduleFile(path))throw Error('Unsupported script or stylesheet.')
    read(path)
  }
  const imports=trace?new Map():undefined
  let output=0
  for(const path of entries){
    const {code,css}=await bundle({read},path,{mount:!html&&componentPath.test(path),imports,cacheScope})
    signal.throwIfAborted()
    if(overflow||(output+=Buffer.byteLength(code)+Buffer.byteLength(css))>5*1024*1024)
      throw Error('Preview graph too large.')
    bundles[path]={code,css}
  }
  const paths=Object.keys(files).sort()
  const validate=()=>{
    signal.throwIfAborted()
    if(entryFile(workspace.list(),true)!==entry)throw Error('The preview entry changed.')
    for(const path of paths)if(workspace.inspect(path)!==files[path])throw Error('A preview module changed.')
    for(const path of absent){
      let text
      try{text=workspace.inspect(path)}catch{}
      if(typeof text==='string')throw Error('Preview module resolution changed.')
    }
  }
  validate()
  return {files,paths,preview:{entry,bundles},validate,imports}
}
