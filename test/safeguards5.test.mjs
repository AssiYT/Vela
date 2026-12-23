import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {Workspace} from '../server/workspace.mjs'
import {saveTake,restoreTake} from '../server/takes.mjs'

function fixture(t) {
  const tmp=fs.realpathSync.native(os.tmpdir())
  const root=fs.mkdtempSync(path.join(tmp,'vela-guards-'))
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync.native(root)),tmp)
    assert.match(path.basename(root),/^vela-guards-[\w-]+$/)
    fs.rmSync(root,{recursive:true,force:true})
  })
  const at=name=>path.join(root,name)
  const read=name=>fs.readFileSync(at(name),'utf8')
  const put=(name,body)=>fs.writeFileSync(at(name),body)
  // Keep the old file alive so the filesystem cannot immediately reuse its ID.
  const replace=(name,body=read(name))=>{
    fs.renameSync(at(name),at('other-'+name))
    put(name,body)
  }
  return {root,at,read,put,replace,w:new Workspace(root),project:{id:'local',root}}
}

for(const created of [true,false])test('live undo protects an externally replaced '+(created?'new':'existing')+' file',t=>{
  const {w,root,put,read,replace}=fixture(t)
  if(!created)put('a.js','before')
  w.stage('a.js','committed')
  w.stage('b.js','keep this too')
  w.apply()
  const undo=w.exportUndo()
  replace('a.js')
  assert.throws(()=>w.undo(),/Changed on disk/)
  assert.equal(read('a.js'),'committed')
  assert.equal(read('b.js'),'keep this too')
  assert.deepEqual(w.exportUndo(),undo)
  assert.equal(new Workspace(root).importUndo(w.exportUndo()),false)
})

test('a same-text replacement after staging blocks restage, comparison, take save and apply without losing unrelated changes',t=>{
  const {w,put,replace,read,project}=fixture(t)
  put('theme.css','base')
  put('main.js','old')
  w.stage('main.js','unrelated edit')
  w.stage('theme.css','alt')
  const draft=w.changes()
  replace('theme.css')
  assert.throws(()=>w.stage('theme.css','another alternative'),/Changed on disk/)
  assert.throws(()=>w.readOriginal('theme.css'),/Changed on disk/)
  assert.throws(()=>saveTake(project,w,'Alternative'),/Changed on disk/)
  assert.throws(()=>w.apply(),/Changed on disk/)
  assert.deepEqual(w.changes(),draft)
  assert.equal(read('main.js'),'old')
  assert.equal(read('theme.css'),'base')
  // The user can retry after explicitly discarding and reading the replacement.
  w.discard()
  assert.equal(w.read('theme.css'),'base')
  w.stage('theme.css','fresh')
  assert.deepEqual(w.apply(),{count:1})
  assert.equal(read('theme.css'),'fresh')
})

test('a take restored onto its original files stays guarded against later replacements',t=>{
  const {w,put,replace,read,project}=fixture(t)
  put('theme.css','base')
  w.stage('theme.css','blue')
  const saved=saveTake(project,w,'Blue')
  w.stage('theme.css','green')
  restoreTake(project,w,saved.id)
  replace('theme.css')
  assert.throws(()=>w.apply(),/Changed on disk/)
  assert.equal(read('theme.css'),'base')
  assert.equal(w.read('theme.css'),'blue')
})

test('rollback preserves a same-content external replacement during a failing batch',t=>{
  const {w,put,read,at,replace}=fixture(t)
  put('b.js','before')
  w.stage('a.js','draft A')
  w.stage('b.js','draft B')
  const rename=fs.renameSync
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===at('b.js')){
      replace('a.js')
      throw Error('Simulated disk failure')
    }
    return rename(from,to)
  })
  assert.throws(()=>w.apply(),/Rollback incomplete.*a\.js/)
  assert.equal(read('a.js'),'draft A')
  assert.equal(read('b.js'),'before')
  assert.equal(w.changes().length,2)
})

