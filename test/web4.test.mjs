import test from 'node:test'
import assert from 'node:assert/strict'
import {searchWeb} from '../server/web-search.mjs'
import {webSession} from '../server/web.mjs'

// Inject every transport. No request in this suite leaves the process.
const react = 'https://react.dev/llms.txt'
const hooks = {url:react,text:'## Hooks\n- [useEffect](/reference/react/useEffect)\n- [useMemo](/reference/react/useMemo)'}
const none = {text:'{"results":[],"pages":[]}'}
const result = {text:JSON.stringify({results:[
  {url:'https://public.example.org/guide',title:'useEffect cleanup',content:'useEffect tutorial'}
]})}

test('only fixed public indexes are reused, with new ranking, isolated grants and a deadline', async t => {
  let now = 15
  t.mock.method(performance,'now',() => now)
  let fetches = 0
  const searches = []
  async function get(url) {
    if(url===react){fetches++;return hooks}
    searches.push(new URL(url).searchParams.get('q'))
    return none
  }
  const search = (query,{signal}) => searchWeb(query,{get,signal})
  const a=webSession('React useEffect','on',{search})
  const first=(await a.prepare(a.first).run()).body.results[0]
  assert.equal(first.title,'useEffect')
  const b=webSession('React useMemo','on',{search})
  const second=(await b.prepare(b.first).run()).body.results[0]
  assert.equal(second.title,'useMemo')
  assert.throws(()=>b.prepare({open:first.url}),/Open a URL/)
  assert.throws(()=>a.prepare({open:second.url}),/Open a URL/)
  assert.equal(fetches,1)
  const direct = (await searchWeb('React useMemo',{get}))[0]
  direct.title='Mutated by consumer'
  assert.equal((await searchWeb('React useMemo',{get}))[0].title,'useMemo')
  assert.deepEqual(searches,['React useEffect','React useMemo','React useMemo','React useMemo'])
  assert.equal(fetches,1)
  now += 600001
  await searchWeb('React useEffect',{get})
  assert.equal(fetches,2)
})

test('malformed, offline and cross-origin index responses never become reusable evidence', async () => {
  let fetches = 0
  async function get(url) {
    if(url!==react)return none
    switch(++fetches){
      case 1:return {text:'no index'}
      case 2:throw Error('offline')
      case 3:return {...hooks,url:'https://elsewhere.example.org/'}
      default:return hooks
    }
  }
  for(let i=0;i<3;i++)assert.deepEqual(await searchWeb('React useEffect',{get}),[])
  assert.equal((await searchWeb('React useEffect',{get}))[0].title,'useEffect')
  assert.equal(fetches,4)
})

test('a strong official result cuts short a stalled provider without cancelling the request', {timeout:3000}, async () => {
  const caller = new AbortController()
  let general
  const rows=await searchWeb('React useEffect cleanup',{signal:caller.signal,get:async (url,{signal})=>{
    if(url===react)return hooks
    general=signal
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  }})
  assert.equal(general.aborted,true)
  assert.equal(caller.signal.aborted,false)
  assert.deepEqual(rows.map(x=>x.title),['useEffect'])
})

test('an incidental keyword match keeps the independent general result', async () => {
  const rows=await searchWeb('React useEffect cleanup',{get:async (url,{signal})=>{
    if(url===react)return {text:'- [Hooks overview](/guide): Includes useEffect and more'}
    await new Promise(resolve=>setTimeout(resolve,650))
    signal.throwIfAborted()
    return result
  }})
  assert.deepEqual(rows.map(x=>x.title),['Hooks overview','useEffect cleanup'])
})

test('user stop cancels a warm documentation search even with a usable hit', async () => {
  const control = new AbortController()
  let fetches=0, stop=false
  async function get(url) {
    if(url===react){fetches++;return hooks}
    if(stop)control.abort(Error('Stopped by user'))
    return result
  }
  const hits=await searchWeb('React useEffect',{get})
  assert.deepEqual(hits.map(x=>x.title),['useEffect','useEffect cleanup'])
  stop=true
  await assert.rejects(searchWeb('React useEffect',{get,signal:control.signal}),/Stopped by user/)
  assert.equal(fetches,1)
})
