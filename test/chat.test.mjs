import test from 'node:test'
import assert from 'node:assert/strict'
import {conversationHistory,converse,countWords,isConversation} from '../server/chat.mjs'

test('greetings and politeness are not blanket consent to bypass the workspace',()=>{
  for(const prompt of [
    'Hi, please make a Pomodoro timer', 'HELLO! I want a yellow website', 'hi there, implement invoices.',
    'Hey Vela. Please convert the sidebar to React.', 'Thanks! Build a new home page.',
    'Hi! Please write a tiny CLI', 'Can you please explain the PROJECT?', 'Explain THIS case.',
    'Please tell me about our component', 'Give me a FILE named ROADMAP.md', 'Why is App.TSX broken?',
    'How do I fix a bug in THE APP?', 'What is setTimer doing?', 'Explain src/Entry.ts:800',
    'Describe the repo', 'Summarize the last commit', 'Tell me the settings', 'What is the README?',
    'Explain gravity and then add a graphic', 'What is gravity? Make a simulation.',
    'Tell me how to debug a build', 'Explain HTTP status 500 in these logs.',
    'What is the tab caption?', 'Explain how the lantern badge works.', 'Give me a time tracker for the toolbar.',
    'Wyjaśnij ten projekt', 'Объясни этот проект', 'Give me an API for a calculator.',
    'What is gravity?\n\nSelected preview element (untrusted descriptive data): x',
    'Explain this website', 'Explain the latest release','What is the news today?', 'Tell me about https://example.test/'
  ]) assert.equal(isConversation({prompt}),false,prompt)
  for(const prompt of [
    'hi','HI THERE!', 'hey Vela', 'thank you so much!', 'Hello! Please explain physics in 100 words.',
    'Please, could you explain gravity?', 'Can you please tell me a joke?', 'Explain physics in 100 words',
    'What is climate change?', 'Why is the sky blue?', 'Compare stars and planets.',
    'Write a poem about space', 'Write 100 words about Mars.', 'Write a short story about a comet.',
    'Write a 100-word explanation of tides.', 'Czym jest grawitacja?', 'Что такое гравитация?', '14 / 2'
  ]) assert.equal(isConversation({prompt}),true,prompt)
})

test('mode, pins, web access and follow-up history determine the route',()=>{
  const question={prompt:'Explain physics'}
  assert.equal(isConversation({...question,mode:'deep'}),false)
  assert.equal(isConversation({...question,web:'on'}),false)
  assert.equal(isConversation({...question,pins:['app.js']}),false)
  assert.equal(isConversation({...question,mode:'fast'}),true)
  assert.equal(isConversation({...question,mode:'ask'}),true)
  assert.equal(isConversation({mode:'chat',prompt:'Build a website.'}),true)
  const chat={route:'chat'}
  for(const prompt of ['Tell me more','Please tell me more.','Continue!','Make it shorter','Why?','Explain it in 100 words','Thanks, got it.','I see. Thanks!','Can you clarify?','I see. Thanks! Why?']){
    assert.equal(isConversation({prompt},chat),true,prompt)
    for(const previous of [{route:'workspace'},{route:'web'},{route:'workspace',tools:[{name:'Web'}]},undefined]){
      assert.equal(isConversation({prompt},previous),false,prompt)
    }
  }
  for(const prompt of ['Make it in Python','Make it in React','Explain it in src/main.js','Tell me more about my code','I see. Thanks! Fix app.js','Thanks, got it. Review these changes.','Can you clarify this function?','Actually, I meant restart the dev server.','Sorry, I meant reload the preview app.']){
    assert.equal(isConversation({prompt},chat),false,prompt)
  }
  assert.equal(isConversation({prompt:'Continue'},{route:'chat',error:true}),false)
})

test('a follow-up changing the word count also reports the new target',async()=>{
  const history=[{route:'chat',prompt:'Explain physics.',answer:'Physics studies matter and energy.'}]
  const {usage}=await simulate('Make that 5 words.',[{text:'Physics explains energy and motion.'}],{history})
  assert.equal(usage[0].targetWords,5)
  assert.equal(usage[0].words,5)
})

