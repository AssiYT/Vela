import { build, transform } from 'esbuild'
import { SourceMap } from 'node:module'
import { posix as path } from 'node:path'

// A narrow complement to imports.mjs. Only inspect staged JS siblings, and
// report a newly free direct call with exactly one matching named export.
// The JS parser in esbuild resolves lexical scopes. No project code runs.
const js = /\.(?:js|jsx|mjs)$/i
const loader = p => /\.mjs$/i.test(p) ? 'js' : 'jsx'
const globals = new Set((
  'require define module exports eval arguments describe suite test expect assert before after beforeAll afterAll beforeEach afterEach '+
  'alert confirm prompt open close print stop postMessage matchMedia getComputedStyle getSelection focus blur find '+
  'moveBy moveTo resizeBy resizeTo scroll scrollBy scrollTo addEventListener removeEventListener dispatchEvent '+
  'requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback createImageBitmap reportError '+
  'showOpenFilePicker showSaveFilePicker showDirectoryPicker getScreenDetails queryLocalFonts importScripts '+
  'webkitRequestAnimationFrame webkitCancelAnimationFrame webkitResolveLocalFileSystemURL webkitRequestFileSystem'
).split(' '))

// In-memory, unbundled entry points expose actual export names, including
// aliases. Avoid discovering paths, resolving imports or reading configs.
export async function namedExports(files, loaderFor = loader) {
  const {metafile} = await build({
    entryPoints:files.map((_,i)=>({in:String(i),out:String(i)})),
    outdir:'check',write:false,bundle:false,format:'esm',metafile:true,
    tsconfigRaw:{},logLevel:'silent',plugins:[{name:'staged-only',setup(ctx){
      ctx.onResolve({filter:/.*/},({path})=>({path,namespace:'staged'}))
      ctx.onLoad({filter:/.*/,namespace:'staged'},({path})=>{
        const file=files[Number(path)]
        return {contents:file.after,loader:loaderFor(file.path)}
      })
    }}]
  })
  const exports=new Map()
  for (const output of Object.values(metafile.outputs)) {
    if (metafile.inputs[output.entryPoint]?.format!=='esm') continue
    const file=files[Number(output.entryPoint.slice('staged:'.length))]
    exports.set(file.path,output.exports)
  }
  return exports
}

const marker='__vela_unbound_call_'
async function freeCalls(source,file,names) {
  const define=Object.fromEntries(names.map((name,i)=>[name,marker+i]))
  const {code,map}=await transform(source,{
    sourcefile:file,loader:loader(file),define,sourcemap:'external',sourcesContent:false,logLevel:'silent'
  })
  const calls=new Map()
  if(!code.includes(marker))return calls
  const mapping=new SourceMap(JSON.parse(map))
  for (const [lineIndex,line] of code.split('\n').entries()) {
    for (const found of line.matchAll(/__vela_unbound_call_(\d+)\(/g)) {
      const name=names[Number(found[1])]
      if (!name || calls.has(name) || code.includes('typeof '+marker+found[1])) continue
      const {originalLine,originalColumn}=mapping.findEntry(lineIndex,found.index)
      const site=Number.isInteger(originalLine)?':'+(originalLine+1)+':'+(originalColumn+1):''
      calls.set(name,site)
    }
  }
  return calls
}

export async function checkUnbound(staged, touched, errors) {
  const targets=new Set(touched.map(f=>f.path).filter(p=>js.test(p)))
  const dirs=new Set([...targets].map(p=>path.dirname(p)))
  const files=staged.filter(f=>js.test(f.path)&&dirs.has(path.dirname(f.path))&&typeof f.after==='string')
  if(files.length<2 || files.length>48 || files.reduce((n,f)=>n+Buffer.byteLength(f.after),0)>1024*1024)return
  if(!files.some(f=>/\bexport\b/.test(f.after)))return
  const exports=await namedExports(files)
  for(const file of files) {
    if(!targets.has(file.path)||!exports.has(file.path)||file.after.includes(marker)||file.before?.includes(marker))continue
    const matches=new Map(),dir=path.dirname(file.path)
    for(const [provider,names] of exports) {
      if(provider===file.path||path.dirname(provider)!==dir)continue
      for(const name of names) {
        if(!/^[a-z][\w]{2,63}$/.test(name)||name==='default'||globals.has(name)||name in globalThis||!file.after.includes(name))continue
        matches.set(name,matches.has(name)?null:provider)
      }
    }
    if(!matches.size || matches.size>64)continue
    const names=[...matches.keys()].filter(name=>{
      if(!matches.get(name))return false
      // Browser or explicitly declared ambient bindings can be intentional.
      const ambient=new RegExp(String.raw`\b(?:window|globalThis|self)\s*(?:\??\.\s*|\[\s*['"])\s*`+name+String.raw`\b|/\*+\s*globals?\b[^\n*]*\b`+name+String.raw`\b`)
      return !files.some(f=>ambient.test(f.after))
    })
    if(!names.length)continue
    const next=await freeCalls(file.after,file.path,names)
    if(!next.size)continue
    const prior=file.before?await freeCalls(file.before,file.path,names):new Map()
    for(const [name,site] of next) {
      if(prior.has(name))continue
      const sibling=JSON.stringify('./'+path.basename(matches.get(name)))
      errors.push(file.path+site+' '+name+'() has no local binding. Check whether to add import { '+name+' } from '+sibling+'.')
    }
  }
}

