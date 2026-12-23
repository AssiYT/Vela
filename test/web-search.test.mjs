import test from 'node:test'
import assert from 'node:assert/strict'
import { searchWeb } from '../server/web-search.mjs'

// No request in this suite leaves the process. Live smoke checks run separately.
const reply = data => ({ text:JSON.stringify(data), type:'application/json' })
const result = (url, title='Streams', content='Streams transport data.') => ({url,title,content})

test('public search sends one encoded query, strips markup and returns unique, usable public URLs', async () => {
  const query = 'Streams & networking'
  let requests = 0
  const hits = await searchWeb(query, {get: async (url, options) => {
    requests++
    assert.equal(new URL(url).hostname, 'api.mwmbl.org')
    assert.deepEqual([...new URL(url).searchParams], [['q',query]])
    assert.equal(options.headers, undefined)
    assert.ok(options.signal instanceof AbortSignal)
    assert.ok(options.maxBytes <= 524288)
    return reply({results:[
      result('https://docs.example.org/a?utm_source=ads#section','Streams &amp; networking','<mark>Streams</mark> <script>bad()</script> transport data.'),
      result('https://docs.example.org/a'), result('https://docs.example.org/missing','Page not found'),
      result('https://docs.example.org/empty','Streams','   '), result('https://docs.example.org/no-title',''),
      result('file:///etc/hosts'), result('https://localhost/a'), result('https://127.0.0.1/a'),
      result('https://username:secret@docs.example.org/'), result('javascript:alert(0)'),
      result('https://docs.example.org/b','Other topic','Irrelevant result'), null
    ]})
  }})
  assert.equal(requests,1)
  assert.deepEqual(hits,[{url:'https://docs.example.org/a',title:'Streams & networking',snippet:'Streams transport data.'}])
})

test('MDN documentation remains available if web search is blocked', async () => {
  const hits = await searchWeb('CSS grid',{get:async url => {
    if (url.startsWith('https://developer.mozilla.org/')) return reply({documents:[
      {mdn_url:'/en-US/docs/Web/CSS/grid',title:'CSS grid',summary:'A grid layout.'},
      {mdn_url:'//other.example.org/path',title:'CSS grid',summary:'Do not follow.'}
    ]})
    return {text:'<html>Captcha required</html>'}
  }})
  assert.deepEqual(hits,[{url:'https://developer.mozilla.org/en-US/docs/Web/CSS/grid',title:'CSS grid',snippet:'A grid layout.'}])
})

test('matches official React index locally without following off-site links or sending query to react.dev', async () => {
  const calls = []
  const hits = await searchWeb('React useEffect cleanup',{get:async url => {
    calls.push(url)
    if (url === 'https://react.dev/llms.txt') return { text:[
      '## Hooks','- [useEffect](https://react.dev/reference/react/useEffect.md)',
      '- [useEffect](https://other.example.org/unrelated)','- [useRef](/reference/react/useRef.md)'
    ].join('\n') }
    return reply({results:[]})
  }})
  assert.equal(calls.length,2)
  assert.deepEqual(hits,[{url:'https://react.dev/reference/react/useEffect.md',title:'useEffect',snippet:'React documentation · Hooks · useEffect'}])
})

test('empty web results use encyclopedia excerpts, never fabricated summaries', async () => {
  const hits = await searchWeb('Neptune',{get:async url => {
    if (url.startsWith('https://api.mwmbl.org/')) return reply({results:[]})
    return reply({pages:[{key:'Neptune', title:'Neptune',excerpt:'<span class="searchmatch">Neptune</span> is a planet.'}]})
  }})
  assert.deepEqual(hits,[{url:'https://en.wikipedia.org/wiki/Neptune',title:'Neptune',snippet:'Neptune is a planet.'}])
})

test('distinguishes no matches from a provider outage and propagates cancellation', async () => {
  const empty = async () => reply({results:[],pages:[]})
  assert.deepEqual(await searchWeb('nonesuch',{get:empty}),[])
  await assert.rejects(searchWeb('nonesuch',{get:async()=>{throw Error('offline')}}),/unavailable/)
  const control = new AbortController()
  await assert.rejects(searchWeb('nonesuch',{signal:control.signal,get:async()=>{
    control.abort(Error('stopped by user'))
    return reply({results:[]})
  }}),/stopped by user/)
  await assert.rejects(searchWeb(' ',{get:empty}),/search characters/)
})
