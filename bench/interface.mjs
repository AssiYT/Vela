// UI transfer set. Load both evaluate and tasks from this module for paired runs.
// The original runner still owns staging, metrics, and isolated QuickJS execution.
// A small DOM double exercises event wiring, not browser rendering or layout.
import { parse } from 'parse5'
import { transform } from 'esbuild'
import { evaluate as runProjects } from './projects.mjs'

const dom = `
function makePage() {
  const page = { activeElement:null }
  function bind(node) {
    const attrs = {...node.attrs}
    const listeners = new Map()
    const el = {
      ownerDocument:page, tagName:node.tag?.toUpperCase(), id:attrs.id,
      value:attrs.value ?? (node.tag === 'textarea' ? node.text : ''), textContent:node.text || '',
      dataset:Object.fromEntries(Object.entries(attrs).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase()),v])),
      focus(){ page.activeElement=el },
      hasAttribute(k){ return Object.hasOwn(attrs,k) },
      setAttribute(k,v){ attrs[k]=String(v) },
      getAttribute(k){ return attrs[k] ?? null },
      removeAttribute(k){ delete attrs[k] },
      toggleAttribute(k,force=!el.hasAttribute(k)){ if(force) el.setAttribute(k,''); else el.removeAttribute(k); return !!force },
      addEventListener(type, fn){ if(!listeners.has(type))listeners.set(type,new Set()); listeners.get(type).add(fn) },
      removeEventListener(type, fn){ listeners.get(type)?.delete(fn) },
      fire(type,props={}){
        const e={type, target:el, currentTarget:el, defaultPrevented:false, preventDefault(){this.defaultPrevented=true},stopPropagation(){}, ...props}
        for(const f of listeners.get(type)||[]) f.call(el,e)
        if(el['on'+type]?.call(el,e)===false)e.preventDefault()
        return e
      },
      click(){if(!el.disabled)el.fire('click')}
    }
    if(el.id==='stage')Object.defineProperty(el.dataset,'motion',{get:()=>el.getAttribute('data-motion'),set:v=>el.setAttribute('data-motion',v)})
    for(const k of ['hidden','disabled','checked'])Object.defineProperty(el,k,{get:()=>el.hasAttribute(k),set:v=>el.toggleAttribute(k,!!v)})
    for(const k of ['ariaExpanded','ariaPressed','ariaBusy','ariaInvalid','ariaLive']){
      const attr='aria-'+k.slice(4).toLowerCase()
      Object.defineProperty(el,k,{get:()=>el.getAttribute(attr),set:v=>el.setAttribute(attr,v)})
    }
    for(const k of ['innerText','innerHTML'])Object.defineProperty(el,k,{get:()=>el.textContent,set:v=>el.textContent=String(v)})
    return el
  }
  const elements = new Map(fixture.map(node => [node.attrs.id, bind(node)]))
  Object.assign(page,bind({}),{ getElementById:id=>elements.get(id)||null, querySelector:s=>s.startsWith('#')?elements.get(s.slice(1)):null })
  return page
}
const doc=makePage()
const get=id=>doc.getElementById(id)
const text=id=>String(get(id).textContent).trim()
const attr=(id,k)=>get(id).getAttribute(k)
const input=(id,value)=>{get(id).value=value;get(id).fire('input')}
`

function page({ task, prompt, markup, css, app, extra={}, args='', style, tests }) {
  const boot = "import { mount } from './app.js'\nmount(document"+args+")"
  return {
    task, prompt:prompt+' Keep the existing IDs, inline startup script and mount API.',
    files:{
      'index.html':'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>'+task+'</title>\n<link rel="stylesheet" href="./style.css"></head>\n<body>\n'+markup+'\n<script type="module">\n'+boot+'\n</script>\n</body></html>\n',
      'style.css':'body { font: 16px system-ui; margin: 3rem; }\n'+css+'\n',
      'app.js':app+'\n', ...extra
    },
    boot, style, tests
  }
}

