import test from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../server/bundle.mjs'
import {previewOrigin} from '../server/preview-source.mjs'
import {appSnapshot} from '../server/app-snapshot.mjs'
import {compiledPage} from '../server/compiled-page.mjs'

function fixture(){
  const files={
    'src/App.tsx':"import data from './data'; import './style.css'; export default function App(){return <button>{data.name}</button>}",
    'src/data.json':'{"name":"one"}',
    'src/style.css':'@import "./theme";button{color:var(--ink)}',
    'src/theme.css':':root{--ink:red}'
  }
  const reads=[]
  const inspect=file=>{
    reads.push(file)
    if(!Object.hasOwn(files,file))throw Error('Missing')
    return files[file]
  }
  const w={read:inspect,inspect,list:()=>Object.keys(files),changes:()=>[],
    originalSnapshot:path=>({content:files[path]??null,stamp:1})}
  return {w,reads,files}
}
const entry='src/App.tsx'

test('a warm graph rereads every dependency and missing candidate before reusing a result',async()=>{
  const {w,reads,files}=fixture()
  const first=await bundle(w,entry,{mount:true})
  const probes=reads.splice(0)
  assert(probes.includes('src/data.js')&&probes.includes('src/theme.css'))
  first.warnings.push('caller mutation')
  const imports=new Map()
  const warm=bundle(w,entry,{mount:true,imports})
  // The cache hit completes validation before yielding to the async compiler.
  assert.deepEqual(reads,probes)
  const second=await warm
  assert.equal(first.code,second.code)
  assert.deepEqual(second.warnings,[])
  assert(imports.get(entry).has('src/data.json'))
  imports.get(entry).clear()
  files['src/data.js']='export default {name:"preferred"}'
  reads.length=0
  const changed=await bundle(w,entry,{mount:true})
  assert.match(changed.code,/preferred/)
  assert(!reads.includes('src/data.json'))
  assert.equal(reads.length,new Set(reads).size)
  delete files['src/data.js']
  files['src/theme.css']=':root{--ink:blue}'
  assert.match((await bundle(w,entry,{mount:true})).css,/blue/)
  delete files['src/theme.css']
  await assert.rejects(bundle(w,entry,{mount:true}),/Cannot open/)
  files['src/theme.css']=':root{--ink:red}'
  assert.equal((await bundle(w,entry,{mount:true})).css,first.css)
})

test('traced hits retain emitted locations with fresh IDs, isolated from other workspaces',async()=>{
  const {w,reads,files}=fixture(),other=fixture()
  const render=scope=>bundle({read:scope.inspect},entry,{mount:true,traceWorkspace:scope})
  const a=await render(w)
  reads.length=0
  const b=await render(w)
  assert.notEqual(a.trace,b.trace)
  assert(b.code.includes(b.trace)&&!b.code.includes(a.trace))
  assert.equal(b.code.replace(b.trace,a.trace),a.code)
  const point={file:entry,line:1,column:files[entry].indexOf('<button>')+1}
  for(const id of [a.trace,b.trace]){
    assert(previewOrigin(w,{...point,id},'button'))
    assert.equal(previewOrigin(other.w,{...point,id},'button'),undefined)
  }
  const unrelated=render(other.w)
  assert.deepEqual(other.reads,[])
  await unrelated
  files[entry]='export default function App(){return <p>changed</p>}'
  reads.length=0
  await render(w)
  assert.deepEqual(reads,[entry])
  assert.equal(previewOrigin(w,{...point,id:b.trace},'button'),undefined)
})

test('mounted, plain and source-mapped builds cannot reuse incompatible outputs',async()=>{
  const {w}=fixture()
  const mounted=await bundle(w,entry,{mount:true})
  const plain=await bundle(w,entry)
  assert.notEqual(plain.code,mounted.code)
  assert.equal(plain.map,undefined)
  const mapped=await bundle(w,entry,{mount:true,withMap:true})
  assert(mapped.map.sources.includes('project:'+entry))
  mapped.map.sources.length=0
  assert((await bundle(w,entry,{mount:true,withMap:true})).map.sources.length)
})

test('compiled pages and exports capture fresh import graphs and disk identities on hits',async()=>{
  const {w,files}=fixture()
  const signal=new AbortController().signal
  const compile=()=>compiledPage(w,w.list(),signal,true)
  const page=await compile()
  page.imports.clear()
  const second=await compile()
  assert(second.imports.get(entry).has('src/data.json'))
  const controller=new AbortController()
  const pending=compiledPage(w,w.list(),controller.signal)
  controller.abort()
  await assert.rejects(pending,{name:'AbortError'})
  const snapshot=await appSnapshot(w,entry)
  assert.deepEqual(snapshot.preview,second.preview)
  assert.deepEqual(Object.keys(snapshot.files).sort(),second.paths)
  w.originalSnapshot=path=>({content:files[path]??null,stamp:2})
  assert.throws(snapshot.validate,/dependency changed/i)
  const fresh=await appSnapshot(w,entry)
  fresh.validate()
  files['src/data.ts']='export default {name:"new dependency"}'
  assert.throws(second.validate,/resolution changed/i)
  assert.throws(fresh.validate,/project changed/i)
  const updated=await appSnapshot(w,entry)
  assert.match(updated.preview.bundles[entry].code,/new dependency/)
  assert(!Object.hasOwn(updated.files,'src/data.json'))
})

test('only the six most recently used build results remain eligible',async()=>{
  const reads=[]
  const w={read(file){reads.push(file);return 'document.title='+JSON.stringify(file)}}
  for(let i=0;i<6;i++)await bundle(w,i+'.js')
  await bundle(w,'0.js')
  await bundle(w,'6.js')
  reads.length=0
  const retained=bundle(w,'0.js')
  assert.deepEqual(reads,['0.js'])
  await retained
  reads.length=0
  const evicted=bundle(w,'1.js')
  assert.deepEqual(reads,[])
  await evicted
  assert.deepEqual(reads,['1.js'])
})
