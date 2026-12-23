import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {exploreDraft} from '../server/explore-draft.mjs'

function fixture(t,html='<script src="first.js"></script>'){
  const dir=fs.mkdtempSync(join(tmpdir(),'vela-explore-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const write=(name,text)=>fs.writeFileSync(join(dir,name),text)
  write('index.html',html)
  write('first.js','document.title="Saved"')
  write('internal.txt','hidden')
  const w=new Workspace(dir),ctl=new AbortController()
  const run=(check,current=()=>true)=>exploreDraft(w,check,ctl.signal,current)
  return {w,write,run,ctl}
}
const result={state:'changed',detail:'A control disappeared.',checks:2}

test('only reachable files are passed, using independent saved and draft graphs',async t=>{
  const {w,run,ctl}=fixture(t)
  w.stage('index.html','<script src="second.js"></script>')
  w.stage('second.js','document.title="Draft"')
  const staged=w.exportPending()
  w.read=w.editorSnapshot=()=>assert.fail('must not change editor read state')
  assert.deepEqual(await run(async({before,after,signal})=>{
    assert.equal(signal,ctl.signal)
    assert.deepEqual(Object.keys(before.files).sort(),['first.js','index.html'])
    assert.deepEqual(Object.keys(after.files).sort(),['index.html','second.js'])
    assert.equal(after.preview.entry,'index.html')
    return {...result,extra:'discard'}
  }),result)
  assert.deepEqual(w.exportPending(),staged)
})

test('bundles each version of a nested module separately',async t=>{
  const {w,run,write}=fixture(t,'<script type="module" src="first.js"></script>')
  write('first.js','import {text} from "./data.js"; document.title=text')
  write('data.js','export const text="Earlier"')
  w.stage('data.js','export const text="Later"')
  assert.deepEqual(await run(({before,after})=>{
    assert.match(before.preview.bundles['first.js'].code,/Earlier/)
    assert.match(after.preview.bundles['first.js'].code,/Later/)
    return result
  }),result)
})

test('missing, remote, protected and identical pages skip inspection',async t=>{
  for(const src of ['missing.js','https://invalid.example/test.js','private/test.js','first.js']){
    const {w,run}=fixture(t)
    if(src==='first.js')w.stage('internal.txt','other')
    else w.stage('index.html','<script src="'+src+'"></script>')
    const row=await run(()=>assert.fail('no page should run'))
    assert.equal(row.state,'uncertain')
    assert.equal(row.checks,0)
  }
})

test('revalidate saved-only dependencies, pending paths, project selection and cancellation',async t=>{
  for(const kind of ['old','new','staged','switch','abort']){
    const {w,write,run,ctl}=fixture(t)
    w.stage('index.html','<p>New page</p>')
    w.stage('extra.md','notes')
    let active=true
    await assert.rejects(run(async()=>{
      if(kind==='old')write('first.js','// different')
      if(kind==='new')write('extra.md','conflict')
      if(kind==='staged')w.stage('another.md','other')
      if(kind==='switch')active=false
      if(kind==='abort')ctl.abort(Error('Cancelled'))
      return result
    },()=>active),kind==='abort'?/Cancelled/:/changed/i)
  }
})
