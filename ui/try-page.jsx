// An isolated desktop renderer. No app preload, IPC, or access to the project.
// The only available assets are the contents of the fresh draft supplied here.
import {buildPreview} from './Studio.jsx'

async function build(source,previewSource,portable,restored){
  const files=JSON.parse(source)
  const preview=previewSource==null?null:JSON.parse(previewSource)
  const read=async path=>{
    if(!Object.hasOwn(files,path))throw Error('Missing local asset')
    return files[path]
  }
  const compile=preview?async path=>{
    if(!Object.hasOwn(preview.bundles,path))throw Error('Missing local bundle')
    const {code,css=''}=preview.bundles[path]
    if(typeof code!=='string'||typeof css!=='string')throw Error('Invalid local bundle')
    return {code,css}
  }:null
  return buildPreview(preview?.entry??'index.html',Object.keys(files),read,compile,true,true,portable,restored)
}

export async function standalone(source,previewSource){
  const {html,warnings}=await build(source,previewSource,true)
  if(warnings.length)throw Error('Fix preview warnings before saving your app. '+warnings[0])
  return html
}

export async function mount(source,width,previewSource,restored){
  const {html}=await build(source,previewSource,false,restored)
  const frame=document.createElement('iframe')
  frame.setAttribute('sandbox','allow-scripts')
  frame.setAttribute('referrerpolicy','no-referrer')
  frame.width=String(width)
  frame.height='850'
  frame.style.cssText='display:block;border:0;height:850px;width:'+width+'px'
  // The parent can finish layout before the isolated child. Only this
  // fixed inline script runs in the blank document, under the preview CSP.
  const blank=new Promise(resolve=>{frame.onload=resolve})
  frame.srcdoc=`<!doctype html><script>
    addEventListener('message',event=>{
      if(event.source!==parent||!event.ports[0])return
      const port=event.ports[0],end=performance.now()+800
      requestAnimationFrame(function measure(){
        if(innerWidth!==event.data&&performance.now()<end)return requestAnimationFrame(measure)
        port.postMessage(innerWidth)
        port.close()
      })
    },{once:true})
  </script>`
  document.body.replaceChildren(frame)
  if(frame.getBoundingClientRect().width!==width)return false
  await blank
  await new Promise(resolve=>requestAnimationFrame(resolve))
  // Opaque sandbox origins require '*'. A fresh one-use port scopes the
  // reply to this mount, including when a walkthrough reopens the page.
  const {port1,port2}=new MessageChannel()
  let timer
  try{
    const ready=new Promise(resolve=>{
      timer=setTimeout(()=>resolve(false),1000)
      port1.onmessage=e=>resolve(e.data===width)
    })
    frame.contentWindow.postMessage(width,'*',[port2])
    if(!await ready||!frame.isConnected||frame.getBoundingClientRect().width!==width)return false
  }finally{
    clearTimeout(timer)
    port1.close()
  }
  return new Promise(resolve=>{
    frame.onload=()=>resolve(frame.getAttribute('sandbox')==='allow-scripts')
    frame.srcdoc=html
  })
}
