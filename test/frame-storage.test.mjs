import test from 'node:test'
import assert from 'node:assert/strict'
import {transform} from 'esbuild'
import {runInNewContext} from 'node:vm'
import {setupFrameStorage} from '../ui/frame-storage.js'

function blocked(){
  const view={}
  for(const name of ['localStorage','sessionStorage']){
    Object.defineProperty(view,name,{get(){throw new DOMException('Sandbox','SecurityError')},configurable:true})
  }
  return view
}

test('storage supports methods and property access, without sharing state across frames',()=>{
  const first=blocked(), other=blocked()
  setupFrameStorage(first)
  setupFrameStorage(other)
  const store=first.localStorage
  store.theme='dark'
  store.setItem('zero',0)
  assert.equal(first.sessionStorage.getItem('theme'),null)
  assert.equal(other.localStorage.getItem('theme'),null)
  assert.equal(store.getItem('zero'),'0')
  assert.equal(store.length,2)
  assert.equal('theme' in store,true)
  assert.deepEqual(Object.keys(store),['theme','zero'])
  assert.equal(store.key(0),'theme')
  assert.equal(store.key(2),null)
  store.removeItem('zero')
  delete store.theme
  assert.equal(store.length,0)
  assert.equal(store.theme,undefined)
  store.setItem('clear','safe')
  store.setItem('__proto__','safe')
  assert.equal(store.getItem('__proto__'),'safe')
  assert.equal(store.getItem('clear'),'safe')
  store.clear()
  assert.equal(store.length,0)
  assert.equal(store.getItem('theme'),null)
})

test('replacing a value releases space, quota failure is atomic and existing storage stays intact',()=>{
  const view=blocked()
  setupFrameStorage(view)
  const store=view.localStorage
  store.a='x'.repeat(524287)
  assert.throws(()=>store.setItem('b',1),{name:'QuotaExceededError'})
  assert.equal(store.length,1)
  store.a='a'
  store.b='b'
  store.clear()
  for(let i=0;i<4096;i++)store[i]=''
  assert.throws(()=>{store.extra='x'},{name:'QuotaExceededError'})
  store.removeItem(1)
  store.extra='x'
  setupFrameStorage(view)
  assert.equal(view.localStorage,store)
  assert.equal(view.localStorage.extra,'x')
})

test('bundled storage setup is self-contained and serializable in an opaque page',async()=>{
  const {code}=await transform('('+setupFrameStorage.toString()+')(window)',{minify:true})
  const window=blocked()
  runInNewContext(code,{window,DOMException})
  window.localStorage.setItem('items','[1,2,3]')
  assert.deepEqual(JSON.parse(window.localStorage.items),[1,2,3])
  assert.equal(window.sessionStorage.length,0)
})
