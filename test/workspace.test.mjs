import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Workspace } from '../server/workspace.mjs'

function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(tmp,'vela-workspace-'))
  const root = path.join(dir,'project')
  fs.mkdirSync(root)
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-workspace-[\w-]+$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  const at = name => path.join(root,name)
  const put = (name, s) => {
    fs.mkdirSync(path.dirname(at(name)),{recursive:true})
    fs.writeFileSync(at(name),s)
  }
  const read = name => fs.readFileSync(at(name),'utf8')
  return { ws:new Workspace(root), at, put, read, root, dir }
}

test('stages and searches the overlay, applies and restores all files', t => {
  const { ws, at, put, read, root } = fixture(t)
  assert.equal(ws.name,'project')
  assert.equal(ws.root,root)
  const old = '\ufeffα\r\noriginal'
  put('app.js',old)
  assert.equal(ws.read('app.js'),old)
  ws.stage('app.js','new')
  ws.stage('src\\lib\\helper.ts','const x=1\r\n// NEW text')
  assert.equal(read('app.js'),old)
  assert.equal(fs.existsSync(at('src')),false)
  assert.deepEqual(ws.list(),['app.js','src/lib/helper.ts'])
  assert.equal(ws.read('app.js'),'new')
  assert.deepEqual(ws.search('original'),[])
  assert.deepEqual(ws.search('new'),[
    { path:'app.js',line:1,text:'new' },
    { path:'src/lib/helper.ts',line:2,text:'// NEW text' }
  ])
  ws.changes()[0].after = 'tampered'
  assert.deepEqual(ws.changes(),[
    {path:'app.js',before:old,after:'new'},
    {path:'src/lib/helper.ts',before:null,after:'const x=1\r\n// NEW text'}
  ])
  assert.deepEqual(ws.apply(),{count:2})
  assert.equal(read('app.js'),'new')
  assert.equal(read('src/lib/helper.ts'),'const x=1\r\n// NEW text')
  assert.deepEqual(ws.changes(),[])
  assert.deepEqual(ws.undo(),{count:2})
  assert.equal(read('app.js'),old)
  assert.equal(fs.existsSync(at('src')),false)
  assert.deepEqual(ws.undo(),{count:0})
})

test('batches are all-or-nothing, unchanged edits drop out, discard leaves disk untouched', t => {
  const { ws, put, read } = fixture(t)
  put('index.html','A')
  ws.stage('index.html','B')
  assert.throws(() => ws.stageBatch([
    {path:'index.html',content:'C'},
    {path:'dir/new.css',content:'D'},
    {path:'../private.txt',content:'E'}
  ]))
  assert.deepEqual(ws.changes(),[{path:'index.html',before:'A',after:'B'}])
  assert.deepEqual(ws.stageBatch([
    {path:'index.html',content:'A'},
    {path:'main.js',content:''}
  ]),{count:1})
  assert.throws(() => ws.stage('main.js/sub.js','X'))
  ws.discard()
  assert.deepEqual(ws.list(),['index.html'])
  assert.equal(read('index.html'),'A')
  assert.deepEqual(ws.apply(),{count:0})
})

test('rejects stale reads and search results, including a file created after a miss', t => {
  const { ws, put, read } = fixture(t)
  put('a.js','one')
  ws.read('a.js')
  put('a.js','two')
  assert.throws(() => ws.stage('a.js','three'),/Changed on disk/)
  assert.equal(ws.read('a.js'),'two')
  ws.stage('a.js','three')
  ws.discard()
  assert.equal(ws.search('two').length,1)
  put('a.js','four')
  assert.throws(() => ws.stage('a.js','five'),/Changed on disk/)
  assert.equal(read('a.js'),'four')
  assert.throws(() => ws.read('b.js'),{code:'ENOENT'})
  put('b.js','new')
  assert.throws(() => ws.stage('b.js','replacement'),/Changed on disk/)
})

test('preflights all paths before apply or undo, preserving other changes on disk', t => {
  const { ws, at, put, read } = fixture(t)
  put('a.js','one')
  ws.stage('a.js','two')
  ws.stage('src/b.js','three')
  put('src/b.js','external')
  assert.throws(() => ws.apply(),/Changed on disk/)
  assert.equal(read('a.js'),'one')
  assert.equal(read('src/b.js'),'external')
  assert.equal(ws.changes().length,2)
  fs.unlinkSync(at('src/b.js'))
  ws.apply()
  ws.stage('c.js','draft')
  assert.throws(() => ws.undo(),/discard/)
  ws.discard()
  put('a.js','outside')
  assert.throws(() => ws.undo(),/Changed on disk/)
  assert.equal(read('src/b.js'),'three')
  assert.equal(read('a.js'),'outside')
})

