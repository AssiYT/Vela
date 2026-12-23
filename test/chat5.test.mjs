import test from 'node:test'
import assert from 'node:assert/strict'
import {conversationHistory,converse,isConversation,workspaceTopic} from '../server/chat.mjs'

const chat=(prompt,answer)=>({route:'chat',prompt,answer,tools:[]})
const physics=chat('Explain physics.','Matter and energy interact.')
const rice=chat('How do I cook rice?','Use water.')
const project={route:'workspace',prompt:'Add timer shortcuts.',answer:'Press Space.',tools:[{name:'Edit'}]}
const route=(turns,prompt)=>isConversation({prompt,web:'auto'},conversationHistory(turns).at(-1))

async function request(turns,prompt){
  assert.ok(route(turns,prompt),prompt)
  let input
  await converse({prompt,history:conversationHistory(turns),emit(){},async infer(model,messages){
    assert.equal(input,undefined)
    assert.match(messages[0].content,/follow-up/)
    input=messages.slice(1).map(m=>m.content)
    return {text:'A reply.',stats:{}}
  }})
  return input
}

test('a project or web request still owns why after a polite aside',()=>{
  const thanks=chat('Thanks!',"You're welcome.")
  for(const boundary of [project,{...project,route:'web'}, {...project,route:'chat'},
    {...project,route:'chat',tools:[{name:'Open page'}]}]){
    const turns=[physics,boundary]
    assert.equal(route(turns,'why?'),false)
    assert.equal(route(turns,'Explain why?'),false)
    assert.equal(route([...turns,thanks],'why?'),false)
    assert.equal(route([...turns,thanks,chat('OK, thanks!','Of course.')],'why not?'),false)
  }
  const legacy=[physics,project,{prompt:'Thanks!',answer:'Sure.'},{prompt:'why?',answer:'For convenience.'}]
  assert.equal(route(legacy,'why not?'),false)
})

test('a chat consisting only of a greeting does not switch on workspace tools',()=>{
  assert.equal(route([chat('Hi!', 'Hello.')],'Why?'),true)
  assert.equal(route([{prompt:'Hi!',answer:'Hello.'},{prompt:'Why?',answer:'Why what?'}],'...'),true)
})

test('a brief acknowledgement never becomes the subject of a follow-up',async()=>{
  const turns=[rice,physics]
  for(const prompt of ['I see.', 'Got it!', 'OK, thanks.','Makes sense.', 'Thanks!']){
    assert.ok(route(turns,prompt),prompt)
    turns.push(chat(prompt,'Glad that helped.'))
  }
  assert.deepEqual(await request(turns,'Why?'),[physics.prompt,physics.answer,'Why?'])
})

test('an acknowledgement between the physics question and why does not reopen a timer task',async()=>{
  for(const phrase of ['That makes sense.', 'That makes sense, thanks!', 'That helps.', 'I get it.', 'Understood.']){
    assert.ok(route([project,physics],phrase),phrase)
    const turns=[project,physics,chat(phrase,'Glad that helped.')]
    assert.deepEqual(await request(turns,'why?'),[physics.prompt,physics.answer,'why?'])
    assert.equal(route([physics,project,chat(phrase,'Sure.')],'why?'),false)
  }
  assert.equal(route([physics],'That makes sense. Fix the timer button now.'),false)
  assert.equal(route([physics],'I get it. Search online for live results.'),false)
  assert.deepEqual(await request([project,physics],'That makes sense, why not?'),[physics.prompt,physics.answer,'That makes sense, why not?'])
})

test('ellipses keep the latest general topic and the exact user text',async()=>{
  for(const prompt of ['…why not?', '...Why?', 'Why…?', '...', '…', 'OK… how does that work?']){
    assert.deepEqual(await request([rice,physics],prompt),[physics.prompt,physics.answer,prompt])
    assert.equal(route([physics,project],prompt),false,prompt)
  }
})

test('a concise correction remains attached to its question without carrying unrelated history',async()=>{
  const turns=[rice,physics]
  for(const prompt of ['No, I meant gravity.', 'I mean why?', 'I meant the first one.']){
    assert.deepEqual(await request(turns,prompt),[physics.prompt,physics.answer,prompt])
    assert.equal(route([physics,project],prompt),false)
  }
  turns.push(chat('No, I meant gravity.','Gravity curves spacetime.'))
  assert.deepEqual(await request(turns,'And then?'),[physics.prompt,physics.answer,turns[2].prompt,turns[2].answer,'And then?'])
})

