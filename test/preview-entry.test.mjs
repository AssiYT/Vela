import test from 'node:test'
import assert from 'node:assert/strict'
import {entryFile,componentPath} from '../server/preview-entry.mjs'
import {moduleEntries} from '../server/module-entries.mjs'

test('Studio and page checks prefer root HTML, then shallow HTML, then a React entry or App',()=>{
  const files=['docs/help.html','home.htm','src/App.tsx','src/main.tsx','index.html']
  assert.equal(entryFile(files,true),'index.html')
  assert.equal(entryFile(files.slice(0,-1),false),'home.htm')
  assert.equal(entryFile(['src/App.jsx','main.jsx','src/main.ts'],true),'src/main.ts')
  assert.equal(entryFile(['src/App.jsx','src/main.js','src/main.tsx'],true),'src/main.tsx')
  assert.equal(entryFile(['src/App.js'],true),'src/App.js')
  assert.equal(entryFile(['src/App.js'],false),undefined)
  assert.equal(entryFile(['src/main.js'],true),undefined)
  assert.ok(componentPath.test('App.tsx'))
  assert.equal(componentPath.test('pages/App.tsx'),false)
})

test('Vite paths, implicit compiled scripts and entities resolve once in document order',()=>{
  const paths=['src/main.tsx','src/panel one.jsx','ui.ts','boot.mjs','util.js','base.css','classic.js']
  const html=`<link rel="alternate stylesheet" href="/base.css?v=1">
    <link rel="preload" href="other.css">
    <script type=" Module " src="/src/main.tsx"></script>
    <script src="classic.js"></script>
    <script src="./src/panel%20one.jsx"></script>
    <script src="src/../ui.ts#v"></script>
    <script src="/boot&#46;mjs"></script>
    <script type=module src="src/./main.tsx?again"></script>
    <script type=module src="./util.js"></script>`
  const entries=paths.map(p=>[p,''])
  for(const files of [paths,new Set(paths),new Map(entries),Object.fromEntries(entries)]){
    const assets=new Set()
    assert.deepEqual(moduleEntries(html,files,assets),paths.slice(0,5))
    assert.deepEqual(assets,new Set(paths))
  }
})

test('plain HTML, comments, inert templates and unrelated attributes do not select a module',()=>{
  const html=`<!-- <script type=module src="missing.js"></script> -->
    <template><script type=module>import "missing"</script></template>
    <object><script type=module src="missing.js"></script></object>
    <script>const text = '<script type=module>'</script>
    <script type="application/json">{}</script>
    <script src="main.js"></script><link href="theme.css" rel=stylesheet>
    <link rel="icon" href="icon.svg">`
  const assets=new Set()
  assert.deepEqual(moduleEntries(html,['main.js','theme.css','icon.svg'],assets),[])
  assert.deepEqual(assets,new Set(['main.js','theme.css']))
})

test('ambiguous, inline, external, unsupported and missing module references cannot select a different local file',()=>{
  const files=['src/main.tsx','entry.js','style.css','types.d.ts']
  const script=ref=>'<script type="module" src="'+ref+'"></script>'
  for(const src of ['','https://example.test/entry.js','//example.test/entry.js','file:///entry.js',
    '../entry.js','%2e%2e/entry.js','src%2Fmain.tsx','src\\main.tsx','missing.js','style.css','types.d.ts']){
    assert.throws(()=>moduleEntries(script(src),files),/module/i,src)
  }
  for(const html of [
    '<script type=module>import "./entry.js"</script>',
    '<script type=module src="entry.js" src="src/main.tsx"></script>',
    '<script src="missing.tsx"></script>',
    '<script type=importmap>{}</script>'+script('entry.js'),
    '<script src="entry.js"></script>'+script('entry.js'),
    '<script type="text/babel" src="src/main.tsx"></script>'
  ])assert.throws(()=>moduleEntries(html,files),/module|duplicate|unsupported/i,html)
})

test('module pages bound distinct bundles and local assets without imposing those limits on plain HTML',()=>{
  const files=Array.from({length:18},(_,i)=>'file'+i+'.js')
  const tag=(src,module)=>'<script '+(module?'type=module ':'')+'src="'+src+'"></script>'
  const html=(n,compiled)=>files.slice(0,n).map((src,i)=>tag(src,i<compiled)).join('')
  assert.deepEqual(moduleEntries(html(18,0),files),[])
  assert.deepEqual(moduleEntries(html(16,8),files),files.slice(0,8))
  assert.throws(()=>moduleEntries(html(17,1),files),/16/)
  assert.throws(()=>moduleEntries(html(9,9),files),/entry points/)
})