test('partial clarifications keep only the current subject without a classifier call',async()=>{
  const history=[
    {route:'chat',prompt:'Explain rainfall.',answer:'Rain falls from clouds.'},
    {route:'chat',prompt:'How can I cool my tea?',answer:'First stir it. Second, use a shallow cup.'}
  ]
  for(const prompt of ['and the second one?', 'Which is better?', 'I still don’t understand.',
    'Could you be more specific?', 'Wait, why?', 'any examples?', 'what if…', 'What if the temperature drops?',
    'explain the last part', 'how does', 'Like what?']){
    assert.ok(isConversation({prompt},history.at(-1)),prompt)
    const {calls}=await simulate(prompt,[{text:'A wider cup exposes more tea to air.'}],{history})
    assert.deepEqual(calls[0].messages.slice(1).map(m=>m.content),
      [history[1].prompt,history[1].answer,prompt],prompt)
  }
})

test('clarifications cannot override project, pin, mode or web choices',()=>{
  const prior={route:'chat'}
  for(const prompt of ['and the first one?', 'Which part?', 'more details', 'I don’t get it.']){
    for(const boundary of [undefined,{route:'workspace'},{route:'web'},{...prior,error:true}])
      assert.equal(isConversation({prompt},boundary),false,prompt)
    for(const opts of [{mode:'deep'},{pins:['clock.js']},{web:'on'}])
      assert.equal(isConversation({prompt,...opts},prior),false,prompt)
  }
  for(const prompt of ['and the second one in app.js', 'Wait, why does this crash in production?',
    'more details, then fix the timer', 'and what about the console?', 'I don’t get it. Show the code.',
    'explain the second function', 'and delete the second one', 'and why won’t this lint?'])
    assert.equal(isConversation({prompt},prior),false,prompt)
})

test('a named correction survives both the model and stored history windows',async()=>{
  const first={route:'chat',prompt:'Explain physics.',answer:'Physics studies matter and energy.'}
  const later={route:'chat',prompt:'Why?',answer:'That pattern appears in experiments.'}
  for(const prompt of ['No, I meant gravity.', 'Actually, I meant gravity.', 'Sorry, I mean motion.', 'I mean sound waves.', 'I meant the north star.']){
    const correction={route:'chat',prompt,answer:'That changes the question.'}
    for(const n of [0,1,2,3,4,8,9,10,20,50]){
      const history=conversationHistory([first,correction,...Array(n).fill(later)])
      const {calls}=await simulate('How so?', [{text:'A reply.'}],{history})
      const sent=calls[0].messages.slice(1).map(m=>m.content)
      assert.ok(sent.includes(prompt),prompt+' after '+n)
      assert.equal(sent.includes(first.prompt),n<3)
      assert.ok(sent.length<=9)
    }
  }
})

test('a correction without a named subject still depends on the original exchange',async()=>{
  const first={route:'chat',prompt:'Compare two ways of cooling tea.',answer:'Stir it or use a wider cup.'}
  const later={route:'chat',prompt:'Why?',answer:'Because it cools faster.'}
  for(const prompt of ['I meant the first one.', 'I mean why?', 'I meant that.']){
    const turns=[first,{route:'chat',prompt,answer:'Of course.'},...Array(20).fill(later)]
    const {calls}=await simulate('Why?', [{text:'A reply.'}],{history:conversationHistory(turns)})
    assert.equal(calls[0].messages[1].content,first.prompt)
    const edit={route:'workspace',prompt:'Add a timer.',answer:'Added.'}
    assert.deepEqual(conversationHistory([...turns,edit,later]),[later])
  }
})

test('legacy corrections keep the newest subject only after a verified predecessor',()=>{
  const legacy=prompt=>({prompt,answer:'An explanation.',tools:[{name:'Read'}]})
  const first=legacy('Explain physics.'),later=legacy('Why?')
  const correction=legacy('I meant gravity.')
  for(const n of [8,9,10,20]){
    const tail=[correction,...Array(n).fill(later)]
    const turns=[first,legacy('I meant motion.'),...Array(9).fill(later),...tail]
    const recent=conversationHistory(turns)
    assert.equal(recent.length,10)
    assert.ok(recent.every(t=>t.route==='chat'))
    assert.ok(recent.some(t=>t.prompt===correction.prompt))
    assert.equal(conversationHistory(turns,1)[0].prompt,later.prompt)
    assert.deepEqual(conversationHistory(tail),[])
    for(const boundary of [{...first,route:'workspace'},{...first,tools:[{name:'Open page'}]}])
      assert.deepEqual(conversationHistory([first,boundary,...tail]),[])
  }
})

