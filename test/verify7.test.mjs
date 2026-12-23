import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Workspace} from '../server/workspace.mjs'
import {saveTake,restoreTake} from '../server/takes.mjs'

for(const op of ['apply','undo'])for(const kind of ['edit','rename']){
  test(op+' protects an external '+kind+' during its last verification read',t=>{
    const root=fs.mkdtempSync(join(tmpdir(),'vela-verify-'))
    t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
    const file=join(root,'app.js')
    const w=new Workspace(root)
    if(op==='apply')fs.writeFileSync(file,'original')
    w.stage('app.js','draft')
    if(op==='undo')w.apply()
    // Apply preflights, reads before writing a temporary file, and checks
    // the destination once more before rename. Undo removes a created file.
    let remaining=op==='apply'?3:2
    const read=fs.readSync
    const hook=t.mock.method(fs,'readSync',(...args)=>{
      const count=read(...args)
      if(--remaining===0){
        if(kind==='rename')fs.renameSync(file,file+'.old')
        fs.writeFileSync(file,'new external text')
      }
      return count
    })
    assert.throws(()=>w[op](),/Changed on disk/)
    hook.mock.restore()
    assert.equal(remaining,0)
    assert.equal(fs.readFileSync(file,'utf8'),'new external text')
    if(op==='apply')assert.equal(w.changes()[0].after,'draft')
    else assert.equal(w.canUndo,true)
  })
}

