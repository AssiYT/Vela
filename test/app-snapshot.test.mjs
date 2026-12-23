import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {registerHooks} from 'node:module'
import {Workspace} from '../server/workspace.mjs'
import {appSnapshot} from '../server/app-snapshot.mjs'

function project(t,files){
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-app-export-'))
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-app-export-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  const write=(file,body)=>{
    const p=path.join(dir,file)
    fs.mkdirSync(path.dirname(p),{recursive:true})
    fs.writeFileSync(p,body)
  }
  for(const [file,text] of Object.entries(files))write(file,text)
  return {w:new Workspace(dir),write}
}

test('only reachable files enter the snapshot, including staged JS, nested CSS and local SVGs',async t=>{
  const entry='site/home.htm'
  const {w,write}=project(t,{
    [entry]:'<link rel="alternate stylesheet" href="theme/base.css?v=1"><script src="../app.js"></script>'+
      '<img src="/logo.svg"><svg><use href="icons.svg#cart"/></svg><style>body{background:url(mark.svg)}</style>',
    'app.js':'let amount=1','site/theme/base.css':'@import "../extra.css";',
    'site/extra.css':'.cart{background:url("./bag%20icon.svg#item")}',
    'logo.svg':'<svg/>','site/icons.svg':'<svg/>','site/mark.svg':'<svg/>','site/bag icon.svg':'<svg/>',
    'notes.txt':'internal','settings.json':'{}','unused.js':'void 0','private/panel.js':'void 0'
  })
  w.stage('app.js','let amount=2')
  const draft=w.changes()
  w.read=w.editorSnapshot=()=>assert.fail('snapshot must not use editor reads')
  const result=await appSnapshot(w,entry)
  assert.equal(result.preview.entry,entry)
  assert.equal(result.files['app.js'],'let amount=2')
  assert.deepEqual(Object.keys(result.files).sort(),[entry,'app.js','site/theme/base.css','site/extra.css',
    'logo.svg','site/icons.svg','site/mark.svg','site/bag icon.svg'].sort())
  assert.deepEqual(w.changes(),draft)
  result.validate()
  write('app.js','let amount=3')
  assert.throws(result.validate,/changed/i)
})

test('catalog, draft, disk and abort invalidate the retained snapshot even during async capture',async t=>{
  const {w,write}=project(t,{'index.html':'<script src="run.js"></script>','run.js':'1','other.html':'unused'})
  await assert.rejects(appSnapshot(w,'other.html'),/entry changed/i)
  const inflight=appSnapshot(w,'index.html')
  write('run.js','2')
  await assert.rejects(inflight,/changed/i)
  const controller=new AbortController()
  const first=await appSnapshot(w,'index.html',controller.signal)
  controller.abort()
  assert.throws(first.validate,{name:'AbortError'})
  const second=await appSnapshot(w,'index.html')
  w.stage('run.js','3')
  assert.throws(second.validate,/changed/i)
  const third=await appSnapshot(w,'index.html')
  write('extra.js','other')
  assert.throws(third.validate,/changed/i)
})

test('unsupported references and protected paths never become executable assets',async t=>{
  const {w,write}=project(t,{'private/app.js':'void 0','data.json':'{}','cover.css':'@import "missing.css";'})
  for(const html of [
    '<script type=module>import "./module.js"</script>',
    '<script src="https://example.test/lib.js"></script>',
    '<script src="missing.js"></script>',
    '<script src="private/app.js"></script>',
    '<script src="data.json"></script>',
    '<link rel=stylesheet href="//example.test/fonts.css">',
    '<link rel=stylesheet href="cover.css">',
    '<link rel=stylesheet href="../outside.css">',
    '<img src="missing.svg">'
  ]){
    write('index.html',html)
    await assert.rejects(appSnapshot(w,'index.html'),/local|offline|protected|import/i)
  }
})

test('source budget counts unique files and UTF-8 bytes before serialization',async()=>{
  const fake=(n,body)=>({
    list:()=>['index.html',...Array.from({length:n},(_,i)=>i+'.js')],
    changes:()=>[],
    originalSnapshot:path=>({content:path==='index.html'?
      Array.from({length:n},(_,i)=>'<script src="'+i+'.js"></script>').join(''):body,stamp:'disk'})
  })
  await assert.rejects(appSnapshot(fake(112,'1'),'index.html'),/112/)
  await assert.rejects(appSnapshot(fake(4,'é'.repeat(262144)),'index.html'),/2 MiB/)
})

test('a newly available higher-priority module invalidates the snapshot outside the visible catalog',async t=>{
  // Keep the real compiledPage snapshot logic. Replace just the compiler with
  // the reads made resolving an extensionless import, without starting esbuild.
  const entry=new URL('../server/app-snapshot.mjs?probe',import.meta.url).href
  const graph=new URL('../server/compiled-page.mjs?probe',import.meta.url).href
  const stub='export async function bundle(w,path){'+
    'let code=w.read(path);try{code+=w.read("helper.js")}catch{code+=w.read("helper.ts")}'+
    'return {code,css:""}}'
  const hooks=registerHooks({resolve(spec,ctx,next){
    if(ctx.parentURL===entry&&spec==='./compiled-page.mjs')return {url:graph,shortCircuit:true}
    if(ctx.parentURL===graph&&spec==='./bundle.mjs')
      return {url:'data:text/javascript,'+encodeURIComponent(stub),shortCircuit:true}
    return next(spec,ctx)
  }})
  let capture
  try{capture=(await import(entry)).appSnapshot}finally{hooks.deregister()}
  const {w,write}=project(t,{'src/main.tsx':'entry','helper.ts':'helper'})
  const names=w.list()
  w.list=()=>names
  const snap=await capture(w,'src/main.tsx')
  assert.equal(snap.preview.bundles['src/main.tsx'].code,'entryhelper')
  assert.equal(Object.hasOwn(snap.files,'helper.js'),false)
  snap.validate()
  write('helper.js','different')
  assert.throws(snap.validate,/dependency changed/i)
})