test('undo preserves externally added files and the latest checkpoint across an empty apply', t => {
  const {ws, put, read} = fixture(t)
  ws.stage('x.js','first')
  ws.apply()
  ws.stage('x.js','second')
  ws.stage('new/a.js','a')
  ws.apply()
  ws.apply()
  put('new/b.js','b')
  assert.deepEqual(ws.undo(),{count:2})
  assert.equal(read('new/b.js'),'b')
  assert.equal(read('x.js'),'first')
  assert.deepEqual(ws.undo(),{count:0})
})

test('blocks hidden, Windows device, stream, absolute, traversal and protected paths', t => {
  const { ws, at } = fixture(t)
  for (const p of [
    at('inside.js'),'C:\\file.js','C:file.js','\\\\server\\share\\f.js','/x.js','..\\x.js','a/../../x.js',
    'file.js:stream.txt','foo/../x.js','a//x.js','GIT~1/x.js','AUX.txt','COM1.js','LPT².ts',
    'nul .js','a./b.js','a /b.js','a\0b.js','foo/.env.js','.git/config.js','node_modules/a.js',
    'secrets.json','Credentials.yml','api_key.txt','service-account.json','dist/index.js','file.exe'
  ]) {
    assert.throws(() => ws.read(p),/protected path/,p)
    assert.throws(() => ws.stage(p,'bad'),/protected path/,p)
  }
  assert.deepEqual(ws.changes(),[])
})

test('filters invalid UTF-8, binary, recognized credentials, oversized and generated files', t => {
  const {ws, put} = fixture(t)
  put('app.js','const x=2')
  put('public/notes.txt','expected')
  put('vendor/app.js','hidden')
  put('dist/script.min.js','hidden')
  put('payload.txt',Buffer.from([0xc3,0x28]))
  put('nul-data.txt','hidden\0')
  put('huge.js','x'.repeat(512*1024+1))
  put('config.json','{"apiKey":"hidden-example-value"}')
  put('cert.txt','-----BEGIN RSA PRIVATE KEY-----')
  put('credentials/config.txt','hidden')
  assert.deepEqual(ws.list(),['app.js','public/notes.txt'])
  assert.deepEqual(ws.search('hidden'),[])
  for (const p of ['payload.txt','nul-data.txt','huge.js','config.json','cert.txt']) {
    assert.throws(() => ws.read(p))
    assert.throws(() => ws.stage(p,'replacement'))
  }
  assert.throws(() => ws.stage('app.js','x\0'))
  assert.throws(() => ws.stage('app.js','x'.repeat(512*1024+1)))
  assert.throws(() => ws.stage('app.js','const password = "simple-example"'))
})

test('rejects junctions, hard links and parents swapped between stage and apply', t => {
  const {ws,dir,at} = fixture(t)
  const external = path.join(dir,'external')
  fs.mkdirSync(external)
  const file = path.join(external,'a.js')
  fs.writeFileSync(file,'protected')
  ws.stage('src/a.js','staged')
  fs.symlinkSync(external,at('src'),'junction')
  fs.linkSync(file,at('hard.js'))
  assert.throws(() => new Workspace(at('src')))
  assert.deepEqual(ws.list(),['src/a.js'])
  assert.throws(() => ws.apply())
  ws.discard()
  assert.deepEqual(ws.list(),[])
  for (const p of ['src/a.js','hard.js']) {
    assert.throws(() => ws.read(p))
    assert.throws(() => ws.stage(p,'danger'))
  }
  assert.equal(fs.readFileSync(file,'utf8'),'protected')
})

test('plain text search is bounded and returns one-based line numbers', t => {
  const {ws,put} = fixture(t)
  put('hello.md','ignored\r\na.*b\n'.repeat(200))
  const hits = ws.search('.*')
  assert.equal(hits.length,50)
  assert.deepEqual(hits[0],{path:'hello.md',line:2,text:'a.*b'})
  assert.throws(() => ws.search(''))
})

test('create-only edits reject both staged and existing paths', t => {
  const {ws,put} = fixture(t)
  put('a.js','present')
  assert.equal(ws.has('a.js'),true)
  assert.equal(ws.has('new.js'),false)
  assert.throws(() => ws.has('.env'))
  ws.stageBatch([{path:'new.js',content:'draft',createOnly:true}])
  assert.equal(ws.has('new.js'),true)
  for (const p of ['new.js','a.js']) {
    assert.throws(() => ws.stageBatch([{path:p,content:'replaced',createOnly:true}]),/already exists/)
  }
  assert.equal(ws.read('new.js'),'draft')
  assert.equal(ws.read('a.js'),'present')
})

