import {compiledPage,moduleFile} from './compiled-page.mjs'
import {entryFile} from './preview-entry.mjs'

// Only compile a brand new self-contained draft. No disk reads from the
// project, package installation, or execution of the generated app.
export function newAppCheck(changes,prompt,signal){
  if(!changes.length||changes.length>112||
    /\b(?:npm|vite|webpack|parcel|node\.?js|next\.?js|server|backend|angular|vue|svelte|electron|native|cli|cdn|deno|bun|astro|external packages?|install)\b/i.test(prompt))return
  const files=new Map()
  let bytes=0
  for(const {path,before,after} of changes){
    if(before!=null||typeof after!=='string'||(!moduleFile(path)&&!/\.(?:svg|md|txt)$/i.test(path))||
       /(?:^|\/)(?:package(?:-lock)?\.json|tsconfig.*\.json|[^/]*\.config\.\w+)$/i.test(path))return
    if((bytes+=Buffer.byteLength(after))>2*1024*1024)return
    files.set(path,after)
  }
  const names=[...files.keys()]
  const entry=entryFile(names,true)
  if(!entry)return
  if(/\.html?$/i.test(entry)){
    if(entry!=='index.html'||!/<script\b[^>]*(?:\bsrc\s*=|\btype\s*=\s*['"]?module)/i.test(files.get(entry)))return
    if(!/\bmodule\b|\.(?:[jt]sx|mjs|ts)\b/i.test(files.get(entry)))return
  }
  return async()=>{
    const active=signal??new AbortController().signal
    try{
      active.throwIfAborted()
      const app=await compiledPage({list:()=>names,inspect:path=>files.get(path)},names,active)
      active.throwIfAborted()
      if(!app)return {ok:true,unchecked:1,detail:'No preview modules to compile.'}
      return {ok:true,checked:1,detail:'Compiled the new app for Preview. Startup and interactions need separate checks.'}
    }catch(error){
      active.throwIfAborted()
      const message=String(error.message||'')
      // Only give concrete compiler diagnostics to the existing repair loop.
      if(!/(?:unsupported preview dependency|no matching export|cannot open project module|could not resolve|module unavailable|relative module paths|cannot be both a module|inline module|use a supported js|duplicate attributes|import maps are unsupported|ambiguous import|multiple exports)/i.test(message))
        return {ok:true,unchecked:1,detail:'Could not check the preview build. Review it manually.'}
      return {ok:false,build:true,detail:'Preview build failed. '+message.slice(0,480)}
    }
  }
}