export const tasks = [
  page({
    task:'Help disclosure',
    prompt:'The help answer flashes open. Start collapsed in the HTML. Make the button control the answer and keep aria-expanded in sync on every click. Escape on the document should close an open answer and refocus the button, and do nothing when closed. In style.css enforce display: none for [hidden] even with the open grid layout. Keep the answer a grid when visible.',
    markup:`<button id="help">When do we ship?</button>
<section class="answer" id="answer">Orders leave on Fridays.</section>`,
    css:'.answer { display: grid; padding: 1rem; }',
    app:`export function mount(doc) {
  const button = doc.getElementById('help')
  const answer = doc.getElementById('answer')
  button.addEventListener('click', () => { answer.hidden = false })
}`,
    style:css => /[^{}]*\[hidden\][^{}]*\{[^}]*display:none/.test(css) && /[^{}]*(?:\.answer|#answer)[^{}]*\{[^}]*display:grid/.test(css),
    tests:`const btn=get('help'), box=get('answer')
verify(box.hidden && btn.ariaExpanded==='false' && attr('help','aria-controls')==='answer','initial disclosure semantics')
mount(doc)
btn.click()
verify(!box.hidden && btn.ariaExpanded==='true','open')
doc.fire('keydown',{key:'Enter'})
verify(!box.hidden,'ignore unrelated keys')
doc.fire('keydown',{key:'Escape'})
verify(box.hidden && btn.ariaExpanded==='false' && doc.activeElement===btn,'close with Escape and refocus')
doc.activeElement=null
doc.fire('keydown',{key:'Escape'})
verify(doc.activeElement===null,'leave closed state alone')
btn.click()
btn.click()
verify(box.hidden && btn.ariaExpanded==='false','toggle twice')`
  }),
  page({
    task:'Ticket picker',
    prompt:'Fix the ticket picker inside the checkout form. Make both adjustment buttons non-submitting in the markup. Start at one ticket and disable the appropriate button at 1 and 6. Show the total in dollars like $12.50 on load and after every click using the unit price from data-cents, and set aria-live="polite" on the total in HTML.',
    markup:`<form>
  <button id="minus">−</button><span id="count">1</span><button id="plus">+</button>
  <output id="total" data-cents="1250"></output>
  <button type="submit">Continue</button>
</form>`,
    css:'output { display: block; margin: .75rem 0; }',
    app:`import { dollars } from './money.js'
export function mount(doc) {
  const minus = doc.getElementById('minus')
  const plus = doc.getElementById('plus')
  const count = doc.getElementById('count')
  const total = doc.getElementById('total')
  let n = 1
  function render() {
    count.textContent = n
    total.textContent = dollars(n * 1000)
  }
  minus.onclick = () => { n--; render() }
  plus.onclick = () => { n++; render() }
}`,
    extra:{'money.js':`export function dollars(cents) {
  return '$' + Math.floor(cents / 100)
}
`},
    tests:`const down=get('minus'), up=get('plus')
verify(attr('minus','type')==='button' && attr('plus','type')==='button','buttons must not submit')
verify(attr('total','aria-live')==='polite' && attr('total','data-cents')==='1250','live total and unchanged unit price')
mount(doc)
verify(down.disabled && !up.disabled && text('count')==='1' && text('total')==='$12.50','initial amount')
for(let i=0;i<8;i++)up.click()
verify(up.disabled && !down.disabled && text('count')==='6' && text('total')==='$75.00','upper bound')
down.click()
verify(!up.disabled && text('total')==='$62.50','decrement')
for(let i=0;i<8;i++)down.click()
verify(down.disabled && text('count')==='1','lower bound')
const other=makePage()
other.getElementById('total').dataset.cents='205'
other.getElementById('total').setAttribute('data-cents','205')
mount(other)
verify(other.getElementById('total').textContent==='$2.05','read unit cents')`
  }),
  page({
    task:'Profile bio',
    prompt:'Give the bio editor a live 40-character budget. Count Unicode code points including spaces, show the signed number remaining, and disable Save for blank or over-budget text. Update on mount and every input. Allow typing past the limit. In HTML connect the textarea to its counter via aria-describedby and make the counter a polite live region.',
    markup:`<label for="bio">Bio</label>
<textarea id="bio" maxlength="40"></textarea>
<span id="remaining">40</span>
<button id="save">Save</button>`,
    css:'textarea { display: block; width: 20rem; min-height: 5rem; }',
    app:`import { remaining } from './count.js'
export function mount(doc) {
  const bio = doc.getElementById('bio')
  const counter = doc.getElementById('remaining')
  const save = doc.getElementById('save')
  bio.onchange = () => {
    counter.textContent = remaining(bio.value)
    save.disabled = bio.value === ''
  }
}`,
    extra:{'count.js':`export const remaining = text => Math.max(0, 40 - text.length)
`},
    tests:`verify(attr('bio','maxlength')===null && attr('bio','aria-describedby')==='remaining' && get('remaining').ariaLive==='polite','accessible counter without hard limit')
get('bio').value='  '
mount(doc)
verify(get('save').disabled && text('remaining')==='38','blank initial value')
input('bio','🌿'.repeat(40))
verify(!get('save').disabled && text('remaining')==='0','40 code points')
input('bio','🌿'.repeat(40)+'a ')
verify(get('save').disabled && text('remaining')==='-2','over the limit')
input('bio','A\\u0301')
verify(!get('save').disabled && text('remaining')==='38','combining character counts separately')
input('bio','')
verify(get('save').disabled && text('remaining')==='40','clear editor')`
  }),
  page({
    task:'Quiet mode',
    prompt:'Make the Reduce motion toggle persist. Use key "motion" with values "off" or "on", default on. Keep the stage data-motion attribute and button aria-pressed synchronized on startup and click. Pressed means motion is off. Keep working when storage throws. In style.css stop the ring animation with animation: none under [data-motion="off"]. Leave the normal spin intact.',
    markup:`<button id="quiet" aria-pressed="false">Reduce motion</button>
<section id="stage" data-motion="on"><span class="ring">✳</span></section>`,
    css:`.ring { display: inline-block; animation: spin 4s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }`,
    args:', { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) }',
    app:`export function mount(doc, storage) {
  const button = doc.getElementById('quiet')
  const stage = doc.getElementById('stage')
  button.onclick = () => {
    stage.dataset.motion = 'off'
    storage.setItem('motion', 'off')
  }
}`,
    style:css => /\[data-motion=["']?off["']?\][^{}]*\.ring\{[^}]*animation:none/.test(css) && /\.ring\{[^}]*animation:[^}]*spin/.test(css),
    tests:`const saved = new Map([['motion','off']])
const storage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v))}
mount(doc,storage)
verify(get('stage').dataset.motion==='off' && get('quiet').ariaPressed==='true','restore preference')
get('quiet').click()
verify(get('stage').dataset.motion==='on' && saved.get('motion')==='on' && get('quiet').ariaPressed==='false','enable and save')
get('quiet').click()
verify(saved.get('motion')==='off' && get('quiet').ariaPressed==='true','disable and save')
const blocked=makePage()
function denied(){ throw Error('Storage unavailable') }
mount(blocked,{getItem:denied,setItem:denied})
const toggle=blocked.getElementById('quiet')
verify(toggle.ariaPressed==='false' && blocked.getElementById('stage').dataset.motion==='on','storage fallback')
toggle.click()
verify(toggle.ariaPressed==='true' && blocked.getElementById('stage').dataset.motion==='off','blocked write')
const unknown=makePage()
mount(unknown,{getItem:()=> 'obsolete', setItem:()=>{}})
verify(unknown.getElementById('stage').dataset.motion==='on','unknown preference')`
  }),
  page({
    task:'Inline rename',
    prompt:'Fix project renaming. Start with the rename form hidden in HTML and make Cancel a non-submit button. Edit should open it, load the current heading and focus the input. On form submit prevent navigation, trim and save a nonblank name as plain text. A blank name must leave the form open without changing the heading. Cancel and Escape in the input discard changes. Whenever the editor closes refocus Edit.',
    markup:`<h1 id="name">Notebook</h1>
<button id="edit">Edit</button>
<form id="rename">
  <label for="draft">Name</label><input id="draft">
  <button type="submit">Save</button>
  <button id="cancel">Cancel</button>
</form>`,
    css:'input { padding: .5rem; }',
    app:`export function mount(doc) {
  const title = doc.getElementById('name')
  const button = doc.getElementById('edit')
  const form = doc.getElementById('rename')
  const field = doc.getElementById('draft')
  const cancel = doc.getElementById('cancel')
  button.onclick = () => { form.hidden = false }
  form.onsubmit = () => { title.textContent = field.value }
}
`,
    tests:`const button=get('edit'), form=get('rename'), field=get('draft')
verify(form.hidden && attr('cancel','type')==='button','initial rename controls')
mount(doc)
button.click()
verify(!form.hidden && doc.activeElement===field && field.value==='Notebook','open and focus')
input('draft','   ')
verify(form.fire('submit').defaultPrevented && !form.hidden && text('name')==='Notebook','ignore blank submit')
input('draft','  Notes   2 ')
verify(form.fire('submit').defaultPrevented && get('name').textContent==='Notes   2' && form.hidden && doc.activeElement===button,'trim and save')
button.click()
input('draft','Discard me')
get('cancel').click()
verify(form.hidden && text('name')==='Notes   2' && doc.activeElement===button,'cancel')
button.click()
verify(field.value==='Notes   2','restore latest saved value')
input('draft','Scratch')
field.fire('keydown',{key:'Escape'})
verify(form.hidden && text('name')==='Notes   2' && doc.activeElement===button,'Escape')`
  }),
  page({
    task:'Location suggestions',
    prompt:'The city picker shows stale replies. On every input trim the query and call lookup once for nonempty text. Immediately clear old suggestions. Only the newest request may update the list, even when a query repeats. Clearing the field must invalidate pending requests. Show results separated by ", " or "No matches" for empty results. Keep aria-busy true on the results while waiting, false otherwise. Make results a polite live region in HTML.',
    markup:`<label for="city">City</label>
<input id="city">
<p id="results"></p>`,
    css:'#results { min-height: 2rem; }',
    args:', (query, done) => setTimeout(() => done(["London","Lisbon","Paris"].filter(s => s.toLowerCase().startsWith(query.toLowerCase()))), 150)',
    app:`// lookup(query, callback) supplies an array of names via callback.
export function mount(doc, lookup) {
  const input = doc.getElementById('city')
  const results = doc.getElementById('results')
  input.oninput = () => {
    lookup(input.value, names => { results.textContent = names.join(', ') })
  }
}`,
    tests:`const requests=[]
const busy=()=>get('results').ariaBusy
verify(get('results').ariaLive==='polite','accessible feedback')
mount(doc,(q,respond)=>requests.push({q,respond}))
verify(busy()==='false','idle on startup')
input('city',' Lo  ')
input('city','Pa')
input('city','Lo')
verify(requests.length===3 && requests[0].q==='Lo' && busy()==='true','trim requests and mark busy')
requests[0].respond(['Old'])
verify(!text('results') && busy()==='true','duplicate query race')
requests[2].respond(['London','Lodz'])
requests[1].respond(['Paris'])
verify(text('results')==='London, Lodz' && busy()==='false','no late overwrite')
input('city','zz')
verify(!text('results') && busy()==='true','remove previous suggestions')
requests[3].respond([])
verify(text('results')==='No matches' && busy()==='false','empty reply')
input('city','Li')
input('city','  ')
requests[4].respond(['Lisbon'])
verify(!text('results') && busy()==='false' && requests.length===5,'clear invalidates requests')`
  })
]

// Parse staged text as data. Never load its scripts, stylesheets or URLs in Node.
async function fixtureFor(workspace, task) {
  const elements = []
  let boot = false, linked = false
  const queue = [parse(workspace.read('index.html'))]
  while (queue.length) {
    const node = queue.pop(), children = node.childNodes || []
    for (const child of children) queue.push(child)
    if (!node.tagName) continue
    const attrs = Object.fromEntries(node.attrs.map(a => [a.name,a.value]))
    const text = children.map(c => c.value || '').join('')
    if (node.tagName === 'script' && attrs.type === 'module' && text.trim() === task.boot) boot = true
    if (node.tagName === 'link' && attrs.rel === 'stylesheet' && /^(\.\/)?style\.css$/.test(attrs.href)) linked = true
    if (attrs.id) elements.push({ tag:node.tagName, attrs, text })
  }
  if (!boot || !linked) throw Error('Missing stylesheet link or changed startup script')
  if (new Set(elements.map(el=>el.attrs.id)).size !== elements.length) throw Error('Duplicate control IDs')
  if (task.style) {
    const {code} = await transform(workspace.read('style.css'),{ loader:'css', minifyWhitespace:true, legalComments:'none' })
    if (!task.style(code)) throw Error('Expected state and default CSS declarations')
  }
  return "import { mount } from './app.js'\nconst fixture="+JSON.stringify(elements)+'\n'+dom+'\n'+task.tests
}

// Keep the hidden assertions entirely outside the agent's automatic checks.
export async function evaluate({ tasks:selection=tasks, ...options }) {
  const rows = []
  for (const task of selection) {
    const spec = { ...task }
    const result = await runProjects({
      ...options, tasks:[spec],
      runAgent:args => options.runAgent({ ...args, check:options.check }),
      check:async workspace => {
        const syntax = await options.check(workspace)
        if (syntax.ok) spec.tests = await fixtureFor(workspace, task)
        return syntax
      }
    })
    rows.push(...result)
  }
  return rows
}

