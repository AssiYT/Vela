// Serialized before project scripts in the disposable checker only. Keep the
// iframe sandbox, CSP, permission denials and host navigation veto in place.
// The checker installs its own uncaught-error bit and in-memory storage.
export function guardChecks(view) {
  function replace(target,key,value) {
    if(typeof target?.[key]==='function')
      Object.defineProperty(target,key,{value,writable:false,configurable:false})
  }
  const dismiss=()=>{}
  const cancel=()=>view.Promise.reject(new view.DOMException('Cancelled','AbortError'))
  for(const name of ['showOpenFilePicker','showSaveFilePicker','showDirectoryPicker'])
    replace(view,name,cancel)
  for(const name of ['alert','print'])replace(view,name,dismiss)
  const clipboard=view.navigator?.clipboard
  for(const name of ['read','write','readText','writeText'])replace(clipboard,name,cancel)
  // Block the older clipboard path too. Local editor commands still work.
  const exec=view.Document?.prototype?.execCommand
  replace(view.Document?.prototype,'execCommand',function(command,...args){
    if(/^(?:cut|copy|paste)$/i.test(String(command).trim()))return false
    return exec.call(this,command,...args)
  })
  replace(view,'confirm',()=>false)
  for(const name of ['prompt','open'])replace(view,name,()=>null)

  // A normal action can create and click a detached file input. The window
  // event listener alone would never see that click. Leave button, checkbox,
  // local form, date value setters and in-page dialog behavior intact.
  const Input=view.HTMLInputElement
  const chooser=el=>el instanceof Input && /^(file|color|date|datetime-local|month|week|time)$/.test(el.type)
  replace(Input.prototype,'showPicker',dismiss)
  replace(view.HTMLSelectElement.prototype,'showPicker',dismiss)
  const click=view.HTMLElement.prototype.click
  replace(Input.prototype,'click',function(){
    if(!chooser(this))return click.call(this)
  })
  function intercept(event){
    const target=event.composedPath()[0]
    if(chooser(target)||chooser(target?.closest?.('label')?.control)){
      event.preventDefault()
      return
    }
    const link=target?.closest?.('a,area')
    if(link && (!link.getAttribute('href')?.startsWith('#') || link.hasAttribute('download') ||
      link.hasAttribute('target')))event.preventDefault()
  }
  view.addEventListener('click',intercept,true)
  view.addEventListener('auxclick',intercept,true)
  view.navigation?.addEventListener('navigate',event=>{
    if(event.cancelable&&!event.destination.sameDocument)event.preventDefault()
  })
}