test('a later write failure rolls back prior creations and replacements', t => {
  const {ws,put,read,at,root} = fixture(t)
  put('a.js','one')
  put('b.js','two')
  ws.stage('nested/c.js','draft')
  ws.stage('a.js','updated A')
  ws.stage('b.js','updated B')
  const rename = fs.renameSync
  t.mock.method(fs,'renameSync',(from,to) => {
    if (to === at('b.js')) throw Error('Simulated disk failure')
    return rename(from,to)
  })
  assert.throws(() => ws.apply(),/Simulated disk failure/)
  assert.equal(read('a.js'),'one')
  assert.equal(read('b.js'),'two')
  assert.deepEqual(fs.readdirSync(root).sort(),['a.js','b.js'])
  assert.equal(ws.changes().length,3)
})

test('cached listings track disk changes without caching file contents', t => {
  const {ws,put,at} = fixture(t)
  put('x.js','initial')
  assert.deepEqual(ws.list(),['x.js'])
  assert.deepEqual(ws.list(),['x.js'])
  put('x.js','now binary\0')
  assert.deepEqual(ws.list(),[])
  assert.throws(() => ws.read('x.js'))
  put('x.js','updated')
  assert.deepEqual(ws.list(),['x.js'])
  assert.equal(ws.read('x.js'),'updated')
  fs.unlinkSync(at('x.js'))
  assert.deepEqual(ws.list(),[])
})

test('one-step undo survives a JSON file round trip without duplicating applied contents', t => {
  const {ws,dir,root,put,read,at} = fixture(t)
  assert.equal(ws.canUndo,false)
  assert.equal(ws.exportUndo(),null)
  put('old.js','\ufeffold\r\n')
  ws.stage('old.js','updated-content')
  ws.stage('a/b/c.js','new-content')
  ws.stage('a/b/d.ts','')
  ws.apply()
  assert.equal(ws.canUndo,true)
  const store = path.join(dir,'undo.json')
  fs.writeFileSync(store,JSON.stringify(ws.exportUndo()))
  const json = fs.readFileSync(store,'utf8')
  assert.doesNotMatch(json,/updated-content|new-content/)
  const restarted = new Workspace(root)
  const data = JSON.parse(json)
  assert.equal(restarted.importUndo(data),true)
  data.files.length = 0
  assert.deepEqual(restarted.exportUndo(),JSON.parse(json))
  assert.equal(restarted.canUndo,true)
  restarted.stage('draft.js','draft')
  assert.equal(restarted.canUndo,false)
  restarted.discard()
  assert.equal(restarted.canUndo,true)
  assert.deepEqual(restarted.undo(),{count:3})
  assert.equal(restarted.canUndo,false)
  assert.equal(restarted.exportUndo(),null)
  assert.equal(read('old.js'),'\ufeffold\r\n')
  assert.equal(fs.existsSync(at('a')),false)
  assert.equal(new Workspace(root).importUndo(JSON.parse(json)),false)
})

test('import rejects stale, deleted or replaced files before any undo is offered', t => {
  const {ws,root,put,read,at} = fixture(t)
  put('old.js','old')
  ws.stage('old.js','updated')
  ws.stage('new.js','new')
  ws.apply()
  const saved = ws.exportUndo()
  const restarted = new Workspace(root)
  put('old.js','changed')
  assert.equal(restarted.importUndo(saved),false)
  put('old.js','updated')
  put('replacement.js','new')
  fs.renameSync(at('replacement.js'),at('new.js'))
  assert.equal(restarted.importUndo(saved),false)
  fs.unlinkSync(at('new.js'))
  assert.equal(restarted.importUndo(saved),false)
  assert.equal(restarted.canUndo,false)
  assert.equal(read('old.js'),'updated')
  assert.deepEqual(restarted.undo(),{count:0})
})

test('restored undo checks the full batch again when invoked', t => {
  const {ws,root,put,read,at} = fixture(t)
  put('app.js','old')
  ws.stage('app.js','updated')
  ws.stage('src/new.ts','created')
  ws.apply()
  const restarted = new Workspace(root)
  assert.equal(restarted.importUndo(ws.exportUndo()),true)
  put('app.js','external')
  assert.throws(() => restarted.undo(),/Changed on disk/)
  assert.equal(read('src/new.ts'),'created')
  put('replacement.js','updated')
  fs.renameSync(at('replacement.js'),at('app.js'))
  assert.throws(() => restarted.undo(),/Changed on disk/)
  assert.equal(read('src/new.ts'),'created')
  assert.equal(read('app.js'),'updated')
})

