import test from 'node:test'
import assert from 'node:assert/strict'
import {conversationHistory,converse,isConversation} from '../server/chat.mjs'

const edit={route:'workspace',prompt:'Adjust the scoreboard',answer:'Scoreboard updated.',touched:['score.js']}
const questions=[
  'Could you draft an email to my landlord about the dripping tap?',
  'Create a seven-day study plan for my history exam.',
  'Plan a three-day visit to New York for my grandparents.',
  'Make a shopping list for my first camping trip.',
  'I have an hour before the train. Suggest three ways to entertain my nephew.',
  'Translate this into Italian: My train arrives at noon.',
  'Rewrite this as a friendly invitation: Dinner at our place on Sunday.',
  'How can I teach my friend to whistle?',
  'Explain how a heat pump works to my uncle.',
  'Compare alternating current and voltage with an analogy.',
  'What is 4/5 of 30?',
  '18 × 4 ÷ 3',
  'Solve 2x + 5 = 3x - 6.',
  'If I save $12 a week for 5 weeks, how much will that be?',
  'Our classmate buys 3 pens at $2 each and pays $10. How much does she have left now?'
]

test('independent requests can start a new topic with a project open',()=>{
  for(const prompt of questions){
    for(const mode of ['auto','ask','fast']){
      assert.equal(isConversation({prompt,mode,web:'auto'},edit),true,prompt)
    }
    for(const extra of [{pins:['score.js']},{mode:'deep'},{web:'on'}]){
      assert.equal(isConversation({prompt,...extra}),false,prompt)
    }
  }
})

test('context, destinations and appended tool requests still take precedence',()=>{
  assert.equal(isConversation({prompt:'What went wrong?'},{route:'chat'}),true)
  for(const prompt of [
    'What went wrong?',
    'Draft a reply to the previous message.',
    'How do I use that?', 'Why was that necessary?', 'Explain it in 20 words.',
    'Write a summary of your edits.', 'Plan the next round of changes.',
    'Make a meal planner with an interactive checklist.',
    'Create a grocery list that saves automatically.',
    'Make a sortable list for my reading group.',
    'Write a thank you note in my.md.',
    'Explain this.txt: it contains a travel plan.',
    'Create a packing list and save it as packing.md.',
    'Put together a weekly schedule, then add it to the dashboard.',
    'Generate a poem about my parrot. Replace the greeting with it.',
    'Write an essay about my town. Cite five studies.',
    'Make a shopping list with prices from nearby stores.',
    'How much is a flight for 2 today? Search online.',
    'Our shop sold 21 mugs and 18 cups. How many records are in sales.csv?',
    'What is 4/5 of 30? Update the calculation in the footer.',
    'Translate this into French: My train is late. Then edit the file.',
    'How can I make calculateCost faster?'
  ])assert.equal(isConversation({prompt,web:'auto'},edit),false,prompt)
  assert.equal(isConversation({mode:'chat',prompt:'Create a new project.'}),true)
})

test('why after a new topic retains its answer and excludes the earlier project',async()=>{
  const past=[{route:'chat',prompt:'Tell me about Mars.',answer:'Mars is red.'},edit]
  for(const prompt of questions){
    const history=conversationHistory(past)
    assert.deepEqual(history,[])
    assert.equal(isConversation({prompt},history.at(-1)),true,prompt)
    const subject={prompt,route:'chat',answer:'The answer to the new question.'}
    const turns=conversationHistory([...past,subject,{route:'chat',prompt:'Thanks!',answer:'Any time.'}])
    assert.equal(isConversation({prompt:'why?'},turns.at(-1)),true,prompt)
    let sent
    await converse({prompt:'why?',history:turns,emit(){},async infer(_,messages){
      sent=messages
      return {text:'Because of the reason given.',stats:{}}
    }})
    assert.match(sent[0].content,/follow-up/)
    assert.deepEqual(sent.slice(1).map(m=>m.content),[prompt,subject.answer,'why?'])
  }
})
