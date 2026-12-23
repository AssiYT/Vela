import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Workspace } from '../server/workspace.mjs'
import { History } from '../server/history.mjs'
import { listTakes, saveTake, restoreTake, deleteTake } from '../server/takes.mjs'

function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(tmp,'vela-takes-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-takes-[\w-]+$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  const root = path.join(dir,'project')
  fs.mkdirSync(root)
  const at = file => path.join(root,file)
  const put = (file,text) => fs.writeFileSync(at(file),text)
  return {dir,root,at,put,w:new Workspace(root),p:{id:'project',root}}
}

test('named alternatives survive history reload and replace only staged changes', t => {
  const {p,w,put,at,dir,root} = fixture(t)
  assert.deepEqual(listTakes(p),[])
  put('theme.css','original on disk')
  w.stage('theme.css','blue')
  w.stage('src/main.js','// α\r\n')
  const edits = w.changes()
  const blue = saveTake(p,w,'  Blue  ')
  assert.match(blue.id,/^[a-f0-9-]{36}$/)
  assert.equal(blue.name,'Blue')
  assert.equal(blue.files,2)
  assert.ok(Number.isSafeInteger(blue.time))
  assert.deepEqual(Object.keys(blue).sort(),['files','id','name','time'])
  assert.deepEqual(w.changes(),edits)
  assert.ok(!JSON.stringify(p.takes).includes('original on disk'))
  w.discard()
  w.stage('theme.css','gold')
  const gold = saveTake(p,w,'Gold')
  assert.deepEqual(listTakes(p),[gold,blue])
  const history = path.join(dir,'history.json')
  new History(history).save({projects:[p]})
  const [project] = new History(history).load().projects
  const workspace = new Workspace(root)
  workspace.stage('extra.txt','temporary draft')
  assert.deepEqual(restoreTake(project,workspace,blue.id),blue)
  assert.deepEqual(workspace.changes(),edits)
  restoreTake(project,workspace,gold.id)
  assert.deepEqual(workspace.changes(),[{path:'theme.css',before:'original on disk',after:'gold'}])
  assert.equal(fs.readFileSync(at('theme.css'),'utf8'),'original on disk')
  assert.deepEqual(fs.readdirSync(root),['theme.css'])
  assert.deepEqual(deleteTake(project,gold.id),gold)
  assert.deepEqual(listTakes(project),[blue])
  assert.equal(workspace.read('theme.css'),'gold')
  assert.throws(() => restoreTake(project,workspace,gold.id),/no longer/)
})

test('an empty take returns to disk without consuming undo', t => {
  const {p,w,put} = fixture(t)
  put('a.js','before')
  w.stage('a.js','applied')
  w.apply()
  const empty = saveTake(p,w,'Clean')
  assert.equal(empty.files,0)
  w.stage('new.js','draft')
  restoreTake(p,w,empty.id)
  assert.deepEqual(w.changes(),[])
  assert.ok(w.canUndo)
  assert.deepEqual(w.undo(),{count:1})
  assert.equal(w.read('a.js'),'before')
})

test('a stale save or partial restore retains the draft and previous read guards', t => {
  const {p,w,put} = fixture(t)
  put('a.js','A')
  put('b.js','B')
  put('c.js','C')
  w.stage('a.js','alternative A')
  w.stage('b.js','alternative B')
  const saved = saveTake(p,w,'One')
  put('b.js','external edit')
  const stale = w.changes()
  assert.throws(() => saveTake(p,w,'Stale'),/Changed on disk/)
  assert.deepEqual(w.changes(),stale)
  assert.deepEqual(listTakes(p),[saved])
  w.discard()
  w.read('c.js')
  w.stage('keep.js','do not touch')
  const previous = w.changes()
  put('c.js','outside')
  assert.throws(() => restoreTake(p,w,saved.id),/b\.js/)
  assert.deepEqual(w.changes(),previous)
  assert.throws(() => w.stage('c.js','overwrite'),/Changed on disk/)
})