test('damaged, unsafe or wrong-project records never restore an undo', t => {
  const {ws,root,read} = fixture(t)
  ws.stage('a/b.js','test')
  ws.apply()
  const data = ws.exportUndo()
  const edit = data.files[0]
  const restarted = new Workspace(root)
  for (const bad of [
    null, {}, {...data,version:2}, {...data,root:root+'2'}, {...data,identity:'other'},
    {...data,files:[]}, {...data,files:[edit,edit]},
    {...data,files:[{...edit,path:'../bad.js'}]},
    {...data,files:[{...edit,previous:'corrupted'}]},
    {...data,folders:[{...data.folders[0],path:'../other'}]},
    {...data,folders:[{...data.folders[0],id:'corrupted'}]}
  ]) {
    assert.equal(restarted.importUndo(bad),false)
    assert.equal(restarted.canUndo,false)
  }
  assert.equal(read('a/b.js'),'test')
  assert.equal(restarted.importUndo(data),true)
})

test('batch search opens each disk file once, preserves request order and caps each query independently', t => {
  const {ws,put} = fixture(t)
  put('a.js','COMMON\n'.repeat(70)+'// [rare] + café\n')
  put('b.js','// other\r\n// Café\n')
  ws.stage('draft.ts','// staged [rare]')
  const opened = t.mock.method(fs,'openSync')
  const queries = ['common','[rare]','Café','missing','[rare]']
  const results = ws.searchMany(queries)
  assert.equal(opened.mock.callCount(),2)
  assert.deepEqual(results.map(r=>r.length),[50,2,2,0,2])
  assert.deepEqual(results[1],[
    {path:'draft.ts',line:1,text:'// staged [rare]'},
    {path:'a.js',line:71,text:'// [rare] + café'}
  ])
  assert.deepEqual(results,queries.map(q=>ws.search(q)))
  assert.notEqual(results[1],results[4])
  for (const bad of [null,[],[''],['a',1],Array(9).fill('a'),['x'.repeat(1025)]])
    assert.throws(()=>ws.searchMany(bad))
})

test('batch search checks every hit for stale edits, exclusions and external changes', t => {
  const {ws,put} = fixture(t)
  put('a.ts','hit A')
  put('b.ts','hit B')
  put('passwords.json','hit B')
  put('seemingly-safe.ts','const password = "hidden-credential" // hit B')
  put('binary.js','hit B\0')
  assert.deepEqual(ws.searchMany(['hit A','hit B']).map(r=>r.length),[1,1])
  put('b.ts','external')
  assert.throws(()=>ws.stage('b.ts','replacement'),/Changed on disk/)
  assert.deepEqual(ws.searchMany(['hit B','external']).map(r=>r.length),[0,1])
})

test('source index uses metadata only and its stamps reflect disk changes and staged overrides', t => {
  const {ws,put,at,dir} = fixture(t)
  put('src/widget.ts','export const widget = 1')
  put('.hidden/ignored.js','ignored')
  put('src/keys.json','ignored')
  put('src/huge.ts','x'.repeat(512*1024+1))
  put('src/check.js','const password = "hidden-credential"')
  const outside = path.join(dir,'outside')
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside,'unsafe.ts'),'outside')
  fs.linkSync(path.join(outside,'unsafe.ts'),at('hard.ts'))
  fs.symlinkSync(outside,at('linked'),'junction')
  const opened = t.mock.method(fs,'openSync')
  const entries = Array.from(ws.indexEntries())
  assert.deepEqual(entries.map(e=>e.path).sort(),['src/check.js','src/widget.ts'])
  for (const {path,stamp} of entries) {
    assert.equal(typeof stamp,'string')
    assert.equal(stamp,ws.indexStamp(path))
  }
  assert.equal(opened.mock.callCount(),0)
  assert.throws(()=>ws.read('src/check.js'),/credentials/)
  for (const p of ['../outside/unsafe.ts','linked/unsafe.ts','hard.ts','src/keys.json'])
    assert.throws(()=>ws.indexStamp(p))
  const original = ws.indexStamp('src/widget.ts')
  ws.stage('src/widget.ts','draft')
  assert.equal(ws.indexStamp('src/widget.ts'),null)
  ws.discard()
  assert.equal(ws.indexStamp('src/widget.ts'),original)
  put('src/widget.ts','updated')
  assert.notEqual(ws.indexStamp('src/widget.ts'),original)
  fs.unlinkSync(at('src/widget.ts'))
  assert.equal(ws.indexStamp('src/widget.ts'),null)
})

test('source index signals a truncated traversal when its visit budget is exhausted', t => {
  const {ws} = fixture(t)
  assert.deepEqual(ws.indexEntries().next(),{done:true,value:{limited:false}})
  t.mock.method(fs,'readdirSync',()=>Array(500_001).fill({name:'.git'}))
  assert.deepEqual(ws.indexEntries().next(),{done:true,value:{limited:true}})
})
