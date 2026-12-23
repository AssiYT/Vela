import test from 'node:test'
import assert from 'node:assert/strict'
import {runAgent} from '../server/agent.mjs'
import {webSession} from '../server/web.mjs'

test('subject-free replies do not search generic words or authorize a topic from earlier turns',async()=>{
  const sent=[]
  const webTools={search:async q=>{sent.push(q);return []},read:async u=>{sent.push(u);return {url:u,text:'unexpected'}}}
  const history=[{role:'user',content:'Prior private work SECRET_1'},{role:'assistant',content:'Previous answer SECRET_2.'}]
  for(const prompt of ['Why?','why not','how so?','Still broken!','that didn’t work.',"It doesn't work!",
    'Can you check again?', 'Please fix it','Make it shorter','Which source says that?', 'Thanks!']){
    const session=webSession(prompt,'on',webTools)
    assert.equal(session.first,null,prompt)
    assert.throws(()=>session.prepare({web:prompt+' SECRET_1'}),/short public topic/)
    await runAgent({workspace:{list:()=>[],read:()=>'',changes:()=>[],search:()=>[]},
      web:'on',mode:'ask',model:'fixture',signal:new AbortController().signal,webTools,history,prompt,
      infer:async(_model,messages)=>{
        assert.ok(messages.some(m=>m.content.includes('Previous answer SECRET_2.')))
        return {text:'{"answer":"Done."}',stats:{}}
      }
    })
  }
  assert.deepEqual(sent,[])
})

test('explicit topics, commands, older first-line behavior and direct links retain their grants',()=>{
  for(const [prompt,query] of [
    ['Why does React hydration fail?', 'Why does React hydration fail'],
    ['Tell me more about CSS', 'more CSS'],
    ['Compare Rust and Go','Compare Rust Go'],
    ['Search for why','why'], ['Please search for links','links'],
    ['Why?\nCheck the syntax', 'Why'],
    ['Wikipedia: history of photography','Wikipedia history photography']
  ]) assert.deepEqual(webSession(prompt,'on').first,{web:query},prompt)
  const url='https://manual.example.org/guide'
  assert.deepEqual(webSession('Check again\n'+url,'on').first,{open:url})
})