test('a replaced, removed or newly created file blocks the entire take', t => {
  const {p,w,put,at} = fixture(t)
  put('app.js','same')
  w.stage('app.js','next')
  const update = saveTake(p,w,'Update')
  w.discard()
  w.stage('new.js','')
  const create = saveTake(p,w,'Create')
  fs.renameSync(at('app.js'),at('backup.js'))
  put('app.js','same')
  assert.throws(() => restoreTake(p,w,update.id),/Changed on disk/)
  fs.unlinkSync(at('app.js'))
  assert.throws(() => restoreTake(p,w,update.id),/Changed on disk/)
  put('new.js','already exists')
  assert.throws(() => restoreTake(p,w,create.id),/Changed on disk/)
  assert.deepEqual(w.changes(),[{path:'new.js',before:null,after:''}])
})

test('linked parents and newly sensitive source are refused', t => {
  const {p,w,put,at,dir} = fixture(t)
  w.stage('src/app.js','new')
  const linked = saveTake(p,w,'New folder')
  w.discard()
  put('index.js','safe')
  w.stage('index.js','updated')
  const edited = saveTake(p,w,'Original')
  fs.symlinkSync(dir,at('src'),process.platform === 'win32' ? 'junction' : 'dir')
  try { assert.throws(() => restoreTake(p,w,linked.id),/Linked|aliased/) }
  finally { fs.unlinkSync(at('src')) }
  put('index.js','const password = "blocked-value"')
  assert.throws(() => restoreTake(p,w,edited.id),/credentials/)
  assert.equal(w.read('index.js'),'updated')
})

test('damaged, cross-project and replaced-folder takes cannot be loaded', t => {
  const {p,w,at,root} = fixture(t)
  w.stage('sub/new.js','new')
  const saved = saveTake(p,w,'A')
  const bad = structuredClone(p)
  bad.takes[0].files[0].path = '../outside.js'
  assert.throws(() => restoreTake(bad,w,saved.id),/damaged/)
  bad.takes[0].files = []
  assert.throws(() => restoreTake(bad,w,saved.id),/damaged/)
  assert.throws(() => restoreTake({...p,id:'other'},w,saved.id),/different project/)
  assert.deepEqual(w.changes(),[{path:'sub/new.js',before:null,after:'new'}])
  fs.renameSync(root,root+'-old')
  fs.mkdirSync(root)
  assert.throws(() => restoreTake(p,new Workspace(root),saved.id),/different project/)
  assert.ok(!fs.existsSync(at('sub')))
})

test('invalid names and excess takes fail without evicting earlier takes', t => {
  const {p,w} = fixture(t)
  for (const name of [null,42,'',' ','a\nb','x'.repeat(65)]) assert.throws(() => saveTake(p,w,name),/name/)
  assert.deepEqual(listTakes(p),[])
  const saved = Array.from({length:6},(_,i) => saveTake(p,w,'Take '+i))
  assert.throws(() => saveTake(p,w,'Extra'),/six/)
  assert.deepEqual(listTakes(p),saved.reverse())
  assert.throws(() => deleteTake(p,'unknown'),/no longer/)
  deleteTake(p,saved[0].id)
  saveTake(p,w,'Replacement')
  assert.equal(listTakes(p).length,6)
})

test('per-take and per-project limits account for serialized UTF-8 bytes', t => {
  const {p,w} = fixture(t)
  const chunk = 'é'.repeat(256 * 1024)
  for (let i=0;i<4;i++) w.stage(i+'.txt',chunk)
  assert.throws(() => saveTake(p,w,'At limit before JSON'),/2 MiB/)
  w.stage('3.txt','')
  for (let i=0;i<5;i++) saveTake(p,w,'Large '+i)
  assert.throws(() => saveTake(p,w,'Too many bytes'),/8 MiB/)
  assert.equal(listTakes(p).length,5)
  assert.equal(w.changes().length,4)
})