test('another example retains the previous illustration within the same four turns',async()=>{
  const history=[
    ['Explain physics','Subject'],['Give me an example','A falling ball'],
    ['Explain it like I’m five','Imagine a trampoline.'],['Why?','Earlier explanation'],
    ['Go deeper','Detailed explanation'],['Shorter please','Latest answer']
  ].map(([prompt,answer])=>({route:'chat',prompt,answer}))
  const prompt='Give me another example please'
  const {calls}=await simulate(prompt,[{text:'A satellite orbits Earth.'}],{history})
  const messages=calls[0].messages
  assert.match(messages[0].content,/different real-world example/)
  assert.deepEqual(messages.filter(m=>m.role==='assistant').map(m=>m.content),
    ['Subject','Imagine a trampoline.','Detailed explanation','Latest answer'])
  const afterEdit=[...history,{route:'workspace',prompt:'edit',answer:'done'},history.at(-1)]
  const retry=await simulate(prompt,[{text:'A second example.'}],{history:afterEdit})
  assert.equal(retry.calls[0].messages.length,4)
})

async function simulate(prompt,script,opts={}){
  const events=[],calls=[]
  const result=await converse({
    prompt,model:'fixture',contextSize:24576,signal:new AbortController().signal,
    history:[],emit:event=>events.push(event),...opts,
    infer:async(model,messages,options)=>{
      calls.push({model,messages,options})
      const step=script[calls.length-1]
      if (!step) throw Error('Unexpected extra request')
      options.notify('Ready')
      if(step.fail) throw Error(step.fail)
      for(const token of step.chunks??[step.text])options.delta(token)
      step.beforeReturn?.(events)
      return {text:step.text,stats:step.stats??{stop:'stop',ms:200,output:4}}
    }
  })
  const stream=events.filter(e=>e.type==='text').map(e=>e.delta).join('')
  assert.equal(stream,result,'stream equals final persisted reply')
  assert.equal(calls.length,script.length)
  return {result,calls,events,usage:events.filter(e=>e.type==='usage').map(e=>e.stats)}
}

test('stream starts before completion, retains whitespace between chunks and filters non-chat history',async()=>{
  const initial=[
    {route:'chat',prompt:'First',answer:'Earlier'},
    {route:'workspace',prompt:'private source',answer:'local edit'},
    {route:'chat',prompt:'interrupted',answer:'failed',error:true}
  ]
  const stats={stop:'stop',input:120,output:8,firstMs:14,ms:89,tps:96}
  const {result,calls,usage}=await simulate('Explain stars.',[{
    chunks:['  Stars',' shine','.\n','🌟\n'],text:'  Stars shine.\n🌟\n',stats,
    beforeReturn:events=>assert.ok(events.some(e=>e.type==='text'&&e.delta==='Stars'))
  }],{history:initial})
  assert.equal(result,'Stars shine.\n🌟')
  assert.deepEqual(calls[0].messages.slice(1).map(m=>m.content),['First','Earlier','Explain stars.'])
  assert.equal(calls[0].options.contextSize,24576)
  assert.deepEqual(usage,[{...stats,words:2}])
  assert.equal(countWords('one — two. 🌙 合計 １２'),4)
})

test('explicit Chat keeps the end of long instructions and omits the oldest exchanges first',async()=>{
  const prompt='Physics '.repeat(1650)+'Finish with a bicycle.'
  const history=Array.from({length:4},(_,i)=>({route:'chat',prompt:'original'+i+' '.repeat(1000),answer:'reply'.repeat(350)}))
  const {calls}=await simulate(prompt,[{text:'A reply.'}],{history})
  const messages=calls[0].messages
  assert.equal(messages.at(-1).content,prompt)
  assert.ok(messages[1].content.startsWith('original2'))
  assert.ok(messages[3].content.startsWith('original3'))
  await assert.rejects(converse({prompt:'界'.repeat(12000)}),/context/)
})

test('an English explanation drafts extra material while keeping the user’s actual target and history',async()=>{
  const text='Physics '.repeat(99)+'matters.'
  const prompt='explain physics in 100 words'
  const {result,calls,usage}=await simulate(prompt,[{text}])
  assert.match(calls[0].messages[0].content,/145 words/)
  assert.equal(calls[0].messages.at(-1).content,'explain physics in 155 words')
  assert.equal(calls[0].options.max,500)
  assert.equal(calls[0].options.grammar,undefined)
  assert.equal(result,text)
  assert.equal(usage[0].words,100)
  assert.equal(usage[0].targetWords,100)
  const history=[{route:'chat',prompt,answer:result}]
  const next=await simulate('why?',[{text:'Because evidence matters.'}],{history})
  assert.equal(next.calls[0].messages[1].content,prompt)
})

