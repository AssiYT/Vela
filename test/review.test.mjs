import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewChanges} from '../server/review.mjs'

function fixture(draft,disk={}){
  const reads=[]
  const w={
    changes:()=>Object.entries(draft).map(([path,[before,after]])=>({path,before,after})),
    list:()=>[...new Set([...Object.keys(disk),...Object.keys(draft)])],
    read(path){
      reads.push(path)
      if(typeof disk[path]!=='string')throw Error('Unavailable')
      return disk[path]
    }
  }
  return {w,reads}
}

test('finds unchanged named, default and re-export callers using original locations',async()=>{
  const {w}=fixture({'src/lib.ts':['export const price=1; export default price','export const fee=1']},{
    'src/cart.ts':"import {\n price as value\n} from './lib.js'; throw Error(value)",
    'page.ts':"\nimport n from './src/lib'; console.log(n)",
    'src/api.js':"export {price as cost} from './lib'",
    'src/types.ts':"import type {price} from './lib.js'",
    'legacy.js':"import {missing} from './src/lib'; console.log(missing)",
    'src/ignored.ts':"// import {price} from './lib'\nconst text=\"from './lib'\""
  })
  const {items,partial}=await reviewChanges(w)
  assert.equal(partial,false)
  assert.deepEqual(items.map(i=>[i.path,i.line]),[['page.ts',2],['src/api.js',1],['src/cart.ts',2]])
  assert.match(items[0].message,/default/)
  assert.match(items[1].message,/price/)
  assert.match(items[2].message,/src\/lib\.ts/)
})

test('catches removal of the final public name while leaving unrelated and staged callers for their own checks',async()=>{
  const api='export function open() {}'
  const caller="import {open} from './widget'; open()"
  const {w,reads}=fixture({
    'widget/index.js':[api,'function open() {}'],
    'app.js':[caller,caller+'\n// staged change'],
    'main.js':[caller,'console.log(1)']
  },{
    'app.js':caller, 'main.js':caller, 'still.js':caller,
    'other/unchanged.js':caller, 'other/widget/index.js':api
  })
  const {items}=await reviewChanges(w)
  assert.deepEqual(items.map(i=>i.path),['still.js'])
  assert.ok(!reads.includes('app.js')&&!reads.includes('main.js'))
})

test('skips unchanged exports, namespace probes, pre-existing errors and CommonJS conversions',async()=>{
  const caller="import {open} from './widget'; open()"
  for(const [before,after] of [
    ['export const open=1','const renamed=2; export {renamed as open}'],
    ['export const noop=1','export const close=1'],
    ['export const open=1','module.exports={open: 2}'],
    ['// export description\nconst local=3','const local=4']
  ]){
    const {w}=fixture({'widget.js':[before,after]},{
      'main.js':caller,'optional.js':"import * as widget from './widget'; widget.optional?.()"
    })
    assert.deepEqual((await reviewChanges(w)).items,[],before)
  }
})

