import test from 'node:test'
import assert from 'node:assert/strict'
import {examplesFor} from '../server/probes.mjs'
const sources=s=>new Map([['foo.js','export function double(n){'+s+'}']])
const before=sources('return n')
const after=sources('return n*2')
const examples=[['foo.js','double',[2],4]]
test('Examples distinguish a new pass from an existing pass',async()=>{
 const good=await examplesFor(after,before,examples)
 assert.equal(good.ok,true)
 assert.match(good.detail,/1 newly passing/)
 assert.equal((await examplesFor(before,before,examples)).ok,false)
})
test('a removed return cannot count as a newly passing null example',async()=>{
  const query=[['foo.js','double',[2],null]]
  const missing=await examplesFor(sources(''),before,query)
  assert.equal(missing.ok,false)
  assert.match(missing.detail,/expected null, got undefined/)
  const fixed=await examplesFor(sources('return null'),sources(''),query)
  assert.match(fixed.detail,/1 newly passing/)
})
test('lossy JSON, mutation and unstable answers stay unverified',async()=>{
  for(const [body,want] of [
    ['return NaN',null],['return Infinity',null],['return -0',0],
    ['return {x:undefined}',{}],['return [undefined]',[null]],['return Array(1)',[null]],
    ['return {toJSON(){return 2}}',2],['return Promise.resolve(2)',{}],
    ['n[0]=undefined;return 2',2],['return double.v=(double.v||0)+1',1]
  ]){
    const result=await examplesFor(sources(body),before,[['foo.js','double',[[null]],want]])
    assert.match(result.detail,/unavailable/,body)
  }
})
test('Unsupported imports, loops and invalid examples stay unverified',async()=>{
 for(const bad of [sources('while(true){}'),sources('return document.title'),new Map([['foo.js',"import fs from 'node:fs'"]])])
   assert.match((await examplesFor(bad,before,examples)).detail,/unavailable/)
 assert.match((await examplesFor(after,before,[])).detail,/unavailable/)
})
test('model arguments cannot change meaning when sent to QuickJS',async()=>{
  const code=sources('return n===null||Object.is(n,0)')
  for(const n of [JSON.parse('1e400'),-0,undefined]){
    const result=await examplesFor(code,before,[['foo.js','double',[n],true]])
    assert.match(result.detail,/unavailable/)
  }
})
test('locale-sensitive helpers cannot create newly passing probes',async()=>{
  const helper='export const upper=n=>n.toLocaleUpperCase("tr")'
  const examples=[['foo.js','double',['i'],'I']]
  for(const candidate of [
    sources('return n.toLocaleUpperCase("tr")'),
    new Map([['foo.js','import {upper} from "./util.js";export const double=upper'],['util.js',helper]])
  ])assert.match((await examplesFor(candidate,before,examples)).detail,/unavailable/)
})