test('correction and hesitation markers cannot hide requests for tools',()=>{
  for(const prompt of ['No, I meant change the color', 'I meant the header', 'I meant resetTimer',
    'I meant app.js', 'I mean search the web', 'I meant Python', 'I meant React', 'I meant gravity, then add a graphic',
    'Why… delete that', '…fix it', 'OK… what about our website?', 'Got it, now fix the timer']){
    assert.equal(route([physics],prompt),false,prompt)
  }
  for(const prompt of ['I meant the first one.', 'I see.', '…why?']){
    for(const opts of [{mode:'deep'},{web:'on'},{pins:['clock.js']}]){
      assert.equal(isConversation({prompt,...opts},physics),false,prompt)
    }
  }
})

test('a different example keeps the corrected subject inside the four-exchange budget',async()=>{
  const correction=chat('No, I meant gravity.','Gravity curves spacetime.')
  const example=chat('Give me an example.','A falling ball.')
  const why=chat('Why?','Because of the attraction.')
  const prompt='Give me another example.'
  for(const n of [2,3,4,5,7,8]){
    const turns=[rice,physics,correction,example,...Array(n).fill(why)]
    assert.deepEqual(await request(turns,prompt),
      [...[correction,example,why,why].flatMap(t=>[t.prompt,t.answer]),prompt])
  }
})

test('same-message acknowledgements keep a question on its route without hiding tool requests',async()=>{
  for(const prefix of ['Got it. ', 'I see, ', 'OK thanks, ', 'Wait… ', 'Wait! ', 'Thanks… ', 'Makes sense! ']){
    const prompt=prefix+'Why?'
    assert.deepEqual(await request([rice,physics],prompt),[physics.prompt,physics.answer,prompt])
    assert.equal(route([physics,project],prompt),false)
    assert.equal(isConversation({prompt,pins:['clock.js']},physics),false)
    for(const action of ['Why? Update the project.', 'Search the web', 'Open main.js', 'Explain our app'])
      assert.equal(route([physics],prefix+action),false)
  }
})

test('pinned replies cannot enter a later chat regardless of their historical route label',()=>{
  for(const source of [undefined,'chat','workspace']){
    const pinned={...chat('Why?','Attachment content.'),route:source,mode:'chat',pins:['index.html']}
    const next=chat('Why?','A separate answer.')
    for(const n of [0,1,9,10,20]){
      const recent=conversationHistory([physics,pinned,...Array(n).fill(next)])
      assert.deepEqual(recent,Array(Math.min(n,10)).fill(next))
    }
    assert.equal(route([physics,pinned],'Why?'),false)
    assert.deepEqual(conversationHistory([physics,pinned,rice]),[rice])
  }
})

test('a dash or ellipsis around a correction cannot hide a request for tools',async()=>{
  for(const sep of [' — ', '… ', ' - ', '–']){
    const lead='No'+sep+'I meant '
    const prompt=lead+'gravity.'
    assert.deepEqual(await request([rice,physics],prompt),[physics.prompt,physics.answer,prompt])
    for(const tail of ['the header','change the date','search the web','app.js'])
      assert.equal(route([physics],lead+tail),false)
  }
})

test('a change review after a chat returns to the workspace without hijacking general questions',()=>{
  const turns=[project,physics]
  for(const prompt of ['What are the changes?', 'What about the last change?', 'What about previous edits?',
    'Are there any unsaved changes?', 'What have you changed?', 'What did you actually change?',
    'No, I meant the changes.', 'Can u redo that?', 'No, I meant redo that.', 'I meant roll back.'])
    assert.equal(route(turns,prompt),false,prompt)
  for(const prompt of ['What are the changes in momentum?', 'What happens when velocity changes?',
    'How do seasons change?', 'Why does a ball roll back?'])assert.equal(route(turns,prompt),true,prompt)
})

test('snake_case functions and constants use workspace like camelCase without capturing math or emphasis',()=>{
  for(const prompt of ['Why does get_user fail?', 'Why is MAX_RETRIES ignored?', 'What does parse_http_response return?',
    'Explain user_id.', 'Why does getUser fail?']){
    assert.equal(route([project,physics],prompt),false,prompt)
    assert.equal(route([],prompt),false,prompt)
    assert.equal(isConversation({prompt,mode:'chat'},physics),true,prompt)
  }
  for(const prompt of ['Explain momentum in simple words.', 'Why is x_1 negative?', 'Explain log_10 and log_2.',
    'What is F_net?', 'Explain _gravity_ and __inertia__.', 'Why does **light** bend?', 'Describe a blue-green color.']){
    assert.equal(route([project,physics],prompt),true,prompt)
    assert.equal(route([],prompt),true,prompt)
  }
})

