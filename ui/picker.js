// Serialized into the restricted preview frame. It can only describe a single clicked element.
export function setupPicker(origin) {
  // React DOM ties live host props to the element. Keep locations off the DOM
  // and use the ordinary label search if React changes this private key.
  const locations=new WeakMap()
  window[Symbol.for('vela.jsx')]=(props,id,loc)=>{
    if(typeof loc.fileName==='string' && loc.fileName.startsWith('project:'))
      locations.set(props,{id,file:loc.fileName.slice(8),line:loc.lineNumber,column:loc.columnNumber})
  }
  function sourceOf(item){
    try{
      const key=Object.keys(item).find(k=>k.startsWith('__reactProps$'))
      if(key)return locations.get(item[key])
    }catch{}
  }
  let active=false, box, label, target, tick=null
  function clear(){
    if(tick!==null)cancelAnimationFrame(tick)
    box?.remove()
    box=label=target=tick=null
  }
  const trim=s=>String(s||'').slice(0,500).replace(/\s+/g,' ').trim().slice(0,100)
  function identify(el,includeText=false) {
    const item=el.closest('button,a,select,textarea,input,[role=button]')||el
    const name=item.localName
    const id=item.id?'#'+item.id:''
    const classes=Array.from({length:Math.min(3,item.classList.length)},(_,i)=>'.'+item.classList[i]).join('')
    const description=trim(name+id+classes)
    // Reading innerText forces layout. Only inspect the final clicked item.
    const text=includeText?trim(item.getAttribute('aria-label')||item.getAttribute('placeholder')||
      (item.isContentEditable||item.matches('input,textarea,select')||item.querySelector('[contenteditable],textarea,input,select')?'':item.innerText)):''
    return {item,description,text}
  }
  addEventListener('message',e=>{
    if(e.source!==parent||e.origin!==origin||typeof e.data?.velaPicking!=='boolean')return
    active=e.data.velaPicking
    if(!active)clear()
  })
  function paint(){
    tick=null
    if(!active||!target?.isConnected)return clear()
    const {item,description}=identify(target)
    target=null
    const rect=item.getBoundingClientRect()
    if(!box){
      box=document.createElement('div')
      label=document.createElement('span')
      box.style.cssText='all:initial!important;pointer-events:none!important;display:block!important;position:fixed!important;z-index:2147483647!important;outline:2px solid #7356f6!important;background:#7452fa20!important;box-sizing:border-box!important;'
      label.style.cssText='all:initial!important;pointer-events:none!important;display:block!important;position:absolute!important;max-width:230px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;padding:4px 8px!important;background:#6645da!important;color:white!important;border-radius:4px!important;font:12px monospace!important;'
      box.append(label);document.documentElement.append(box)
    }
    for(const k of ['left','top','width','height'])box.style.setProperty(k,rect[k]+'px','important')
    label.style.setProperty('top',rect.top>32?'-27px':'4px','important')
    label.style.setProperty('left',Math.min(0,Math.max(-rect.left+3,innerWidth-rect.left-215))+'px','important')
    if(label.textContent!==description)label.textContent=description
  }
  addEventListener('pointermove',e=>{
    if(!active||!e.isTrusted||!(e.target instanceof Element))return
    target=e.target
    if(tick===null)tick=requestAnimationFrame(paint)
  },true)
  addEventListener('pointerout',e=>{if(!e.relatedTarget)clear()},true)
  addEventListener('scroll',clear,true)
  addEventListener('resize',clear)
  addEventListener('keydown',e=>{
    if(active&&e.key==='Escape'){
      e.preventDefault();e.stopImmediatePropagation()
      active=false;clear()
      parent.postMessage({velaPicked:null},origin)
    }
  },true)
  for(const name of ['pointerdown','mousedown','pointerup','mouseup','click']){
    addEventListener(name,e=>{
      if(!active||!e.isTrusted)return
      e.preventDefault();e.stopImmediatePropagation()
      if(name!=='click'||!(e.target instanceof Element))return
      const {item,description,text}=identify(e.target,true)
      const r=item.getBoundingClientRect()
      const info={selector:description,text,source:sourceOf(item),container:trim(item.parentElement?.id||item.parentElement?.className),size:Math.round(r.width)+' × '+Math.round(r.height)}
      active=false;clear()
      parent.postMessage({velaPicked:info},origin)
    },true)
  }
}
export function cleanPicked(data,traces=[]){
  if(!data || typeof data.selector!=='string')return null
  const values={}
  for(const key of ['selector','text','container','size']){
    if(typeof data[key]==='string')values[key]=data[key].slice(0,115).replace(/[<>\p{Cc}\p{Cf}]/gu,'')
  }
  const source=data.source
  if(source && traces.includes(source.id) && typeof source.file==='string' && source.file.length<=1024 &&
     Number.isSafeInteger(source.line) && Number.isSafeInteger(source.column))
    values.source={id:source.id,file:source.file,line:source.line,column:source.column}
  return values.selector ? values : null
}
