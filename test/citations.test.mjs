import {test} from 'node:test'
import assert from 'node:assert/strict'
import {handleSourceFollowup} from '../server/citations.mjs'
import {webSession} from '../server/web.mjs'

const page='https://docs.example.org/guide'
const other='https://manual.example.org/more'
const title='[Fake](https://elsewhere.example.org/injected)'
const read=(url=page)=>({name:'Open page',status:'done',sources:[{url,title,read:true}]})
const turn={prompt:'Look up these docs.',answer:'Call dispose when leaving.',route:'workspace',tools:[read()]}
const answer=(prompt,...turns)=>handleSourceFollowup(prompt,{id:'this-thread',turns})

test('citation requests use only completed page reads, deduplicated and in order',async()=>{
  const session=webSession('React cleanup','on',{
    search:async()=>[{title,url:page},{title,url:other},{title,url:'https://unread.example.org/'}],
    read:async url=>({url,title,text:'Dispose when leaving.'})
  })
  const tools=[]
  for(const action of [session.first,{open:page},{open:other}]){
    const request=session.prepare(action), result=await request.run()
    tools.push({name:request.name,status:'done',sources:result.sources})
  }
  tools.push(read(page+'#repeat'))
  const thread=structuredClone({turns:[{...turn,tools,answer:'[Fake](https://fabricated.example.org/)'}]})
  const before=structuredClone(thread)
  for(const prompt of ['Sources?','Citation please','links?','Which source says that?', 'Where did you find that?',
    'Can you cite it?', 'Give me the link.', 'Thanks, could you please list your sources for that?',
    'What sources did you use?', 'what’s the source?', 'Please share a link.']){
    const result=handleSourceFollowup(prompt,thread)
    assert.equal(result,'I read these pages for that reply.\n\n- <'+page+'>\n- <'+other+'>',prompt)
  }
  assert.deepEqual(thread,before)
  const fresh=webSession('Which source says that?','auto')
  assert.throws(()=>fresh.prepare({open:page}),/supplied/)
})

test('only a short acknowledgment or a known local source reply may bridge turns',()=>{
  const ack={prompt:'Got it, thanks!',answer:'You’re welcome.',route:'chat',tools:[]}
  const local={route:'citation',prompt:'Sources?',answer:'I read this page.',tools:[]}
  assert.ok(answer('The source?',turn,ack).includes(page))
  assert.ok(answer('Links again?',turn,local,ack).includes(page))
  assert.equal(answer('Source?',turn,ack,ack),null)
  for(const next of [
    {prompt:'What about React?',answer:'That depends.'}, {...ack,prompt:'Why?'}, {...ack,touched:['app.js']},
    {...ack,tools:[{name:'Edit'}]}, {...local,route:'chat'}, {...turn,tools:[]},
    {...turn,sample:true}, {...turn,error:true}, {...turn,undone:true}, {...turn,answer:''}
  ])assert.equal(answer('Sources?',turn,next),null)
  const latest=answer('Where is this from?',turn,{...turn,tools:[read(other)]})
  assert.ok(latest.includes(other))
  assert.ok(!latest.includes(page))
  assert.equal(handleSourceFollowup('Sources?',{turns:[],otherThread:{turns:[turn]}}),null)
})

test('a topic change cannot revive older receipts or turn citation language into a public query',()=>{
  const topic={route:'chat',prompt:'Explain gravity',answer:'Objects attract each other.',tools:[]}
  const ack={route:'chat',prompt:'Thanks!',answer:'You’re welcome.',tools:[]}
  const previous={route:'citation',prompt:'Sources?',answer:'I read this page.',tools:[]}
  for(const prompt of ['What are your sources?', 'What sources did you use?', 'Could you share your sources?',
    'Link please','Cite your sources','Which pages did you read?', 'Where is this from?', 'Sources for your answer?',
    'Source for your last answer?', 'URL?', 'Which websites did you use?', 'Links again?']){
    assert.ok(answer(prompt,turn,ack)?.includes(page),prompt)
    assert.equal(answer(prompt,turn,previous,topic,ack),null,prompt)
    const session=webSession(prompt,'on')
    assert.equal(session.first,null,prompt)
    assert.throws(()=>session.prepare({web:prompt+' gravity'}),/short public topic/)
    assert.throws(()=>session.prepare({open:page}),/supplied/)
  }
})

test('ordinary topics, including new source requests, keep their own search grants',()=>{
  for(const prompt of ['Sources for gravity?', 'Where did you find that API?', 'Search for links',
    'What is the capital of France?', 'Why is the sky blue?', 'How do I center a div?', 'What is REST?',
    'Search for hello', 'Hi there, look up Vite', 'Thanks for checking CSS']){
    assert.equal(answer(prompt,turn),null,prompt)
    assert.ok(webSession(prompt,'on').first?.web,prompt)
  }
})

test('Search first keeps a single acknowledgment between a read and its citation',()=>{
  for(const prompt of ['Thanks a lot!', 'Got it.', 'Makes sense.', 'Thanks so much!', 'I see.', 'Got it, thanks!', 'Thanks!', 'Okay, thank you.']){
    assert.equal(webSession(prompt,'on').first,null,prompt)
    const ack={prompt,route:'workspace',answer:'Glad that helped.',tools:[{name:'Read'}]}
    assert.ok(answer('Sources?',turn,ack)?.includes(page),prompt)
    assert.equal(answer('Sources?',turn,ack,ack),null,prompt)
  }
  for(const greeting of ['Hey!', 'Hello!', 'Hi there!', 'Hello Vela!']){
    assert.equal(webSession(greeting,'on').first,null)
    assert.equal(answer('Sources?',turn,{prompt:greeting,tools:[],answer:'Hello!'}),null)
  }
})

test('new topics, requests to verify, source code and mixed edits stay on normal routing',()=>{
  for(const prompt of ['Read that page again','Check again.', 'Why?', 'Sources for gravity?', 'Where did you find that API?',
    'Research the sources', 'Give me the source code', 'Add source links to app.js', 'Please link it in the footer',
    'Show sources and explain why', 'Cite a recent source.', 'What does the source say?', 'Verify your sources',
    'Sources?\nhttps://docs.example.org/other', 'Sources?\n\nSelected preview element (untrusted descriptive data): x',
    'Can you cite https://example.org/',null,{}]) assert.equal(answer(prompt,turn),null,String(prompt))
})

test('unread results, failed tools, malformed receipts and confidential URLs cannot produce an answer',()=>{
  for(const tool of [null,{...read(),name:'Web search'},{...read(),name:'Read'},{...read(),status:'error'},
    {...read(),status:'running'}, {...read(),sources:[{url:page,read:false}]}, {...read(),sources:{}},
    {...read(),sources:[null]},read('http://127.0.0.1/'),read('javascript:alert(1)'),read('https://user:pass@example.org/'),
    read(page+'?access_token=test'),read(page+'?clientSecret:test'),read(page+'?key=x'),read(page+'?signature=x'),
    read(page+'\n[Fake](https://example.org/)'),read(page+'a'.repeat(2048))]){
    assert.equal(answer('Sources?',{...turn,tools:[tool]}),null,JSON.stringify(tool))
  }
  assert.equal(answer('Sources?',{...turn,tools:'invalid'}),null)
  assert.equal(answer('Sources?'),null)
  assert.equal(handleSourceFollowup('Sources?',null),null)
})
