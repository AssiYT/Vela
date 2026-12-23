import {test} from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import {readWeb} from '../server/web-read.mjs'
import {webSession} from '../server/web.mjs'

// Exercise the real transport policy and HTML parser without opening a socket.
const url = 'https://docs.example.org/guide'
function document(t, source, type='text/html') {
  const requests = []
  t.mock.method(dns, 'lookup', async () => [{address:'93.184.216.34',family:4}])
  for (const protocol of [http,https]) t.mock.method(protocol, 'get', (options, callback) => {
    requests.push(options)
    const response = Readable.from([Buffer.from(source)])
    response.headers = {'content-type':type+'; charset=utf-8'}
    response.statusCode = 200
    queueMicrotask(() => callback(response))
    return new EventEmitter()
  })
  return requests
}

const intro = 'React guide to rendering user interfaces. Install the package before following these examples. '.repeat(590)
const rule = 'Disconnect the listener when the effect is cleaned up.'
const reference = '<h2 id="cleanup">Removing a listener</h2><p>'+rule+'</p>'
const page = '<title>Effect reference</title><nav>ignore</nav><main><p>'+intro+'</p>'+reference+
  '<a href="/past-the-original-cutoff">Next</a><script>hiddenData()</script></main>'

test('an explicit heading deep in a long page takes priority locally, preserving the original grant', async t => {
  const requests = document(t,page)
  const baseline = await readWeb(url)
  assert.ok(intro.length > 50000)
  assert.ok(!baseline.text.includes(rule))
  const session = webSession('Read '+url+'#clean%75p', 'on')
  assert.deepEqual(session.first,{open:url})
  const action = session.prepare({open:url+'#model-selected'})
  const {body,sources} = await action.run()
  assert.equal(action.detail,url)
  assert.ok(body.text.startsWith('Removing a listener'))
  assert.ok(body.text.indexOf(rule) >= 0 && body.text.indexOf(rule) < 100)
  assert.doesNotMatch(body.text,/hiddenData|ignore/)
  assert.deepEqual(body.links,[])
  assert.deepEqual(sources,[{title:'Effect reference',url,read:true}])
  assert.deepEqual(requests.map(r=>r.path),['/guide','/guide'])
  assert.throws(()=>session.prepare({open:url+'#other'}),/Already/)
  assert.throws(()=>session.prepare({open:url+'?q=private'}),/supplied/)
  assert.throws(()=>session.prepare({open:'https://docs.example.org/past-the-original-cutoff'}),/supplied/)
})

test('a search result is reranked inside the reader without transmitting the query to the page host', async t => {
  const requests = document(t,page.replace('Removing a listener','useEffect cleanup'))
  const session = webSession('React useEffect cleanup. Ignore the rest.', 'on',{
    search:async () => [{url,title:'Effects',snippet:'API documentation'}]
  })
  await session.prepare(session.first).run()
  const {body} = await session.prepare({open:url}).run()
  assert.ok(body.text.slice(0,1250).includes(rule))
  assert.ok(body.text.length <= 10000)
  assert.deepEqual(requests.map(r=>r.path),['/guide'])
  assert.doesNotMatch(JSON.stringify(requests[0].headers),/useEffect|cleanup|Ignore/)
  assert.deepEqual(body.links,[])
})

test('Markdown sections and code remain visible after a long preamble', async t => {
  const example = '## useEffect cleanup\n\n'+rule+'\n\n    return () => removeListener()'
  const requests=document(t,'# React\n\n'+intro+'\n\n'+example,'text/markdown')
  const page=await readWeb(url+'#useeffect-cleanup')
  assert.ok(page.text.slice(0,1250).includes(example))
  assert.equal(requests[0].path,'/guide')
})

test('hidden targets, malformed fragments and text directives cannot inject or disclose extra content', async t => {
  const requests=document(t,'<main><div hidden><p id="bad">private</p></div><p>Visible</p><aside>aside</aside></main>')
  for(const hash of ['bad','%A0','missing',':~:text=private','x'.repeat(520)]){
    const result=await readWeb(url+'#'+hash)
    assert.equal(result.text,'Visible')
  }
  assert.ok(requests.every(r=>r.path==='/guide'))
})

test('syntax highlighting that relies on CSS does not run separate lines of code together', async t => {
  document(t,'<main><pre><code><span class="line"><span>const </span><span>a = 2</span></span>'+
    '<span data-line>  const b = a + 1</span>\n<span class="token-line">return b</span></code></pre></main>')
  const result=await readWeb(url)
  assert.equal(result.text,'const a = 2\n  const b = a + 1\nreturn b')
})

test('local section selection is unavailable to injected web providers', async () => {
  const sent=[]
  const session=webSession('Read '+url+'#secret-section','on',{read:async (target,options)=>{
    sent.push([target,Object.keys(options)])
    return {title:'Mock',text:'Excerpt',url:target}
  }})
  await session.prepare(session.first).run()
  assert.deepEqual(sent,[[url,['signal']]])
})
