import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'

function project(t){
  const root=fs.mkdtempSync(join(tmpdir(),'vela-accept-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  return root
}

for(const change of ['external edit','same-text replacement','unchanged']){
  test('accepting a generated reversal after '+change,t=>{
    const root=project(t)
    const path=join(root,'a.js')
    fs.writeFileSync(path,'original')
    const live=new Workspace(root)
    live.stage('a.js','manual edit')
    const prior=live.changes()
    const {workspace,accept}=live.isolateDraft()
    workspace.stage('a.js','original')
    workspace.stage('b.js','generated')
    assert.deepEqual(live.changes(),prior)
    if(change==='unchanged'){
      accept()
      assert.deepEqual(live.changes(),[{path:'b.js',before:null,after:'generated'}])
    }else{
      if(change==='external edit')fs.writeFileSync(path,'external')
      else{
        fs.renameSync(path,path+'.old')
        fs.writeFileSync(path,'original')
      }
      assert.throws(accept,/Changed on disk.*a\.js/)
      assert.deepEqual(live.changes(),prior)
    }
    assert.equal(fs.readFileSync(path,'utf8'),change==='external edit'?'external':'original')
    assert.equal(fs.existsSync(join(root,'b.js')),false)
  })
}

test('a generated reversal and restage cannot adopt a replacement for the original base',t=>{
  const root=project(t),path=join(root,'a.js')
  fs.writeFileSync(path,'original')
  const live=new Workspace(root)
  live.stage('a.js','manual')
  const {workspace,accept}=live.isolateDraft()
  workspace.stage('a.js','original')
  fs.renameSync(path,path+'.old')
  fs.writeFileSync(path,'original')
  workspace.read('a.js')
  workspace.stage('a.js','generated')
  assert.throws(accept,/Changed on disk/)
  assert.equal(live.read('a.js'),'manual')
})

for(const op of ['apply','undo'])for(const external of [false,true]){
  test('reply rewind after two failed '+op+' attempts '+(external?'rejects a replacement':'keeps the original manual draft'),t=>{
    const root=project(t),a=join(root,'a.js'),b=join(root,'b.js')
    for(const file of [a,b])fs.writeFileSync(file,'original')
    const w=new Workspace(root)
    if(op==='undo'){
      w.stage('b.js','applied')
      w.stage('a.js','applied')
      w.apply()
    }
    w.stage('a.js','manual')
    const before=w.checkpoint(),{workspace,accept}=w.isolateDraft()
    workspace.stage('a.js',op==='undo'?'applied':'generated')
    if(op==='apply')workspace.stage('b.js','generated')
    accept()
    const after=w.checkpoint(),pending=w.changes()
    const rename=fs.renameSync
    const lock=t.mock.method(fs,'renameSync',(from,to)=>{
      if(to===b)throw Error('locked')
      rename(from,to)
    })
    for(let i=0;i<2;i++)assert.throws(()=>w[op](),/locked/)
    lock.mock.restore()
    if(external){
      rename(a,a+'.old')
      fs.copyFileSync(a+'.old',a)
      assert.throws(()=>before.restoreIfCurrent(after),/Changed on disk/)
      assert.deepEqual(w.changes(),pending)
    }else{
      before.restoreIfCurrent(after)
      assert.equal(w.read('a.js'),'manual')
      w.stage('a.js','another edit')
      w.apply()
      assert.equal(fs.readFileSync(a,'utf8'),'another edit')
    }
  })
}