test('new files stay bound to the existing folder where they were staged',t=>{
  const root=fs.mkdtempSync(join(tmpdir(),'vela-parent-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const folder=join(root,'src'),archive=join(root,'archive'),w=new Workspace(root)
  fs.mkdirSync(folder)
  w.stage('src/new.js','draft')
  w.stage('assets/logo.svg','logo')
  const saved=w.exportPending()
  const project={id:'project',root:w.root}
  const take=saveTake(project,w,'First design')
  fs.renameSync(folder,archive)
  for(const replaced of [false,true]){
    if(replaced)fs.mkdirSync(folder)
    assert.throws(()=>w.apply(),/Changed on disk/)
    assert.throws(()=>w.stage('src/new.js','overwrite'),/Changed on disk/)
    assert.throws(()=>w.editorSnapshot('src/new.js'),/Changed on disk/)
    assert.equal(fs.existsSync(folder),replaced)
    assert.equal(new Workspace(root).importPending(saved),false)
    assert.throws(()=>restoreTake(project,new Workspace(root),take.id),/Changed on disk/)
    assert.deepEqual(w.exportPending(),saved)
  }
  fs.rmdirSync(folder)
  fs.renameSync(archive,folder)
  fs.mkdirSync(join(root,'assets'))
  const restored=new Workspace(root)
  assert.equal(restored.importPending(saved),true)
  assert.equal(restoreTake(project,restored,take.id).files,2)
  assert.equal(restored.apply().count,2)
})

test('a folder swap during final file lookup cannot redirect a creation',t=>{
  const root=fs.mkdtempSync(join(tmpdir(),'vela-redirect-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const w=new Workspace(root),folder=join(w.root,'src'),file=join(folder,'new.js')
  fs.mkdirSync(folder)
  w.stage('src/new.js','draft')
  const stat=fs.lstatSync
  let probes=0
  t.mock.method(fs,'lstatSync',(name,...args)=>{
    const info=stat(name,...args)
    if(name===file&&++probes===2){
      fs.renameSync(folder,join(root,'archive'))
      fs.mkdirSync(folder)
    }
    return info
  })
  assert.throws(()=>w.apply(),/Changed on disk/)
  assert.equal(fs.existsSync(file),false)
  assert.equal(w.changes()[0].after,'draft')
})

test('a saved draft stays bound to its original project after a folder is replaced',t=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'vela-folder-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:4}))
  const root=join(dir,'project'),archive=join(dir,'archive')
  fs.mkdirSync(root)
  fs.writeFileSync(join(root,'a.js'),'before')
  const source=new Workspace(root)
  source.stage('new.js','draft')
  source.stage('a.js','after')
  const saved=JSON.parse(JSON.stringify(source.exportPending()))
  fs.renameSync(root,archive)
  fs.mkdirSync(root)
  fs.renameSync(join(archive,'a.js'),join(root,'a.js'))
  const replacement=new Workspace(root)
  for(const entry of saved)assert.equal(replacement.importPending([entry]),false)
  assert.deepEqual(replacement.changes(),[])
  fs.renameSync(join(root,'a.js'),join(archive,'a.js'))
  fs.rmdirSync(root)
  fs.renameSync(archive,root)
  const original=new Workspace(root)
  assert.equal(original.importPending(saved),true)
  assert.deepEqual(original.changes(),source.changes())
})

for(const concurrent of [false,true]){
  test('late close failure '+(concurrent?'preserves an external edit':'rolls back a new file and permits retry'),t=>{
    const root=fs.mkdtempSync(join(tmpdir(),'vela-close-'))
    t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
    const file=join(root,'new.js'),first=join(root,'first.js'),w=new Workspace(root)
    fs.writeFileSync(first,'before')
    w.stage('first.js','after')
    w.stage('new.js','draft')
    const open=fs.openSync,close=fs.closeSync
    let writing
    t.mock.method(fs,'openSync',(name,flags,...rest)=>{
      const fd=open(name,flags,...rest)
      if(name===file&&flags==='wx+')writing=fd
      return fd
    })
    const hook=t.mock.method(fs,'closeSync',fd=>{
      close(fd)
      if(fd===writing){
        writing=undefined
        if(concurrent)fs.writeFileSync(file,'external')
        throw Error('close failed')
      }
    })
    assert.throws(()=>w.apply(),concurrent?/Rollback incomplete.*new.js/:/close failed/)
    hook.mock.restore()
    assert.equal(fs.readFileSync(first,'utf8'),'before')
    assert.equal(fs.existsSync(file),concurrent)
    assert.equal(w.changes().length,2)
    if(concurrent)assert.equal(fs.readFileSync(file,'utf8'),'external')
    else assert.equal(w.apply().count,2)
  })
}

test('a completed replacement stays undoable when its retired temp path is inaccessible',t=>{
  const root=fs.mkdtempSync(join(tmpdir(),'vela-rename-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const file=join(root,'a.js'),w=new Workspace(root)
  fs.writeFileSync(file,'before')
  w.stage('a.js','after')
  const rename=fs.renameSync,stat=fs.lstatSync
  let retired
  t.mock.method(fs,'renameSync',(from,to)=>{rename(from,to);retired=from})
  t.mock.method(fs,'lstatSync',(name,...args)=>{
    if(name===retired)throw Error('access denied')
    return stat(name,...args)
  })
  assert.equal(w.apply().count,1)
  assert.equal(w.undo().count,1)
  assert.equal(fs.readFileSync(file,'utf8'),'before')
})

for(const [kind,external] of [['partial UTF-8',null],['different bytes','xy'],['longer matching prefix','🍁 generated']]){
  test('failed creation cleans only its own bytes with '+kind,t=>{
    const root=fs.mkdtempSync(join(tmpdir(),'vela-creation-'))
    t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
    const file=join(root,'new.js'),w=new Workspace(root)
    w.stage('new.js','🍁 generated content')
    const write=fs.writeFileSync
    const hook=t.mock.method(fs,'writeFileSync',(to,...rest)=>{
      if(typeof to!=='number')return write(to,...rest)
      fs.writeSync(to,Buffer.from('🍁').subarray(0,2))
      if(external)write(file,external)
      throw Error('disk full')
    })
    assert.throws(()=>w.apply(),/disk full/)
    hook.mock.restore()
    assert.equal(fs.existsSync(file),!!external)
    if(external)assert.equal(fs.readFileSync(file,'utf8'),external)
    assert.equal(w.changes()[0].after,'🍁 generated content')
  })
}