test('links missing page IDs to label, ARIA and local fragment attributes, preserving anchors and duplicate IDs',async()=>{
  const {w}=fixture({'index.html':[
    '<i id="old"></i><b id="remain">a</b><i id="remain">b</i><b id="jump"></b>',
    ['<i id="new"></i><b id="remain">a</b><a name="jump">Jump</a>',
     '<label for="old">name</label>',
     '<input aria-labelledby="remain old absent">',
     '<a href="#old">back</a>',
     '<a href="#jump">go</a><a href="other.html#old">other</a>',
     '<!-- <input id="old"> -->'].join('\n')
  ]})
  const {items}=await reviewChanges(w)
  assert.deepEqual(items.map(r=>r.line),[2,3,4])
  for(const item of items)assert.match(item.message,/#old/)
})

test('follows scripts only from the edited page, uses the overlay, and ignores inert text and shadowed DOM globals',async()=>{
  const lookup='document.getElementById("panel")'
  const {w,reads}=fixture({
    'site/start.html':['<div id="panel"></div>',[
      '<div id="drawer"></div>',
      '<script>',
      '// '+lookup,
      'const ignored=\''+lookup+'\'',
      'function widget(document) { return document.getElementById("panel") }',
      'document.querySelector("#panel").focus()',
      '</script>',
      '<script type="application/json">'+lookup+'</script>',
      '<script src="../app.js?rev=2"></script>',
      '<script src="../fixed.js"></script>',
      '<script src="https://other.invalid/main.js"></script>',
      '<script src="../../outside.js"></script>'
    ].join('\n')],
    'fixed.js':[lookup,'document.getElementById("drawer")']
  },{
    'fixed.js':lookup, 'other.js':lookup, 'outside.js':lookup,
    'app.js':'// inert\nconst el =\n  document.getElementById(\n    "panel"\n  )\nthrow Error("never execute")'
  })
  const {items,partial}=await reviewChanges(w)
  assert.equal(partial,false)
  assert.deepEqual(items.map(x=>[x.path,x.line]),[['app.js',3],['site/start.html',6]])
  assert.deepEqual(reads,['app.js'])
})

test('does not infer dynamic selectors, base URLs, unrelated deleted IDs, or protected files',async()=>{
  const lookup='document.getElementById("panel")'
  const {w,reads}=fixture({
    'a.html':['<div id="panel"></div>','<base href="https://example.invalid/"><script src="app.js"></script><a href="#panel">a</a>'],
    'b.html':['<div id="panel"></div>','<script>document.getElementById("pan"+suffix);document.querySelector("#panel"+suffix)</script><script src="secrets.js"></script>']
  },{'app.js':lookup,'secrets.js':lookup})
  const {items}=await reviewChanges(w)
  assert.deepEqual(items,[])
  assert.deepEqual(reads,[])
})

test('observes scan budgets, hidden paths, cancellation and unavailable reads',async()=>{
  const source="import {click} from './lib'; click()"
  const disk=Object.fromEntries(Array.from({length:220},(_,i)=>['file'+i+'.js',source]))
  const {w,reads}=fixture({'lib.js':['export const click=1','export const newClick=1']},{
    '../bad.js':source, '.hidden.js':source, 'node_modules/foo.js':source, 'missing.js':null,...disk
  })
  const {items,partial}=await reviewChanges(w)
  assert.ok(partial)
  assert.equal(items.length,24)
  assert.equal(reads.length,160)
  assert.ok(reads.every(n=>n==='missing.js'||/^file\d+\.js$/.test(n)))
  await assert.rejects(reviewChanges(w,{signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(reads.length,160)
})

test('avoids project walks when no public surface was removed',async()=>{
  const {w}=fixture({
    'new.js':[null,'export const added=1'],'data.json':['{}','{"x":true}'],
    'index.html':['<div id="ok"></div>','<b id="ok"></b>'],
    'lib.ts':['export type T=string;export const enabled=true','const flag=false; export {flag as enabled}']
  })
  w.list=()=>{throw Error('should skip')}
  assert.deepEqual(await reviewChanges(w),{items:[],partial:false,scanned:2})
})

test('a malformed earlier module does not turn a missing import into a newly removed API',async()=>{
  const {w}=fixture({'widget.js':['export const =','export const example=1']},{
    'home.js':"import {missing} from './widget.js'; missing()"
  })
  const result=await reviewChanges(w)
  assert.ok(result.partial)
  assert.deepEqual(result.items,[])
})

test('respects cancellation between the first consumer read and subsequent work',async()=>{
  const {w,reads}=fixture({'api.js':['export function api(){}','function api(){}']},{
    'a.js':"import {api} from './api';api()",'b.js':"import {api} from './api';api()"
  })
  const controller=new AbortController(), read=w.read
  w.read=name=>{controller.abort();return read(name)}
  await assert.rejects(reviewChanges(w,{signal:controller.signal}),{name:'AbortError'})
  assert.deepEqual(reads,['a.js'])
})
