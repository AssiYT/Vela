import {posix} from 'node:path'
import {hash} from 'node:crypto'
import {build} from 'esbuild'

// Only explicit local Try commands may follow imports. Build a bounded
// in-memory graph before handing any source to the interpreter. No host
// reads are possible from inside a running example.
const valid=p=>p.length<=160&&/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.m?[jt]s$/.test(p)&&
  !/\.d\.m?ts$|(?:^|\/)node_modules\//i.test(p)
const dependency=(base,spec)=>{
  if(!/^(?:\.\/|(?:\.\.\/)+)[\w./-]+$/.test(spec)||spec.length>200)return
  const name=spec.replace(/^(?:\.\/|(?:\.\.\/)+)/,'')
  if(!valid(name))return
  const file=posix.join(posix.dirname(base),spec)
  if(valid(file))return file
}
const unsupported=/\b(?:async|await|require|process|window|document|globalThis|fetch|eval|Function|Promise|Date|performance|random|crypto|setTimeout|localStorage|WebAssembly|Intl|localeCompare|toLocale(?:String|UpperCase|LowerCase|DateString|TimeString))\b|\\u|(?:\bimport\s*[(.]|\/\*[#@])/
const tsOnly=/@|\b(?:class|enum|namespace|module|declare|abstract|constructor|arguments|this|using)\b|\bexport\s*=/

// Example reruns often change just one helper. Reuse only the compiler's
// output for identical input and path (relative links depend on the path).
// Keep only import paths for JS. TypeScript output may contain user code
// so hold that weakly. Read and validate every graph anew.
const compiled=new Map()
async function compile(file,text,deadline){
  const ts=/\.m?ts$/.test(file)
  if(unsupported.test(text)||(ts&&tsOnly.test(text)))return
  const key=hash('sha256',JSON.stringify([file,text]))
  const cached=compiled.get(key)
  if(cached){
    const hit=ts?cached.deref():{code:text,links:cached}
    if(hit)return hit
  }
  let timer
  try{
    // Do not bundle. esbuild only sees this string, with no resolve directory,
    // file-system imports, project config, plugins or output paths.
    const result=await Promise.race([
      build({stdin:{contents:text,loader:ts?'ts':'js'},tsconfigRaw:{},bundle:false,write:false,
        format:'esm',target:'esnext',charset:'utf8',treeShaking:false,metafile:true,logLevel:'silent'}),
      new Promise(resolve=>{timer=setTimeout(resolve,Math.max(1,deadline-Date.now()))})
    ])
    if(!result||result.warnings.length||result.outputFiles.length!==1)return
    const code=ts?result.outputFiles[0].text:text
    if(Buffer.byteLength(code)>65536||unsupported.test(code))return
    const links=new Map()
    const imports=Object.values(result.metafile.outputs)[0].imports
    if(imports.length>32)return
    for(const entry of imports){
      if(entry.kind!=='import-statement')return
      const target=dependency(file,entry.path)
      if(!target)return
      links.set(entry.path,target)
    }
    const mod={code,links}
    if(compiled.size>=64)compiled.delete(compiled.keys().next().value)
    compiled.set(key,ts?new WeakRef(mod):links)
    return mod
  }finally{clearTimeout(timer)}
}

// Private to instrumented modules and the check in this disposable runtime.
// No host callbacks, project imports or extra properties on project exports.
const recorder=`
let entries=0
export function record(id){entries|=id}
export function take(){const result=entries;entries=0;return result}
`

export async function exampleGraph(w,file,source,signal){
  if(!valid(file))return
  const deadline=Date.now()+1200
  const pending=new Set([file]),texts=new Map(),modules=new Map()
  let bytes=0
  for(const name of pending){
    signal.throwIfAborted()
    if(Date.now()>deadline)return
    const text=name===file?source:await w.inspect(name)
    if(typeof text!=='string'||text.length>65536)return
    const size=Buffer.byteLength(text)
    bytes+=size
    if(size>65536||bytes>131072)return
    const mod=await compile(name,text,deadline)
    signal.throwIfAborted()
    if(!mod||Date.now()>deadline)return
    for(const target of mod.links.values())pending.add(target)
    if(pending.size>8)return
    texts.set(name,text)
    modules.set(name,mod)
  }
  return {texts,install(runtime,substitute){
    runtime.setModuleLoader(name=>{
      if(name===':trace'&&substitute?.trace)return recorder
      if(!modules.has(name))throw Error('Missing local module')
      if(substitute?.trace?.has(name))return substitute.trace.get(name)
      return name===substitute?.path?substitute.code:modules.get(name).code
    },(base,spec)=>{
      if(base===':examples'&&spec==='./candidate.js')return file
      if(spec===':trace'&&substitute?.trace&&(base===':examples'||substitute.trace.has(base)))return ':trace'
      const target=modules.get(base)?.links.get(spec)
      if(!target)throw Error('Unavailable import')
      return target
    })
  }}
}

