import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluate, tasks } from '../bench/interface.mjs'
import { check } from '../server/checks.mjs'
import { Workspace } from '../server/workspace.mjs'

// Handwritten patches run as guest modules via the same isolated evaluator as candidates.
const solutions = [
  {
    html: s=>s.replace('id="help"','id="help" aria-controls="answer" aria-expanded="false"').replace('id="answer"','id="answer" hidden'),
    css:'[hidden] { display: none !important; }',
    app:`export function mount(doc) {
      const button=doc.getElementById('help'), box=doc.getElementById('answer')
      button.onclick=()=>{ box.hidden=!box.hidden; button.setAttribute('aria-expanded',!box.hidden) }
      doc.addEventListener('keydown',e=>{ if(e.key==='Escape' && !box.hidden) { button.click(); button.focus() } })
    }`
  },
  {
    html:s=>s.replaceAll('<button id=', '<button type="button" id=').replace('<output ', '<output aria-live="polite" '),
    app:`export function mount(doc) {
      const down=doc.getElementById('minus'), up=doc.getElementById('plus'), out=doc.getElementById('total')
      let n=1
      function draw() {
        down.disabled=n===1; up.disabled=n===6
        doc.getElementById('count').textContent=n
        out.textContent='$'+(n*Number(out.dataset.cents)/100).toFixed(2)
      }
      down.onclick=()=>{ n--; draw() }
      up.onclick=()=>{ n++; draw() }
      draw()
    }`
  },
  {
    html:s=>s.replace('maxlength="40"','aria-describedby="remaining"').replace('<span ', '<span aria-live="polite" '),
    app:`export function mount(doc) {
      const bio=doc.getElementById('bio')
      bio.oninput=()=>{
        const n=40-Array.from(bio.value).length
        doc.getElementById('remaining').textContent=n
        doc.getElementById('save').disabled=n<0||!bio.value.trim()
      }
      bio.oninput()
    }`
  },
  {
    css:'[data-motion="off"] .ring { animation: none; }',
    app:`export function mount(doc, storage) {
      const button=doc.getElementById('quiet'), stage=doc.getElementById('stage')
      let quiet=false
      try { quiet=storage.getItem('motion')==='off' } catch {}
      function draw(){ button.ariaPressed=quiet; stage.dataset.motion=quiet?'off':'on' }
      button.onclick=()=>{ quiet=!quiet; draw(); try { storage.setItem('motion',stage.dataset.motion) } catch {} }
      draw()
    }`
  },
  {
    html:s=>s.replace('<form ', '<form hidden ').replace('id="cancel"','id="cancel" type="button"'),
    app:`export function mount(doc) {
      const get=id=>doc.getElementById(id)
      const form=get('rename'), title=get('name'), button=get('edit'), field=get('draft')
      button.onclick=()=>{ form.hidden=false; field.value=title.textContent; field.focus() }
      function close(){ form.hidden=true; button.focus() }
      form.addEventListener('submit',e=>{ e.preventDefault(); if(field.value.trim()){title.textContent=field.value.trim(); close()} })
      get('cancel').onclick=close
      field.onkeydown=e=>{ if(e.key==='Escape')close() }
    }`
  },
  {
    html:s=>s.replace('<p ', '<p aria-live="polite" '),
    app:`export function mount(doc, lookup) {
      const out=doc.getElementById('results'), field=doc.getElementById('city')
      let revision=0
      out.ariaBusy='false'
      field.oninput=()=>{
        const query=field.value.trim(), current=++revision
        out.textContent=''
        out.ariaBusy=query?'true':'false'
        if(query)lookup(query,names=>{
          if(current!==revision)return
          out.textContent=names.join(', ')||'No matches'
          out.ariaBusy='false'
        })
      }
    }`
  }
]

for (const variant of ['unchanged', 'controls only', 'script only', 'complete']) {
  test('Interface holdout with '+variant+' patches', async () => {
    let n=0
    const rows = await evaluate({ check, Workspace, runAgent:async ({workspace, check:agentCheck})=>{
      const fix=solutions[n++]
      if(variant==='complete'||variant==='controls only') {
        if(fix.html)workspace.stage('index.html',fix.html(workspace.read('index.html')))
        if(fix.css)workspace.stage('style.css',workspace.read('style.css')+fix.css)
      }
      if(variant==='script only'||variant==='complete')workspace.stage('app.js',fix.app)
      else workspace.stage('app.js', workspace.read('app.js')+'\n// unchanged script')
      // Visible checks assess syntax only. They must never expose the hidden tests.
      assert.equal(agentCheck,check)
      assert.equal((await agentCheck(workspace)).ok,true)
    }})
    assert.equal(rows.length,6)
    for (const row of rows) assert.equal(row.passed,variant==='complete',row.task+' '+row.detail)
  })
}

test('Paired runner can request one interface task with per-turn metrics',async()=>{
  const [result,...others] = await evaluate({ tasks:[tasks[0]], check, Workspace, runAgent:async ({emit})=>{
    emit({type:'usage',stats:{input:120,output:25}})
    emit({type:'tool',id:'trial',name:'Examples',status:'running'})
    emit({type:'tool',id:'trial',name:'Examples',status:'done',detail:'2 passed'})
  }})
  assert.equal(others.length,0)
  assert.equal(result.task,tasks[0].task)
  assert.equal(result.calls,1)
  assert.equal(result.input,120)
  assert.equal(result.output,25)
  assert.equal(result.tools,1)
  assert.deepEqual(result.examples,['2 passed'])
  assert.equal(result.passed,false)
})

