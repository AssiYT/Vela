import test from 'node:test'
import assert from 'node:assert/strict'
import {isConversation,converse,withRoutes,conversationHistory} from '../server/chat.mjs'

const chat=(prompt,answer)=>({prompt,answer,route:'chat'})
const physics=chat('Explain physics.','Physics studies matter and energy.')
const older=chat('Explain cooking.','Rice needs water.')
const workspace={prompt:'Add keyboard shortcuts.',answer:'Press Space.',route:'workspace'}

async function assemble(prompt,history){
  let captured
  await converse({prompt,history,emit(){},async infer(model,messages){
    assert.equal(captured,undefined)
    captured=messages
    return {text:'A reply.',stats:{}}
  }})
  const [system,...exchanges]=captured
  return {system:system.content,content:exchanges.map(m=>m.content)}
}

test('a long chain keeps its subject plus three newest exchanges within the original budget',async()=>{
  const chain=Array.from({length:7},(_,i)=>chat('Why?', 'Reason '+i))
  const history=Object.freeze([older,workspace,physics,...chain])
  const {content,system}=await assemble('Why not?',history)
  assert.match(system,/follow-up/)
  assert.deepEqual(content,[physics.prompt,physics.answer,...chain.slice(-3).flatMap(t=>[t.prompt,t.answer]),'Why not?'])
})

test('history recovers the subject beyond ten turns, including old read-only threads',async()=>{
  for(const tagged of [true,false]){
    const chain=Array.from({length:40},(_,i)=>chat('Why?', 'Reason '+i))
    const history=Object.freeze([older,workspace,...[physics,...chain].map(t=>tagged?t:
      Object.freeze({prompt:t.prompt,answer:t.answer,tools:[{name:'Read'}]}))])
    const recent=conversationHistory(history)
    assert.equal(recent.length,10)
    assert.ok(recent.every(t=>t.route==='chat'))
    assert.equal(isConversation({prompt:'And then?'},recent.at(-1)),true)
    const {content}=await assemble('And then?',recent)
    assert.deepEqual(content,[physics.prompt,physics.answer,...chain.slice(-3).flatMap(t=>[t.prompt,t.answer]),'And then?'])
    assert.equal(conversationHistory(history,1)[0].answer,'Reason 39')
    assert.deepEqual(conversationHistory(history,0),[])
    assert.equal(conversationHistory(history,4)[0].answer,physics.answer)
  }
})

test('older chat history cannot jump a workspace, failure, web result or demo',()=>{
  const chain=Array.from({length:18},()=>chat('Why?', 'A short reply.'))
  for(const t of [workspace,{...physics,error:true},{...physics,sample:true},{...physics,route:'web'},
    {prompt:'Why?',answer:'Recent data',tools:[{name:'Open page'}]},
    {prompt:'Why?',answer:'Edits',touched:['index.html']},
    {prompt:'Why?',answer:'Read file',pins:['index.html']}]){
    assert.deepEqual(conversationHistory([physics,t]),[])
    assert.deepEqual(conversationHistory([physics,t,...chain]),chain.slice(-10))
  }
  assert.equal(conversationHistory([older,...chain,physics,...chain])[0].prompt,physics.prompt)
})

test('an untagged legacy thread has a bounded classification cost',()=>{
  let visits=0
  const history=Array.from({length:5000},()=>({get prompt(){visits++;return 'Why?'},answer:'No subject.'}))
  assert.deepEqual(conversationHistory(history),[])
  assert.ok(visits<300)
})

test('short clarifications follow the latest answer across languages without workspace tools',async()=>{
  const history=withRoutes([older,workspace,{prompt:'Wyjaśnij fizykę.',answer:'Fizyka bada materię.',tools:[{name:'Read'}]}])
  for(const prompt of ['Dlaczego?', 'А почему нет?', '¿Por qué?', 'Why would it matter?', 'What if it didn’t?', 'And then?', '???']){
    assert.equal(isConversation({prompt,web:'auto'},history.at(-1)),true,prompt)
    const {content,system}=await assemble(prompt,history)
    assert.match(system,/follow-up/,prompt)
    assert.equal(content[0],'Wyjaśnij fizykę.',prompt)
    assert.equal(content.at(-2),history.at(-1).answer,prompt)
    assert.ok(!content.includes(older.answer),prompt)
    history.push(chat(prompt,'Reply to '+prompt))
  }
})

test('a brief acknowledgement does not displace the subject of why',async()=>{
  const {content}=await assemble('How is that possible?',[older,physics,chat('Thanks!',"You're welcome.")])
  assert.deepEqual(content,[physics.prompt,physics.answer,'How is that possible?'])
})

test('translated why questions require chat and match the complete request',async()=>{
  for(const prompt of ['Czemu nie?', 'Почему?', '¿Por qué no?', 'Pourquoi pas ?', 'Warum?', '为什么？', 'なぜ？']){
    assert.equal(isConversation({prompt},physics),true,prompt)
    assert.equal(isConversation({prompt},workspace),false,prompt)
    assert.equal(isConversation({prompt:prompt+' Fix the timer.'},physics),false,prompt)
    const {content}=await assemble(prompt,[older,physics])
    assert.deepEqual(content,[physics.prompt,physics.answer,prompt])
  }
})

test('a topic never jumps across workspace, demo, failed or web turns in forced Chat',async()=>{
  for(const boundary of [workspace,{...physics,sample:true},{...physics,error:true},{...physics,route:'web'}]){
    const history=[older,boundary]
    assert.deepEqual((await assemble('Why?',history)).content,['Why?'])
    history.push(chat('Tell me more.','Which part?'))
    assert.deepEqual((await assemble('And then?',history)).content,['Tell me more.','Which part?','And then?'])
  }
})

test('a short question cannot overrule project, search, or explicit mode choices',()=>{
  for(const prompt of ['Dlaczego?', 'А почему нет?', '¿Por qué?', 'And then?', '???', 'Yes please', 'Tell me more please']){
    for(const previous of [undefined,workspace,{...physics,error:true}]){
      assert.equal(isConversation({prompt},previous),false,prompt)
    }
    for(const extra of [{web:'on'},{pins:['clock.js']},{mode:'deep'}]){
      assert.equal(isConversation({prompt,...extra},physics),false,prompt)
    }
  }
  for(const prompt of ['Why would it matter in this project?', 'And then fix it', 'Why is that timer slow?',
    'Dlaczego nie działa app.js?', 'Why does it call setTimer?', 'How would this work on the web?', 'Why? Then delete it.']){
    assert.equal(isConversation({prompt},physics),false,prompt)
  }
})