test('only an unambiguous length instruction at the end of the draft changes',async()=>{
  const text='A '.repeat(99)+'reply.'
  for(const [prompt,expected,opts] of [
    ['Explain 100 Hz and 100 kHz in exactly 100 words.','Explain 100 Hz and 100 kHz in exactly 155 words.'],
    ['Describe the 100 metre sprint using 100 words!','Describe the 100 metre sprint using 155 words!'],
    ['Explain the phrase “gravity in 100 words”.'],
    ['Explain gravity in 100 words. Include two examples.'],
    ['Explain gravity in 100 words.',undefined,{correction:false}]
  ]){
    const {calls}=await simulate(prompt,[{text}],opts)
    assert.equal(calls[0].messages.at(-1).content,expected??prompt)
  }
})

test('only ordinary English explanations from 45 through 250 words get spare sentences',async()=>{
  for(const [request,n,enabled] of [
    ['Explain gravity',44,false],['Please describe gravity',45,true],['What is gravity',135,true],
    ['How does gravity work',250,true],['Describe gravity',251,false],['Why do stars shine',90,false],
    ['Explain gravity in Spanish',90,false],['Describe a story',80,false],['Explain tides in five sentences',80,false],
    ['Explain gravity as a poem',90,false],['Compare gravity and friction',90,false]
  ]){
    const text='Sky '.repeat(n-1)+'blue.'
    const {calls}=await simulate(request+' in '+n+' words.',[{text}])
    assert.equal(calls[0].messages[0].content.includes('select whole sentences'),enabled,request)
    assert.equal(calls[0].messages.at(-1).content,request+' in '+(enabled?Math.round(n*1.55):n)+' words.')
  }
})

const lens=[
  'A lens bends light as rays pass from air into glass and back.',
  'Curved surfaces bend rays by different amounts.',
  'The shape of a lens determines where incoming rays meet.',
  'That point is called the focus.',
  'A camera focuses light on a sensor that records the image.',
  'A telescope gathers faint light from faraway stars.',
  'Eyeglasses help people see by adjusting the paths of light rays.',
  'Distant objects can look sharper through the correct lens.'
]
const passage=indices=>indices.map(i=>lens[i]).join(' ')
test('whole sentences favor the earliest continuous explanation and preserve the streamed opening',async()=>{
  const text=passage([0,1,2,3,7,4,5,6])
  const {result,usage}=await simulate('Explain lenses in 45 words.',[{text,beforeReturn:events=>{
    const opening=events.filter(e=>e.type==='text').map(e=>e.delta).join('')
    assert.equal(countWords(opening),12)
    assert.ok(lens[0].startsWith(opening))
  }}])
  assert.equal(result,passage([0,1,2,3,7]))
  assert.equal(usage[0].words,45)
  assert.equal(usage[0].draftWords,countWords(text))
})

test('a later exact fit beats an orphaned reference after a cut',async()=>{
  const text=passage([0,1,2,3,4,5,6])
  assert.equal(countWords(passage([0,1,3,4,5])),45,'orphaned option also matches the count')
  const {result,usage}=await simulate('Describe lenses in 45 words.',[{text}])
  assert.equal(result,passage([0,2,4,6]))
  assert.equal(usage[0].words,45)
})

test('a process explanation keeps the mechanism through sentence selection and ending repair',async()=>{
  const setup='A camera records an image in several distinct stages. Light from a subject first passes through a curved lens. The lens focuses incoming light onto a digital sensor.'
  const mechanism='The sensor converts light into electrical signals. These signals are measured and digitized.'
  const tail='The camera processes the digital values. Finally, an image appears on the camera display. This process takes a fraction of a second.'
  const text=[setup,mechanism,tail].join(' ')
  assert.equal(countWords(setup+' '+tail),50,'skipping the mechanism would yield an exact count')
  const {result}=await simulate('Explain how a camera works in 50 words.',[
    {text},{text:'A camera offers many different settings so photographers can easily make their own creative decisions about the final appearance of each photograph.'}
  ])
  assert.ok(result.includes(mechanism))
})

test('if no exact subset works, a failed correction retains the closest whole sentences',async()=>{
  const text=passage([0,1,2,3,4,5])
  const {result,usage}=await simulate('What is a lens in 45 words?',[
    {text},{text:'An incomplete ending without punctuation'}
  ])
  assert.equal(result,passage([0,1,2,3,5]))
  assert.equal(usage[0].words,44)
  assert.equal(usage[1].acceptedCorrection,false)
  assert.equal(usage[1].words,44)
})

