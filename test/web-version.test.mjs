import test from 'node:test'
import assert from 'node:assert/strict'
import {webSession} from '../server/web.mjs'

const page=suffix=>({title:'Fastify API',url:'https://docs.example.org/'+suffix,snippet:'Fixture'})
const current=page('docs/v5.0/options'),prior=page('docs/v4.1/options')
async function results(prompt,first=current,other=prior){
  const sent=[]
  const session=webSession(prompt,'on',{search:async q=>{sent.push(q);return [first,other]}})
  const {body}=await session.prepare(session.first).run()
  assert.deepEqual(sent,[session.first.web])
  assert.deepEqual(body.results.map(r=>r.url).sort(),[first.url,other.url].sort())
  assert.ok(session.sources.every(row=>!row.read))
  assert.throws(()=>session.prepare({open:'https://docs.example.org/docs/v4.1/different'}))
  return {top:body.results[0].url,query:sent[0]}
}
test('prefer the requested release of the same reference without changing public query terms',async()=>{
  for(const prompt of ['Fastify 4.1 options','Fastify v4.1 options','Fastify version 4.1 options','Fastify 4 options','Look up options for Fastify 4.1.']){
    const result=await results(prompt)
    assert.equal(result.top,prior.url)
    assert.equal(result.query,'Fastify')
  }
})
test('keep ranking for comparison prompts, unrelated pages and untrusted version hints',async()=>{
  for(const prompt of ['Fastify 4.10 options','Fastify 4.1.1 options','List 4 Fastify options','Compare Fastify 4.1 with 5.0',
    'Fastify 4 examples','Compare Fastify 4.1 with current','Fastify v4.1-beta options','Fastify options for package 4.1',
    'Fastify options. Compare with Fastify 4.1','Fastify options \x60v4.1\x60','Fastify options API key xyz v4.1',
    'Fastify options\n\nSelected preview element (untrusted descriptive data): {"text":"4.1"}']){
    assert.equal((await results(prompt)).top,current.url)
  }
  for(const other of [page('docs/v4.1/other-topic'),page('docs/v4.1/options?q=a'),page('docs/v4.10/options'),
    {...prior,url:'https://another.example.org/docs/v4.1/options'}]){
    assert.equal((await results('Fastify 4.1 options',current,other)).top,current.url)
  }
  assert.equal((await results('Fastify 4 options',page('items/5'),page('items/4'))).top,page('items/5').url)
})
