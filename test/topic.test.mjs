import test from 'node:test'
import assert from 'node:assert/strict'
import {converse,isConversation,withRoutes} from '../server/chat.mjs'

const project={prompt:'Add timer shortcuts',answer:'Press Space and R.',sample:true,tools:[{name:'Edit'}]}
const question={prompt:'explain physics in 100 words',answer:'Physics studies matter, energy, gravity and motion.',tools:[{name:'Read'}]}
test('why and why not follow the physics answer even in an untagged old thread',async()=>{
 for(const route of [undefined,'chat']){
  const history=withRoutes([project,{...question,route}])
  for(const prompt of ['why?','why not','how so?','explain that','how does it work?']){
   assert.equal(isConversation({prompt,web:'auto'},history.at(-1)),true,prompt)
   let answer=await converse({history,model:'fixture',prompt,contextSize:40960,signal:new AbortController().signal,emit(){},
    async infer(model,messages){
     assert.ok(!JSON.stringify(messages).includes('shortcuts'))
     assert.equal(messages.at(-1).content,prompt)
     assert.equal(messages.at(-2).content,history.at(-1).answer)
     return {text:'Because gravity describes how matter attracts other matter.',stats:{}}
    }})
   history.push({prompt,answer,route:'chat'})
  }
 }
})
test('unrelated prior chat, web evidence and workspace changes cannot become the topic',async()=>{
 const context=withRoutes([{prompt:'Tell me about cooking.',answer:'Rice takes 20 minutes.',route:'chat'},project,question])
 await converse({prompt:'why?',history:context,signal:new AbortController().signal,emit(){},
  async infer(model,msgs){
   assert.deepEqual(msgs.slice(1).map(m=>m.content),[question.prompt,question.answer,'why?'])
   return {text:'Because matter interacts.',stats:{}}
  }})
 for(const prev of [project,{...question,tools:[{name:'Open page'}]},{...question,touched:['app.js']},{...question,error:true}]){
   assert.equal(isConversation({prompt:'why not?'},withRoutes([prev])[0]),false)
 }
 for(const prompt of ['Fix this in App.tsx','why is our timer broken?','why not change the app','What about the code?']){
   assert.equal(isConversation({prompt},context.at(-1)),false)
 }
})

test('natural follow-ups keep the physics context through routing and prompt construction',async()=>{
 const history=withRoutes([{route:'chat',prompt:'Explain cooking',answer:'Rice takes 20 minutes.'},project,question])
 for(const prompt of [
  'how does it work?', 'Why tho?', 'why not, exactly?', 'what’s that?', 'what about it?',
  'Give me another example.', 'go deeper', 'OK, why?', 'Explain it like I’m five.',
  'make it shorter please', 'In 50 words', 'Make that 50 words.', 'now in Spanish',
  'Could you translate it into Portuguese, please?'
 ]){
  assert.equal(isConversation({prompt,web:'auto'},history.at(-1)),true,prompt)
  await converse({prompt,history,emit(){},async infer(model,msgs){
   assert.match(msgs[0].content,/follow-up/,prompt)
   assert.deepEqual(msgs.slice(1).map(m=>m.content),[question.prompt,question.answer,prompt],prompt)
   return {text:'Matter interacts.',stats:{}}
  }})
 }
})

test('continued chat stays bounded to the current topic and allows a new subject',async()=>{
 const history=withRoutes([
  {prompt:'Explain cooking',answer:'Rice takes 20 minutes.'},question,
  {prompt:'How does it work?',answer:'Forces can change motion.'}
 ])
 for(const prompt of ['Go deeper.', 'How does photosynthesis work?']){
  assert.equal(isConversation({prompt},history.at(-1)),true)
  await converse({prompt,history,emit(){},async infer(model,msgs){
   if(prompt==='Go deeper.'){
    assert.deepEqual(msgs.slice(1).map(m=>m.content),[question.prompt,question.answer,
      'How does it work?','Forces can change motion.',prompt])
   }else assert.doesNotMatch(msgs[0].content,/follow-up/)
   return {text:'A reply.',stats:{}}
  }})
 }
})

test('bounded follow-ups retain standalone routes and cannot override tool requests',()=>{
 const chat={route:'chat'}
 for(const prompt of ['In 50 words','Translate it to Spanish','Explain it like I’m five','Make it shorter please']){
  for(const previous of [undefined,project,{route:'workspace'},{route:'chat',error:true}]){
   assert.equal(isConversation({prompt},previous),false,prompt)
  }
  for(const opts of [{mode:'deep'},{pins:['app.js']},{web:'on'}]){
   assert.equal(isConversation({prompt,...opts},chat),false,prompt)
  }
 }
 assert.equal(isConversation({prompt:'Give me another example.'}),true)
 for(const prompt of ['Translate it to Python','Now in React','How does setTimer work?',
   'Why does calculateTotal fail?', 'Make it shorter please and edit README.md',
   'Go deeper and search the web', 'How does it work in our project?']){
  assert.equal(isConversation({prompt},chat),false,prompt)
 }
})