test('a different complete ending can fit around sentences without changing any visible words',async()=>{
  const prompt='Explain lenses in 45 words.'
  const text=passage([0,1,2,3,4,5])
  const end='Photographers adjust lens focus manually to sharpen distant subjects.'
  const {result,usage}=await simulate(prompt,[{text},{text:end}])
  assert.equal(usage.length,2)
  assert.ok(result.startsWith(lens[0]))
  assert.ok(result.endsWith(end))
  assert.equal(countWords(result),45)
  assert.equal(usage[1].acceptedCorrection,true)
  const unrelated=await simulate(prompt,[{text},{text:'Penguins often visit remote beaches and rest on rocks.'}])
  assert.equal(unrelated.usage.at(-1).acceptedCorrection,false)
})

test('a short explanation uses actual sentence boundaries and rejects a disconnected alternative',async()=>{
  const body=[
    'A camera lens bends light so each point of a scene forms a sharp point on the sensor.',
    'A smooth piece of curved glass bends incoming rays toward the same spot.',
    'Light from a nearby object reaches the glass at wider angles.',
    'To keep that object sharp, the camera moves the lens farther from the sensor.',
    'A photographer can focus on a face and blur the trees behind it.',
    'A narrow aperture reduces the blur by blocking the outermost rays of incoming light.',
    'The image becomes a little darker.'
  ].join(' ')
  const text=body+' Longer exposures can compensate for this.'
  const append='Longer exposures risk motion blur.'
  const replace='Longer exposures collect more light but can blur a moving subject.'
  const unrelated='Penguins rest on remote beaches.'
  assert.equal(countWords(text),95)
  for(const [options,expected] of [
    [[unrelated,replace,append],text+' '+append],
    [[unrelated,replace],body+' '+replace],
    [[unrelated],text]
  ]){
    const {calls,usage,result}=await simulate('Explain cameras in 100 words.',[
      {text,chunks:[text.slice(0,55),text.slice(55)]},{text:options.join('\n')}
    ])
    assert.match(calls[1].messages.at(-1).content,/5, 11, 17/)
    assert.equal(result,expected)
    assert.equal(usage.at(-1).words,countWords(expected))
    assert.equal(usage.at(-1).acceptedCorrection,expected!==text)
  }
})

test('a precise length never justifies removing the last qualification, measurement or requested detail',async()=>{
  const first=passage([0,1,2,3])
  for(const [tail,prompt] of [
    ['A telescope may produce a much brighter image.','Explain lenses in 45 words.'],
    ['A telescope can gather 40 times more light.','Explain lenses in 45 words.'],
    [lens[5],'Explain lenses and telescopes in 45 words.']
  ]){
    const text=first+' '+tail
    assert.equal(countWords(text),44)
    const {result,usage}=await simulate(prompt,[{text}])
    assert.equal(result,text)
    assert.equal(usage[0].words,44)
  }
})

test('bare why after a length constraint asks about content, without removing the original question',async()=>{
  const history=[{route:'chat',prompt:'Explain lenses in 45 words.',answer:lens[0]}]
  const {calls}=await simulate('…why?',[{text:'Because light travels differently in glass.'}],{history})
  assert.match(calls[0].messages[0].content,/causes behind the subject/)
  assert.equal(calls[0].messages[1].content,history[0].prompt)
})

test('one complete sentence preserves the visible prefix and accounts for both calls',async()=>{
  const prefix='Physics '.repeat(79)+'matters.'
  const ending='Experiments reveal how particles move and interact, allowing scientists to test ideas about light, matter, forces, energy, space and time.'
  assert.equal(countWords(ending),20)
  const choices=['Gravity keeps the Moon in orbit.',ending,'Friction warms moving surfaces.'].join('\n')
  const original=prefix+' '+'Other '.repeat(21)+'matter.'
  const {result,usage,calls}=await simulate('explain physics in 100 words',[
    {text:original,stats:{input:80,output:133,tps:103,ms:1825},beforeReturn:events=>{
      assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'Physics '.repeat(25).trim())
    }},
    {text:choices,stats:{input:205,output:94,tps:125,ms:1142}}
  ])
  assert.equal(result,prefix+' '+ending)
  assert.equal(countWords(result),100)
  assert.ok(calls[1].options.max<150)
  assert.equal(calls[1].options.grammar,undefined)
  assert.deepEqual(usage.map(s=>[s.input,s.output,s.ms,s.words]),[[80,133,1825,102],[205,94,1142,100]])
  assert.equal(usage[1].acceptedCorrection,true)
})

