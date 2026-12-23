import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

test('a guest teardown failure leaves the following function check and optional probes independent',async t=>{
  const proxy=new URL('./in-memory-quickjs.mjs',import.meta.url).href
  const src=`
    import {newQuickJSWASMModule} from 'quickjs-emscripten'
    export {shouldInterruptAfterDeadline} from 'quickjs-emscripten'
    export let created=0
    export async function fresh(){
      const mod=await newQuickJSWASMModule()
      const index=++created
      return {newContext(){
        const vm=mod.newContext()
        if(index===1||index===3){
          const close=vm.dispose.bind(vm)
          vm.dispose=()=>{close();throw Error('Simulated guest teardown failure')}
        }
        return vm
      }}
    }
    export {fresh as newQuickJSWASMModule}
  `
  const hooks=registerHooks({
    resolve(name,ctx,next){
      if(name===proxy||name==='quickjs-emscripten'&&ctx.parentURL?.includes('/server/'))return {url:proxy,shortCircuit:true}
      return next(name,ctx)
    },
    load(name,ctx,next){
      if(name===proxy)return {format:'module',source:src,shortCircuit:true}
      return next(name,ctx)
    }
  })
  t.after(()=>hooks.deregister())
  const {inspectRequestExamples:inspect}=await import('../server/request-examples.mjs')
  const {examplesFor}=await import('../server/probes.mjs')
  const metric=await import(proxy)
  const files=new Map([['math.js','export const double=x=>x*2']])
  const prior=new Map([['math.js','export const double=x=>x']])
  assert.equal(await inspect('double(2) -> 4',files),null)
  assert.equal((await inspect('double(2) -> 4',files)).ok,true)
  const probe=()=>examplesFor(files,prior,[['math.js','double',[2],4]])
  assert.equal((await probe()).unchecked,1)
  assert.match((await probe()).detail,/1 newly passing/)
  assert.equal(metric.created,5)
})