test('a runtime symptom paired with an expression returns to the project after chat',()=>{
  const turns=[project,physics]
  for(const prompt of ['Why is list[0] undefined?', 'Explain why arr[i] is undefined.',
    'What does user?.name return?', 'Why does x => x+1 fail?', 'Why does data["id"] return null?',
    'Why does value === null fail?']){
    assert.equal(route(turns,prompt),false,prompt)
    assert.equal(route([],prompt),false,prompt)
    assert.equal(isConversation({prompt,mode:'chat'},physics),true,prompt)
  }
  for(const prompt of ['Explain the notation a[i].', 'What is the meaning of p => q in logic?',
    'Explain the claim in paragraph[1].', 'Why does a boomerang return?', 'What is an undefined fraction?'])
    assert.equal(route(turns,prompt),true,prompt)
})

test('dotted abbreviations in prose are not file references and cannot mask a file',()=>{
  for(const prompt of ['Explain optics, e.g. a rainbow.', 'Why do objects fall, e.g., an apple?',
    'Describe a pendulum, i.e. a swinging bob.']){
    assert.equal(route([project],prompt),true,prompt)
    assert.equal(route([physics],prompt),true,prompt)
  }
  for(const prompt of ['Explain e.g. app.ts.', 'What about e.g.js?', 'Why is a.c broken?',
    'Describe the UI, e.g. the sidebar.'])assert.equal(route([physics],prompt),false,prompt)
})

test('connected why questions retain the same subject across pronouns and languages',async()=>{
  for(const prompt of ['And why does this happen?', 'But why did that happen?', 'So why would it happen?',
    'And is that important?', 'Und warum?', 'Et pourquoi pas ?', '¿Y por qué?', '¿Y por qué no?']){
    assert.deepEqual(await request([rice,physics],prompt),[physics.prompt,physics.answer,prompt])
    assert.equal(route([physics,project],prompt),false,prompt)
    assert.equal(route([physics],prompt+' Fix the timer.'),false,prompt)
  }
})

test('a simplification keeps the last exchange, including when a workspace agent compacts history',async()=>{
  const eclipse=chat('What causes a lunar eclipse?','Earth passes between the Sun and Moon. Its shadow moves across the Moon.')
  const history=[project,eclipse].flatMap(t=>[{role:'user',content:t.prompt},{role:'assistant',content:t.answer}])
  for(const prompt of ['Explain that more simply.', 'Can you say that more simply?', 'More simply, please.',
    'Explain it in simpler terms.', 'Can you put this in plain English?', 'In simple words.',
    'Could you rephrase that in plain language?', 'Rewrite it more simply.',
    'Explain it in one sentence.', 'In a short paragraph.', 'Can you put this in 3 bullet points?',
    'In just two lines, please.']){
    assert.deepEqual(await request([rice,eclipse],prompt),[eclipse.prompt,eclipse.answer,prompt])
    assert.deepEqual(workspaceTopic(prompt,history,10000).map(m=>m.content),[eclipse.prompt,eclipse.answer])
    assert.equal(route([eclipse,project],prompt),false,prompt)
    assert.equal(isConversation({prompt,pins:['index.js']},eclipse),false)
  }
  for(const prompt of ['Rewrite that function more simply.', 'Rewrite src/main.ts in simpler terms.',
    'Explain that more simply and edit the file.', 'Rewrite it in Python.',
    'Rewrite this function in three lines.', 'Explain it in one sentence and edit the file.']){
    assert.equal(route([eclipse],prompt),false,prompt)
    assert.equal(workspaceTopic(prompt,history,10000),undefined,prompt)
  }
  for(const prompt of ['Explain photosynthesis more simply.', 'Describe gravity in simple terms.']){
    assert.equal(route([eclipse],prompt),true,prompt)
    assert.equal(workspaceTopic(prompt,history,10000),undefined,prompt)
  }
})

test('a short correction selecting one of the proposed alternatives stays on its route',async()=>{
  const choice=chat('How can I cool tea?', 'Stir it or use a wider cup.')
  const history=[{role:'user',content:choice.prompt},{role:'assistant',content:choice.answer}]
  for(const prompt of ['No, the second one.', 'Actually, the other one.', 'No — the first one!', 'No… the last part.']){
    assert.deepEqual(await request([physics,choice],prompt),[choice.prompt,choice.answer,prompt])
    assert.equal(route([choice,project],prompt),false,prompt)
    assert.equal(isConversation({prompt,pins:['main.js']},choice),false)
    assert.deepEqual(workspaceTopic(prompt,history,10000).map(m=>m.content),[choice.prompt,choice.answer])
  }
  for(const prompt of ['No, the other button.', 'Actually, rewrite the second one.', 'No, the last file.',
    'No, the second one in main.js', 'No, the first one. Search the web.']){
    assert.equal(route([choice],prompt),false,prompt)
    assert.equal(workspaceTopic(prompt,history,10000),undefined,prompt)
  }
})
