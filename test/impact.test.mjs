import {test} from 'node:test'
import assert from 'node:assert/strict'
import {impact} from '../server/impact.mjs'

function project(draft, sources, listed) {
  const reads=[]
  const w={
    changes:()=>draft.map(path=>({path})),
    list:()=>[...draft,...(listed || Object.keys(sources))],
    read(path) {
      reads.push(path)
      if (!Object.hasOwn(sources,path)) throw Error('Unavailable')
      return sources[path]
    }
  }
  return {w, reads}
}

test('reports direct consumers and one extra hop at exact reference lines', async()=>{
  const {w}=project(['src/math.ts'],{
    'src/summary.ts':"export {\n sum\n} from './math.js';",
    'src/App.js':"import {sum} from './summary'; export default ()=> <div>{sum(3)}</div>",
    'tests/math.test.ts':"// inert\nimport {sum} from '@/math'; throw Error('never execute')",
    'main.ts':"import App from './src/App';",
    'src/passive.js':"const s = \"import {sum} from './math'\"; // require('./math')"
  })
  const report=await impact(w)
  assert.deepEqual(report,{
    scanned:5,partial:false,
    items:[
      {path:'tests/math.test.ts',via:'src/math.ts',line:2,depth:1},
      {path:'src/summary.ts',via:'src/math.ts',line:3,depth:1},
      {path:'src/App.js',via:'src/summary.ts',line:1,depth:2}
    ]
  })
})

test('resolves HTML, inline scripts, inline styles, CSS imports and local asset URLs', async()=>{
  const {w}=project(['assets/dot.svg','palette.css','src/entry.js'],{
    'styles/site.css':"/* comment */\n.x { background:url('../assets/dot.svg#icon') }",
    'styles/theme.css':"@import '../palette.css';",
    'index.html':'<html>\n<link rel="stylesheet"\n href="styles/site.css?v=5">',
    'inline.html':"<script type='module'>\n\nimport '/src/entry.js';</script>",
    'cover.html':"<style>\n .logo{background:url('assets/dot.svg')}</style>",
    'page.html':"<script\n src='src/entry.js'></script>",
    'away.html':"<script src='https://outside.invalid/src/entry.js'></script><!-- <img src='assets/dot.svg'> -->",
    'remote.css':"p { background-image:url('//outside.invalid/assets/dot.svg') }"
  })
  const report=await impact(w)
  const rows=Object.fromEntries(report.items.map(r=>[r.path,[r.via,r.line,r.depth]]))
  assert.equal(report.partial,false)
  assert.deepEqual(rows,{
    'styles/site.css':['assets/dot.svg',2,1],
    'styles/theme.css':['palette.css',1,1],
    'index.html':['styles/site.css',3,2],
    'inline.html':['src/entry.js',3,1],
    'cover.html':['assets/dot.svg',2,1],
    'page.html':['src/entry.js',2,1]
  })
})

test('resolves directory entry points, literal dynamic imports and require, preferring shortest routes', async()=>{
  const {w}=project(['lib/index.js','style.css'],{
    'a.cjs':"const dep=require('./lib')",
    'b.mjs':"import './a.cjs';\nimport('./lib/index.js');\nimport './style.css';",
    'c.mjs':"import './b.mjs';import './a.cjs'",
    'd.mjs':"import './c.mjs'"
  })
  const {items}=await impact(w)
  assert.deepEqual(items.map(x=>[x.path,x.depth]),[['a.cjs',1],['b.mjs',1],['c.mjs',2]])
  assert.equal(items[1].line,2)
})

test('uses index hints only as candidates, reads through the workspace and filters hidden and sensitive files', async()=>{
  const {w,reads}=project(['lib/rate.js'],{
    'view.jsx':"import {rate} from './lib/rate'",
    'coverage.test.js':"import './view'",
    'distractor.js':'const rate = 1'
  },['distractor.js'])
  const report=await impact(w,term=>term==='rate'
    ? ['../away.js','node_modules/dep.js','.hidden.js','secrets.js','config/api_key.js','view.jsx','view.jsx']
    : ['coverage.test.js'])
  assert.deepEqual(reads.sort(),['coverage.test.js','distractor.js','view.jsx'])
  assert.deepEqual(report.items.map(i=>i.path),['view.jsx','coverage.test.js'])
  assert.equal(report.partial,true)
})

test('does not imply complete coverage after inaccessible, malformed or computed imports', async()=>{
  const {w}=project(['lib.js'],{
    'invalid.ts':'import {',
    'unknown.js':'import(name)',
    'valid.js':"import './lib.js'"
  },['missing.js','invalid.ts','unknown.js','valid.js'])
  const report=await impact(w)
  assert.equal(report.partial,true)
  assert.deepEqual(report.items.map(i=>i.path),['valid.js'])
})

test('caps reads and results and supports cancellation', async()=>{
  const files=Object.fromEntries(Array.from({length:270},(_,i)=>['src/f'+i+'.js',"import '../lib'"]))
  const {w,reads}=project(['lib.ts'],files)
  const result=await impact(w)
  assert.equal(result.partial,true)
  assert.equal(reads.length,240)
  assert.equal(result.scanned,240)
  assert.equal(result.items.length,40)
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(impact(w,undefined,{signal:controller.signal}),{name:'AbortError'})
  assert.equal(reads.length,240)
  assert.deepEqual(await impact(project([],files).w),{scanned:0,partial:false,items:[]})
})

test('bounds aggregate source bytes and stops between reads on cancellation', async()=>{
  const body=' '.repeat(512*1024)
  const files=Object.fromEntries(Array.from({length:10},(_,i)=>['source'+i+'.js',body]))
  const {w,reads}=project(['lib.ts'],files)
  const result=await impact(w)
  assert.equal(result.partial,true)
  assert.equal(reads.length,8)
  assert.equal(result.scanned,8)
  const controller=new AbortController()
  const step = w.read
  w.read = file=>{controller.abort();return step(file)}
  await assert.rejects(impact(w,undefined,{signal:controller.signal}),{name:'AbortError'})
  assert.equal(reads.length,9)
})
