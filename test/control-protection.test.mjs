import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {exploreDraft} from '../server/explore-draft.mjs'

test('only offer protected candidates and revalidate their extra dependencies before staging',async t=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'vela-control-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const write=(path,text)=>fs.writeFileSync(join(dir,path),text)
  const saved='document.title="Saved"',draft='document.title="Draft"'
  write('index.html','<script src="app.js"></script>')
  write('app.js',saved)
  write('rules.js','export const min=1')
  const w=new Workspace(dir)
  w.stage('app.js',draft)
  w.stage('notes.md','unrelated')
  const pending=w.exportPending()
  let offer,calls=0,rechecks=0,allowed=false
  const guard=async(candidate,path)=>{
    assert.notEqual(candidate,w)
    assert.equal(path,'app.js')
    assert.equal(candidate.inspect(path),saved)
    calls++
    if(!allowed)throw Error('Protected example failed.')
    const rules=candidate.inspect('rules.js')
    return ()=>{
      rechecks++
      if(candidate.inspect('rules.js')!==rules)throw Error('Protected dependency changed.')
    }
  }
  const inspect=async({lookForFix})=>{
    await lookForFix(async input=>input.files['app.js']===saved)
    return {state:'changed',detail:'Changed title',checks:1}
  }
  const run=()=>exploreDraft(w,inspect,new AbortController().signal,()=>true,x=>{offer=x},guard)
  await run()
  assert.ok(calls>0)
  assert.equal(offer,undefined)
  allowed=true
  await run()
  assert.equal(offer.content,saved)
  assert.ok(rechecks>0)
  write('rules.js','export const min=2')
  assert.throws(offer.confirm,/Protected dependency changed/)
  assert.deepEqual(w.exportPending(),pending)
})
