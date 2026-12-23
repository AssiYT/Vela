import test from 'node:test'
import assert from 'node:assert/strict'
import {rate,overall,conflictingCounts} from '../ui/speed.js'

test('decode speed excludes one first token per call, and total speed includes tools and all outputs',()=>{
  const a={output:11,decoded:11,decodeTime:50.4,decodeMs:50,tps:9999}
  const b={output:41,decoded:41,decodeTime:349.6,decodeMs:350,tps:9999}
  assert.equal(rate([a]),198)
  assert.equal(rate([a,b]),125)
  assert.equal(overall([a,b],2000),26)
  assert.equal(rate([{output:1,decoded:1,tps:300,decodeMs:1}]),null)
  assert.equal(overall([{output:1,decoded:1}],100),10)
})

test('inconsistent counts or partial timings cannot leak a raw rate into the reply or per-call view',()=>{
  const ok={output:21,decoded:21,decodeMs:100,tps:999}
  assert.equal(rate([ok]),200)
  const conflict={...ok,output:22}
  assert.ok(conflictingCounts(conflict))
  assert.equal(overall([ok,conflict],600),null)
  for(const bad of [conflict,{...ok,decodeTime:0},{...ok,decodeTime:Infinity},{...ok,decodeTime:NaN},
    {...ok,output:undefined},{...ok,output:1.5,decoded:1.5},{output:80,tps:400}]){
    assert.equal(rate([bad]),null)
    assert.equal(rate([bad,ok]),null)
  }
  assert.equal(rate([]),null)
  assert.equal(overall([],1),null)
  assert.equal(overall([ok],0),null)
})