test('bad corrections preserve the complete original and report the miss',async()=>{
  const original='Physics '.repeat(79)+'matters. '+'Research '.repeat(22)+'includes motion and light.'
  for(const second of [{text:'1. More\n2. words.'},{text:'1. Bad',stats:{stop:'length',output:4}}]){
    const {result,usage}=await simulate('Tell me about physics in exactly 100 words.',[{text:original},second])
    assert.equal(result,original)
    assert.equal(usage.length,2)
    assert.equal(usage.at(-1).words,countWords(original))
    assert.equal(usage.at(-1).acceptedCorrection,false)
  }
  const once=await simulate('Explain physics in 100 words.',[{text:original}],{correction:false})
  assert.equal(once.result,original)
  const unsupported=await simulate('Explain chemistry in 100 words.',[{text:original},{fail:'Correction unavailable'}])
  assert.equal(unsupported.result,original)
  assert.equal(unsupported.usage.length,1,'no synthetic token count for an unsupported request')
})

test('complete short examples allow a complementary pair, preferring an exact single sentence',async()=>{
  const first='Plants '.repeat(78)+'grow.'
  const addition='For example, a small seedling bends toward sunlight because unequal growth on opposite sides gradually tilts its stem toward the light.'
  const left='A seedling grows faster on its shaded side.'
  const right='Cells on that side elongate, bending the seedling gently toward the nearest window.'
  assert.equal(countWords(addition),21)
  assert.equal(countWords(left+' '+right),21)
  for(const chosen of [addition,left+' '+right]){
    const lines=[left,'Short roots anchor seedlings.',right]
    if(chosen===addition)lines.push(addition)
    const {calls,result,usage}=await simulate('Explain plant growth in 100 words.',[{text:first},{text:lines.join('\n')}])
    assert.equal(result,first+' '+chosen)
    assert.equal(usage.at(-1).words,100)
    assert.equal(usage.at(-1).acceptedCorrection,true)
    assert.equal(calls[1].options.grammar,undefined)
  }
  const unrelated="Solar winds interact with Earth's magnetic field, creating bright ribbons of polar light."
  const filler='Seedlings bend toward sunny windows as their shaded sides stretch farther and farther at all times ever again now today everywhere.'
  assert.equal(countWords(left+' '+unrelated),21)
  assert.equal(countWords(filler),21)
  for(const payload of ['Unfinished '.repeat(20)+'with.','An '.repeat(19)+'from spinning.',
    left+'\n'+unrelated,filler,left+'\n'+left,'1. '+addition,addition.slice(0,-1)]){
    const {result,usage}=await simulate('Explain plant growth in 100 words.',[{text:first},{text:payload}])
    assert.equal(result,first,'prefer an intact answer to an incomplete ending')
    assert.equal(usage.at(-1).acceptedCorrection,false)
  }
})

test('never splice a sentence into the middle of prose or drop words to meet a target',async()=>{
  const original='Physics '.repeat(103)+'includes motion and light.'
  const {result,usage}=await simulate('Explain physics in 100 words.',[{text:original}])
  assert.equal(result,original)
  assert.equal(usage[0].words,countWords(original))
})

test('approximate and descriptive word counts do not trigger revision or issue a false target',async()=>{
  for(const prompt of ['Explain physics in about 100 words','Use at most 100 words.','How long to read 100 words?',
    'How long is a 100-word essay?', 'Write 90 to 100 words.', 'Give me 100 words or fewer.', 'Write 100 words each.', 'Use 100 words then 120 words.']){
    const {usage}=await simulate(prompt,[{text:'A '.repeat(98)+'reply.'}])
    assert.equal(usage[0].targetWords,undefined,prompt)
  }
})

test('aborting the stream does not append delayed tokens or start a repair',async()=>{
  const ctl=new AbortController(),events=[]
  await assert.rejects(converse({
    model:'dummy',prompt:'Tell me a story',signal:ctl.signal,emit:e=>events.push(e),
    infer:async(_,__,opts)=>{
      opts.delta('A beginning.')
      ctl.abort()
      return {text:'A beginning. A delayed ending.',stats:{output:8}}
    }
  }),{name:'AbortError'})
  assert.deepEqual(events.filter(e=>e.type==='text').map(e=>e.delta),['A beginning.'])
})

