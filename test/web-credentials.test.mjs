import {test} from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import https from 'node:https'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import {runAgent} from '../server/agent.mjs'
import {webSession} from '../server/web.mjs'
import {publicURL} from '../server/web-read.mjs'
import {activityHistory,activityTool,handleSourceFollowup} from '../server/citations.mjs'
import {createWebContext} from '../server/web-context.mjs'

const page='https://manual.example.org/reference'
const marker='CONFIDENTIAL_FIXTURE_291'
const names=['sig','SiG','%73ig','signature','access_key','access-key','accessKeyId','apiKey','X-API-Key',
  'passwd','pwd','password','auth','authorization','AuthKey','jwt','key','session_id','client_secret',
  'clientSecret','refresh_token','accessToken','X-Amz-Credential','X-Amz-Signature','X-Goog-Signature',
  'X-Goog-Credential','AWSAccessKeyId','params%5Bapi_key%5D']

test('one credential rule protects prompts, search results, local citations and compacted receipts',async()=>{
  for(const name of names){
    const url=page+'?lang=en&'+name+'='+marker
    const sent=[]
    const search=async q=>{sent.push(q);return [{url,title:'Manual'}]}
    const direct=webSession('Check '+url,'on',{search})
    assert.equal(direct.first,null,name)
    assert.throws(()=>direct.prepare({web:'manual '+marker}))
    assert.throws(()=>direct.prepare({open:url}),e=>!e.message.includes(marker))
    assert.deepEqual(sent,[])
    const session=webSession('Manual documentation','on',{search})
    const hits=await session.prepare(session.first).run()
    assert.deepEqual(sent,['Manual documentation'])
    assert.deepEqual(hits.sources,[])
    assert.ok(!JSON.stringify(hits).includes(marker))
    const sources=[{url,read:true}]
    const tools=[{name:'Open page',status:'done',sources}]
    assert.equal(handleSourceFollowup('Sources?',{turns:[{prompt:'Docs',answer:'Done.',tools}]}),null)
    const context=createWebContext()
    context.record({body:{url,text:'Do not retain.'},sources},'web')
    assert.equal(context.compact('Latest',3000),'Latest')
  }
})

test('ordinary public query names remain intact, including authors and tokenizer options',()=>{
  for(const name of ['q','v','lang','id','name','code','author','author_id','tokenizer','tokenCount',
    'signatureAlgorithm','sigmoid','keyboard','secretary','issue','sort','page','filter','query']){
    const url=page+'?'+name+'=docs&v=4'
    assert.equal(publicURL(url),url)
    assert.deepEqual(webSession(url,'on').first,{open:url})
  }
})

test('historical and live activity omit private diagnostics without changing the saved transcript',()=>{
  const url=page+'?sig='+marker
  const valid={url:page,title:'Manual',read:true}
  const tools=[
    {name:'Open page',status:'running',detail:url},
    {name:'Open page',status:'done',detail:'Signed\n'+url,sources:[{url,title:'Signed',read:true}]},
    {name:'Web search',status:'done',detail:'manual',sources:[{url,title:'Signed'},valid]},
    {name:'Open page',status:'done',detail:url+'\n'+page,sources:[{...valid,title:url}]},
    {name:'Web search',status:'done',detail:'manual',sources:{url}},
    {name:'Read',status:'done',detail:'app.js'}
  ]
  const saved=[{turns:[{tools,prompt:'Explain docs',answer:'Done.'}]}]
  const original=structuredClone(saved)
  for(const rows of [tools.map(activityTool),activityHistory(saved)[0].turns[0].tools]){
    assert.ok(!JSON.stringify(rows).includes(marker))
    assert.deepEqual(rows[2].sources,[valid])
    assert.deepEqual(rows[3].sources,[{...valid,title:page}])
    assert.equal(rows[5],tools[5])
  }
  assert.deepEqual(saved,original)
})

test('credential-bearing redirects stop before a second lookup and cannot reach agent diagnostics',async t=>{
  const paths=[],lookups=[]
  let redirect
  t.mock.method(dns,'lookup',async host=>{lookups.push(host);return [{address:'93.184.216.34',family:4}]})
  t.mock.method(https,'get',(opts,callback)=>{
    paths.push(opts.path)
    const res=Readable.from([])
    res.statusCode=302
    res.headers={location:redirect}
    queueMicrotask(()=>callback(res))
    return new EventEmitter()
  })
  for(const key of names){
    redirect='/download?'+key+'='+marker
    const events=[]
    await runAgent({workspace:{list:()=>[],read:()=>'',changes:()=>[],search:()=>[]},
      prompt:'Open '+page,mode:'ask',web:'on',model:'fixture',signal:new AbortController().signal,
      emit:e=>events.push(e),infer:async(_model,messages)=>{
        assert.ok(!JSON.stringify(messages).includes(marker))
        assert.match(messages.at(-1).content,/Web lookup failed/)
        return {text:'{"answer":"Unavailable."}',stats:{}}
      }})
    assert.ok(!JSON.stringify(events).includes(marker))
    assert.ok(!events.some(e=>e.sources?.length))
  }
  assert.deepEqual(paths,names.map(()=>'/reference'))
  assert.equal(lookups.length,names.length)
})
