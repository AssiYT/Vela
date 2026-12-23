import test from 'node:test'
import assert from 'node:assert/strict'
import { makeCase } from '../bench/long.mjs'

// Independently recover the chain by reading the registry objects in the prompt.
// No evaluation of source code and no access to the generation algorithm.
function trace(c) {
  const request = c.messages[1].content
  const files = Array.from(request.matchAll(/\/\/ FILE ([^\n]+)\n[\s\S]*?export default define(Page|Menu|Request)\((\{[\s\S]*?\n\})\)/g),
    ([,path,kind,json],i)=>({path,kind,data:JSON.parse(json),number:i+1}))
  assert.equal(files.length,c.sections)
  assert.equal(new Set(files.map(x=>x.path)).size,c.sections)
  function find(kind, match) {
    const hits=files.filter(x=>x.kind===kind && match(x.data))
    assert.equal(hits.length,1)
    return hits[0]
  }
  const route=request.match(/primary button at (\/\S+?)\./)[1]
  assert.equal(route,c.target)
  const page=find('Page',p=>p.path===route)
  const menu=find('Menu',m=>m.id===page.data.menu)
  const op=menu.data.items[page.data.primary].operation
  const endpoint=find('Request',r=>r.id===op)
  assert.deepEqual(c.locations,{page:page.number,menu:menu.number,request:endpoint.number})
  const answer={tool:'trace',arguments:{...endpoint.data.production,operation:op,menu:menu.data.id,action:page.data.primary}}
  return {answer,files,preview:endpoint.data.preview,otherAction:page.data.secondary}
}

test('Long cases have one independently recoverable chain and deterministic labels',()=>{
  for (const sections of [3,4,5,12,59,61,420,1200]) {
    const c=makeCase({sections,position:'middle'})
    assert.deepEqual(makeCase({sections,position:'middle'}).messages,c.messages)
    const {answer}=trace(c)
    assert.deepEqual(answer,c.expected)
    assert.equal(c.grade(JSON.stringify(answer)).passed,true)
  }
})

test('Position is the only change to a fixed-size experiment',()=>{
  for(const sections of [13,60,301]) {
    const variants=['early','middle','end'].map(position=>makeCase({sections,position}))
    const [a,b,c]=variants
    assert.ok(a.locations.page < b.locations.page && b.locations.page < c.locations.page)
    const rotated=new Set(Object.values(a.locations))
    const sources=variants.map(v=>trace(v).files)
    const names=sources[0].map(x=>x.path).sort()
    for(const [index,variant] of variants.entries()){
      assert.equal(new Set(Object.values(variant.locations)).size,3)
      assert.deepEqual(variant.expected,a.expected)
      assert.deepEqual(variant.messages[0],a.messages[0])
      assert.equal(variant.messages[1].content.length,a.messages[1].content.length)
      assert.deepEqual(sources[index].map(x=>x.path).sort(),names)
      for (let i=0;i<sections;i++)if(!rotated.has(i+1))assert.deepEqual(sources[index][i],sources[0][i])
    }
  }
})

test('Grader rejects skipped joins, plausible wrong branches and malformed output',()=>{
  const c=makeCase({sections:61,position:'end'})
  const {answer,preview,otherAction}=trace(c)
  const patch=changes=>JSON.stringify({...answer,arguments:{...answer.arguments,...changes}})
  for(const field of Object.keys(answer.arguments)){
    assert.equal(c.grade(patch({[field]:undefined})).passed,false)
    assert.equal(c.grade(patch({[field]:'wrong'})).passed,false)
  }
  for(const text of ['','null','[]','{}',patch(preview),patch({action:otherAction}),patch({extra:true}),
    JSON.stringify({...answer,tool:'other'}),JSON.stringify(answer)+' extra'])assert.equal(c.grade(text).passed,false)
  c.expected.arguments.menu='wrong'
  assert.equal(c.grade(JSON.stringify(c.expected)).passed,false)
  assert.equal(c.grade(JSON.stringify(answer,null,2)).passed,true)
})

test('Invalid cases are rejected before generating a corpus',()=>{
  for(const sections of [0,2,45.5,NaN,Infinity,'10',20001])assert.throws(()=>makeCase({sections}),RangeError)
  assert.throws(()=>makeCase({position:'unknown'}),RangeError)
})