test('a failed replacement followed by successful rollback permits retry without losing the previous undo',t=>{
  const {w,put,read,at}=fixture(t)
  put('a.js','A')
  put('b.js','B')
  w.stage('a.js','first apply')
  w.apply()
  w.stage('a.js','next A')
  w.stage('b.js','next B')
  const rename=fs.renameSync
  const mock=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===at('b.js'))throw Error('Simulated disk failure')
    return rename(from,to)
  })
  assert.throws(()=>w.apply(),/Simulated disk failure/)
  mock.mock.restore()
  assert.equal(read('a.js'),'first apply')
  assert.equal(read('b.js'),'B')
  assert.equal(w.changes().length,2)
  assert.equal(w.readOriginal('a.js'),'first apply')
  w.discard()
  assert.deepEqual(w.undo(),{count:1})
  assert.equal(read('a.js'),'A')
})

test('a failed multi-file undo can be retried after rollback, including a recreated file',t=>{
  const {w,put,read,at}=fixture(t)
  put('a.js','A')
  w.stage('a.js','first apply')
  w.stage('new.js','new')
  w.apply()
  const rename=fs.renameSync
  const mock=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===at('a.js'))throw Error('Temporarily locked')
    return rename(from,to)
  })
  assert.throws(()=>w.undo(),/Temporarily locked/)
  mock.mock.restore()
  assert.equal(read('a.js'),'first apply')
  assert.equal(read('new.js'),'new')
  assert.deepEqual(w.undo(),{count:2})
  assert.equal(read('a.js'),'A')
  assert.equal(fs.existsSync(at('new.js')),false)
})

test('stored drafts retain identity across a restart and older drafts still restore with content checks',t=>{
  const {w,root,put,replace}=fixture(t)
  put('theme.css','base')
  w.stage('new.js','draft')
  w.stage('theme.css','blue')
  const saved=JSON.parse(JSON.stringify(w.exportPending()))
  const old=w.changes()
  assert.equal(saved[0].baseId,null)
  assert.equal(typeof saved[1].baseId,'string')
  assert.deepEqual(Object.keys(old[1]).sort(),['after','before','path'])
  const loaded=new Workspace(root)
  assert.equal(loaded.importPending(saved),true)
  assert.deepEqual(loaded.changes(),old)
  assert.deepEqual(loaded.exportPending(),saved)
  assert.equal(loaded.importPending([]),false)
  assert.deepEqual(loaded.changes(),old)
  replace('theme.css')
  const stale=new Workspace(root)
  assert.equal(stale.importPending(saved),false)
  assert.deepEqual(stale.changes(),[])
  assert.equal(stale.importPending(old),true)
  put('theme.css','external')
  const changed=new Workspace(root)
  assert.equal(changed.importPending(old),false)
  assert.deepEqual(changed.changes(),[])
})

test('read and search detect same-text replacements, while deliberate rereading permits a fresh edit',t=>{
  const {w,put,replace}=fixture(t)
  put('a.js','one')
  put('b.js','two')
  w.read('a.js')
  assert.equal(w.search('two').length,1)
  for(const name of ['a.js','b.js']){
    replace(name)
    w.inspect(name)
    w.readOriginal(name)
    assert.throws(()=>w.stage(name,'stale'),/Changed on disk/)
    w.read(name)
    w.stage(name,'fresh')
  }
  assert.deepEqual(w.apply(),{count:2})
})

test('guarded rewind restores only the prior draft, preserving earlier changes, read guards and disk undo',t=>{
  const {w,at,put,read}=fixture(t)
  put('theme.css','base')
  put('external.js','original')
  w.stage('theme.css','applied')
  w.apply()
  const undo=w.exportUndo()
  w.stage('manual.js','manual')
  w.stage('theme.css','red')
  const original=w.changes(), before=w.checkpoint()
  w.stage('theme.css','blue')
  w.stage('new.js','agent work')
  const after=w.checkpoint(), latest=w.changes()
  w.read('external.js')
  put('external.js','external edit')
  before.restoreIfCurrent(after)
  assert.deepEqual(w.changes(),original)
  assert.deepEqual(w.exportUndo(),undo)
  assert.throws(()=>w.stage('external.js','stale'),/Changed on disk/)
  assert.throws(()=>before.restoreIfCurrent(after),/draft changed/)
  assert.equal(read('theme.css'),'applied')
  assert.equal(fs.existsSync(at('new.js')),false)
  // Reverting a failed persistence attempt also restores the retry guard.
  after()
  assert.deepEqual(w.changes(),latest)
  before.restoreIfCurrent(after)
  assert.deepEqual(w.changes(),original)
})

