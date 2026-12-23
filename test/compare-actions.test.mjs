import test from 'node:test'
import assert from 'node:assert/strict'
import {differences} from '../desktop/compare-actions.mjs'

const action=(id,change={})=>({id,kind:0,key:id,ordinal:1,verb:0,words:0,numbers:0,changes:0,markers:0,
  error:0,digits:[],prior:[id],next:[id],enabled:1,remaining:1,rows:0,visible:0,first:0,after:0,
  numberEnd:0,numberCount:0,style:0,origin:1,retained:0,before:0,text:1,...change})

test('inserting an unrelated button preserves the old action and its replay indices',()=>{
  const old=action(9,{words:1}),bad=action(9,{ordinal:2})
  const {probes,broader}=differences([[old],[old]],[[action(7)],[action(7)],[bad],[bad]])
  assert.equal(broader,true)
  assert.deepEqual(probes.map(p=>[p.i,p.k,p.j]),[[0,2,0],[1,3,0]])
  assert.ok(probes.every(p=>p.cause.includes('no change')))
})

test('different buttons in the same position do not create evidence',()=>{
  for(const [a,b] of [[action(1),action(2)],[action(3,{key:0,verb:2}),action(5,{key:0,verb:11})]]){
    assert.deepEqual(differences([[a]],[[b]]),{probes:[],broader:true})
  }
})

test('numeric additions preserve earlier totals while losing a total produces evidence',()=>{
  const old=action(5,{after:41,digits:[3,7],numberEnd:2})
  const extend=digits=>action(5,{after:32,digits,numberEnd:3})
  assert.equal(differences([[old]],[[extend([3,5,7])]]).probes[0].cause,'')
  assert.match(differences([[old]],[[extend([3,5,6])]]).probes[0].cause,/numbers/)
})

test('reordering the same words is a single-path change',()=>{
  const a=action(4,{words:4,text:55}),b=action(4,{words:4,text:56})
  const {probes}=differences([[a]],[[b]])
  assert.match(probes[0].cause,/different order/i)
  assert.equal(probes[0].partner,undefined)
})

test('two distinct actions collapsing to the same reply need both paths as evidence',()=>{
  const a=action(4,{words:4,text:55}),b=action(6,{words:6,text:99})
  // Both replies start at the same text. If they end with the same
  // text, their word deltas must agree as well as their ordered hashes.
  const collapsed={...b,text:a.text,words:a.words}
  const {probes}=differences([[a],[],[b]],[[a],[],[collapsed]])
  assert.match(probes[1].cause,/two different choices/i)
  assert.equal(probes[1].partner,probes[0])
})

