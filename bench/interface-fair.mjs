// Optional scoring policy. Prompts, files, turn accounting and VM are unchanged.
// Import { tasks, evaluate } from this file together. Report these scores separately.
import { tasks as originals, evaluate as run } from './interface.mjs'

// Installed only in the QuickJS grader. Model-visible code never includes this.
const support = String.raw`
function enhance(page) {
  const byId = id=>page.getElementById(id)
  const nodes = fixture.map(n=>byId(n.attrs.id))
  for (const el of nodes) {
    // textContent is a DOMString. HTML output also reflects value in its contents.
    let content=el.textContent
    Object.defineProperty(el,'textContent',{get:()=>content,set:v=>content=String(v??'')})
    if(el.tagName==='OUTPUT')Object.defineProperty(el,'value',{get:()=>content,set:v=>el.textContent=v})
    el.blur=()=>{if(page.activeElement===el)page.activeElement=null}
    el.select=()=>{el.selectionStart=0;el.selectionEnd=el.value.length}
    el.setSelectionRange=(a,b)=>{el.selectionStart=a;el.selectionEnd=b}
    el.setCustomValidity=v=>{el.validationMessage=String(v)}
    el.style={}
    const tokens=new Set((el.getAttribute('class')||'').split(/\s+/).filter(Boolean))
    el.classList={add:(...args)=>args.forEach(a=>tokens.add(a)),remove:(...args)=>args.forEach(a=>tokens.delete(a)),contains:k=>tokens.has(k),toggle(k,b=!tokens.has(k)){if(b)tokens.add(k);else tokens.delete(k);return !!b}}
    el.matches=s=>s==='#'+el.id||s.toLowerCase()===el.tagName.toLowerCase()||(s[0]==='.'&&tokens.has(s.slice(1)))
  }
  page.querySelectorAll=s=>nodes.filter(el=>el.matches(s))
  page.querySelector=s=>page.querySelectorAll(s)[0]||null
  const form=byId('rename')
  if(form)form.reset=()=>{byId('draft').value=byId('draft').getAttribute('value')||''}
  // The only ID-bearing form ancestor in these six fixtures is the rename form.
  for(const node of [...nodes,page]){
    const parent=node===page?null:(form && ['draft','cancel'].includes(node.id)?form:page)
    const listeners=new Map()
    node.addEventListener=(type,fn)=>{if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn)}
    node.removeEventListener=(type,fn)=>listeners.get(type)?.delete(fn)
    node.fire=(type,props={})=>{
      const e={type,target:node,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},stopPropagation(){this.cancelBubble=true},...props,currentTarget:node}
      for(const listener of listeners.get(type)||[])listener.call(node,e)
      if(node['on'+type]?.call(node,e)===false)e.preventDefault()
      if(parent&&!e.cancelBubble)return parent.fire(type,e)
      return e
    }
    node.click=()=>{if(!node.disabled)node.fire('click')}
  }
  return page
}
enhance(doc)
function press(node,key) {
  node.fire('keydown',{key,code:key})
  node.fire('keyup',{key,code:key})
}
function polite(el) {
  return el.ariaLive==='polite'||(el.ariaLive===null && (el.getAttribute('role')==='status'||el.tagName==='OUTPUT'))
}
`

// Evaluate visibility for the ordinary ID, class and attribute selectors used
// in this fixture. This is intentionally narrower than a browser CSS engine.
function disclosure(css) {
  function display(hidden) {
    let best=-1, result=''
    for (const [,groups,body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const selector of groups.split(',')) {
        const s=selector.trim()
        if (hidden && s.includes(':not([hidden])')) continue
        if (!hidden && s.replaceAll(':not([hidden])','').includes('[hidden]')) continue
        const simple=s.replace(/^(?:(?:html|body|:root)[ >]+)+/,'')
        if (simple.replaceAll(':not([hidden])','').replace(/^(?:section|\*)/,'').replace(/#answer|\.answer|\[hidden\]/g,'')) continue
        const score=(s.match(/#/g)||[]).length*100+(s.match(/\.|\[|:root/g)||[]).length*10+(s.match(/\b(?:html|body|section)\b/g)||[]).length
        for(const [,value,important] of body.matchAll(/(?:^|;)display:([-\w]+)(!important)?(?=;|$)/gi)) {
          const priority=score+(important?1000:0)
          if(priority>=best){best=priority;result=value.toLowerCase()}
        }
      }
    }
    return result
  }
  return display(false)==='grid' && display(true)==='none'
}

function motion(css) {
  const spin=/\.ring\s*\{[^}]*animation(?:-name)?:[^}]*\bspin\b/i.test(css)
  const reduced=/\[data-motion=["']?off["']?\][^{}]*(?:\.ring|\bspan|\*)\s*\{[^}]*animation:none\b/i.test(css)
  return spin && reduced
}

// Guard exact test edits so that changes to the historical suite cannot silently
// disable a check in this policy. No prompt or project file is rewritten.
function variant(task) {
  let { tests, style } = task
  function edit(from,to) {
    if(!tests.includes(from))throw Error('Historical assertion changed in '+task.task)
    tests=tests.replaceAll(from,()=>to)
  }
  if(tests.includes('makePage()'))edit('makePage()', 'enhance(makePage())')
  if(tests.includes("==='button'"))tests=tests.replace(/attr\('(\w+)','type'\)==='button'/g, "attr('$1','type')?.toLowerCase()==='button'")
  switch(task.task) {
    case 'Help disclosure':
      style=disclosure
      edit("verify(box.hidden && btn.ariaExpanded==='false' && attr('help','aria-controls')==='answer','initial disclosure semantics')\nmount(doc)",
        `verify(box.hidden,'start hidden in HTML')
mount(doc)
const controls=attr('help','aria-controls')
verify(box.hidden && btn.ariaExpanded==='false' && (controls===null || controls.split(/\\s+/).includes('answer')),'initial disclosure semantics')`)
      edit("doc.fire('keydown',{key:'Escape'})","press(doc,'Escape')")
      edit("doc.fire('keydown',{key:'Enter'})","press(doc,'Enter')")
      break
    case 'Profile bio':
      edit("attr('bio','maxlength')===null && attr('bio','aria-describedby')==='remaining' && get('remaining').ariaLive==='polite'",
        "attr('bio','aria-describedby')?.split(/\\s+/).includes('remaining') && polite(get('remaining'))")
      edit("mount(doc)", "mount(doc)\nverify(!get('bio').hasAttribute('maxlength') || Number(attr('bio','maxlength')) >= ('🌿'.repeat(40)+'a ').length,'allow the over-budget input below')")
      edit("text('remaining')", "text('remaining').replace(/^\\+/,'')")
      break
    case 'Quiet mode':
      style=motion
      break
    case 'Inline rename':
      edit("field.fire('keydown',{key:'Escape'})","press(field,'Escape')")
      break
    case 'Location suggestions':
      edit("get('results').ariaLive==='polite'","polite(get('results'))")
      edit("const busy=()=>get('results').ariaBusy","const busy=()=>get('results').ariaBusy??'false'")
      break
  }
  return {...task,style,tests:support+'\n'+tests}
}

export const tasks = originals.map(variant)
export function evaluate({ tasks:selection=tasks, ...options }) {
  return run({...options, tasks:selection.map(t=>tasks.find(v=>v.task===t.task)??t)})
}