test('guarded rewind rejects another workspace, edits followed by discard, and restored takes',t=>{
  const {w,root,project}=fixture(t)
  const before=w.checkpoint()
  w.stage('a.js','one')
  const after=w.checkpoint()
  const saved=saveTake(project,w,'One')
  assert.throws(()=>before.restoreIfCurrent(new Workspace(root).checkpoint()),/draft changed/)
  restoreTake(project,w,saved.id)
  assert.throws(()=>before.restoreIfCurrent(after),/draft changed/)
  const next=w.checkpoint()
  w.discard()
  const empty=w.checkpoint()
  w.stage('b.js','two')
  w.discard()
  assert.throws(()=>next.restoreIfCurrent(empty),/draft changed/)
  assert.deepEqual(w.changes(),[])
})

test('guarded rewind validates every original and current draft file before changing the overlay',t=>{
  const {w,put,replace}=fixture(t)
  put('previous.js','base')
  w.stage('previous.js','older edit')
  const before=w.checkpoint()
  w.stage('previous.js','base')
  w.stage('current.js','staged new')
  const after=w.checkpoint(), latest=w.changes()
  put('current.js','external creation')
  assert.throws(()=>before.restoreIfCurrent(after),/current\.js/)
  assert.deepEqual(w.changes(),latest)
  fs.unlinkSync(path.join(w.root,'current.js'))
  replace('previous.js')
  assert.throws(()=>before.restoreIfCurrent(after),/previous\.js/)
  assert.deepEqual(w.changes(),latest)
})

test('a rejected batch leaves a previously valid response checkpoint usable',t=>{
  const {w}=fixture(t)
  const before=w.checkpoint()
  w.stage('a.js','first')
  const after=w.checkpoint()
  assert.throws(()=>w.stageBatch([{path:'a.js',content:'too late'},{path:'../private.js',content:'bad path'}]))
  before.restoreIfCurrent(after)
  assert.deepEqual(w.changes(),[])
})

test('a same-text replacement after batch preflight stops the later write and rolls back earlier files',t=>{
  const {w,root,put,read,at,replace}=fixture(t)
  put('a.js','one')
  put('b.js','two')
  w.stage('a.js','new A')
  w.stage('b.js','new B')
  const original=w.changes()
  const rename=fs.renameSync
  let swapped=false
  t.mock.method(fs,'renameSync',(from,to)=>{
    rename(from,to)
    if(to===at('a.js')&&!swapped){
      swapped=true
      replace('b.js')
    }
  })
  assert.throws(()=>w.apply(),/Changed on disk.*b\.js/)
  assert.equal(read('a.js'),'one')
  assert.equal(read('b.js'),'two')
  assert.deepEqual(w.changes(),original)
  assert.equal(new Workspace(root).importPending(w.exportPending()),false)
})

test('a failed creation cannot unlink an external replacement during cleanup',t=>{
  const {w,put,read,at}=fixture(t)
  const write=fs.writeFileSync
  w.stage('fresh.js','draft')
  t.mock.method(fs,'writeFileSync',(to,...rest)=>{
    if(typeof to==='number'){
      fs.renameSync(at('fresh.js'),at('interrupted.js'))
      put('fresh.js','external')
      throw Error('Interrupted write')
    }
    return write(to,...rest)
  })
  assert.throws(()=>w.apply(),/Interrupted write/)
  assert.equal(read('fresh.js'),'external')
  assert.equal(w.read('fresh.js'),'draft')
})
