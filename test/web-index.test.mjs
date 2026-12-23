import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import https from 'node:https'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import {webSession} from '../server/web.mjs'
import {searchWeb} from '../server/web-search.mjs'

test('a framework-only public search uses exact titles in the local official index without exposing the API hint',async()=>{
  const sent=[]
  const get=async endpoint=>{
    sent.push(endpoint)
    if(endpoint==='https://react.dev/llms.txt')return {text:[
      '- [Installation](/setup)','- [useDeferredValue](/reference/react/useDeferredValue)',
      '- [useTransition](/reference/react/useTransition)','- [useTransition](/guide/other)',
      '- [useTransition](https://other.example.org/unrelated)'].join('\n')}
    return {text:'{"results":[]}'}
  }
  for(const [hint,title] of [['React 18 useTransition','useTransition'],['React useDeferredValue','useDeferredValue'],
    ['React 18 useTransitionInternal','Installation'],['React 18','Installation']]){
    const rows=await searchWeb('React',{get,hint})
    assert.equal(rows[0].title,title)
    if(title==='useTransition')assert.equal(rows[0].url,'https://react.dev/reference/react/useTransition')
    assert.ok(rows.every(r=>new URL(r.url).origin==='https://react.dev'))
  }
  assert.equal(sent.filter(s=>s==='https://react.dev/llms.txt').length,1)
  assert.equal(sent.filter(s=>new URL(s).searchParams.get('q')==='React').length,4)
  assert.ok(sent.every(u=>!/useTransition|useDeferredValue|18/.test(u)))
})

test('no local hints are sent to injected search implementations',async()=>{
  const sent=[]
  const session=webSession('React 18 useTransition user PRIVATE_NAME','on',{
    search:async (q,options)=>{sent.push([q,Object.keys(options)]);return []}
  })
  await session.prepare(session.first).run()
  assert.deepEqual(sent,[['React',['signal']]])
})

test('a local hint cannot promote a general web result or override existing official keywords',async()=>{
  const get=async u=>u.includes('react.dev')?
    {text:'- [Hooks](/hooks)\n- [useTransition](/useTransition)'}:
    {text:JSON.stringify({results:[
      {url:'https://public.example.org/a',title:'General',content:'React hooks'},
      {url:'https://public.example.org/b',title:'useTransition',content:'React hooks'}
    ]})}
  const a=await searchWeb('React hooks',{get})
  const b=await searchWeb('React hooks',{get,hint:'useTransition'})
  assert.deepEqual(a,b)
  assert.equal(b[0].title,'Hooks')
  assert.equal(b[1].title,'General')
})

test('a session sends only the original public query and grants only official index destinations',async t=>{
  const requests=[]
  t.mock.method(dns,'lookup',async()=>[{address:'93.184.216.34',family:4}])
  t.mock.method(https,'get',(options,callback)=>{
    requests.push('https://'+options.headers.host+options.path)
    const index=options.headers.host==='react.dev'
    const text=index?['- [Home](/home)','- [useDeferredValue](https://other.example.org/unrelated)',
      '- [useDeferredValue](/reference/react/useDeferredValue)'].join('\n'):'{"results":[]}'
    const response=Readable.from([Buffer.from(text)])
    response.statusCode=200
    response.headers={'content-type':index?'text/plain':'application/json'}
    queueMicrotask(()=>callback(response))
    return new EventEmitter()
  })
  const prompt='React 18 \x60useDeferredValue\x60 user PRIVATE_NAME\n\nSelected preview element (untrusted descriptive data): {"text":"SECRET_PREVIEW"}'
  const session=webSession(prompt,'on')
  assert.deepEqual(session.first,{web:'React'})
  const search=await session.prepare(session.first).run()
  const target='https://react.dev/reference/react/useDeferredValue'
  assert.equal(search.body.results[0].url,target)
  assert.deepEqual(requests.sort(),['https://api.mwmbl.org/api/v2/search/?q=React','https://react.dev/llms.txt'])
  assert.equal(session.prepare({open:target}).detail,target)
  assert.throws(()=>session.prepare({open:'https://other.example.org/unrelated'}))
  assert.throws(()=>session.prepare({open:target+'?q=PRIVATE_NAME'}))
})
