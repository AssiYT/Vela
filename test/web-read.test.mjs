import { test } from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { gzipSync, brotliCompressSync } from 'node:zlib'
import { publicURL, publicGet, readWeb } from '../server/web-read.mjs'

// Fixture transports never open sockets. Verify the destination handed to the native client.
function fixtures(t, pages, resolve = () => [{address:'93.184.216.34',family:4}]) {
  const requests = [], names = []
  t.mock.method(dns, 'lookup', async (host, opts) => {
    names.push(host)
    assert.equal(opts.all,true)
    return resolve(host)
  })
  for (const protocol of [http, https]) t.mock.method(protocol, 'get', (options, callback) => {
    requests.push(options)
    const entry = pages.shift()
    if (!entry) throw Error('Unexpected request')
    const {statusCode=200,headers={},data='ok'} = entry
    const res = Readable.from([Buffer.from(data)])
    res.headers = {'content-type':'text/html; charset=utf-8',...headers}
    res.statusCode = statusCode
    queueMicrotask(() => callback(res))
    return new EventEmitter()
  })
  return {requests,names}
}

test('only accepts public destinations and canonical HTTP(S) ports', () => {
  for (const raw of [
    'file:///C:/abc','javascript:alert(1)','data:text/plain,x','ftp://files.example.org',
    'https://user:pass@docs.example.org','http://docs.example.org:8080','https://docs.example.org:80',
    'http://localhost.','http://my.local','http://nas','http://dev.home.arpa','http://site.internal',
    'http://0','http://127.1','http://2130706433','http://0x7f000001','http://0177.0.0.1',
    'http://%31%32%37.0.0.1','http://127.0.0.1.','http://10.1.2.3','http://100.64.0.1',
    'http://169.254.169.254','http://168.63.129.16','http://192.168.10.1','http://172.31.0.1',
    'http://198.18.1.2','http://224.0.0.1','http://255.255.255.255','http://192.0.2.8',
    'http://[::]','http://[::1]','http://[::ffff:127.0.0.1]','http://[::ffff:8.8.8.8]',
    'http://[fc00::1]','http://[fe80::1]','http://[ff02::1]','http://[64:ff9b::a00:1]',
    'http://[2001:db8::1]','http://[2002:7f00:1::1]','http://[3fff::1]',
    'https://docs.example.org/?access_token=secret'
  ]) assert.throws(() => publicURL(raw),/Only public/,raw)
  assert.equal(publicURL('https://docs.example.org:443/page#part'),'https://docs.example.org/page')
  assert.equal(publicURL('http://8.8.8.8:80/'),'http://8.8.8.8/')
  assert.equal(publicURL('https://[2606:4700:4700::1111]/'),'https://[2606:4700:4700::1111]/')
})

test('checks every DNS answer and rejects mixed private/public addresses before any request', async t => {
  const {requests} = fixtures(t, [], () => [{address:'8.8.8.8'}, {address:'::ffff:192.168.1.1'}])
  await assert.rejects(publicGet('https://docs.example.org'),/Only public/)
  assert.equal(requests.length,0)
})

test('rejects a public address assigned to this computer, both directly and by DNS', async t => {
  t.mock.method(os, 'networkInterfaces', () => ({ethernet:[{address:'93.184.216.34'}]}))
  const {requests} = fixtures(t, [])
  await assert.rejects(publicGet('https://93.184.216.34/'),/Only public/)
  await assert.rejects(publicGet('https://docs.example.org/'),/Only public/)
  assert.equal(requests.length,0)
})

test('pins approved IP, retains TLS name and rechecks DNS across redirects without cookies', async t => {
  const {requests,names} = fixtures(t, [
    {statusCode:302, headers:{location:'/next?q=1', 'set-cookie':'sid=test'}},
    {headers:{'content-type':'application/rss+xml; charset=utf-8'},data:'<rss/>'}
  ])
  const result = await publicGet('https://docs.example.org/start',{headers:{Accept:'application/rss+xml'}})
  assert.deepEqual(result,{url:'https://docs.example.org/next?q=1', type:'application/rss+xml', text:'<rss/>'})
  assert.deepEqual(names,['docs.example.org.','docs.example.org.'])
  assert.equal(requests[1].path,'/next?q=1')
  for (const r of requests) {
    assert.equal(r.method,'GET')
    assert.equal(r.hostname,'93.184.216.34')
    assert.equal(r.headers.host,'docs.example.org')
    assert.equal(r.headers.accept,'application/rss+xml')
    assert.equal(r.headers.cookie,undefined)
    assert.equal(r.servername,'docs.example.org')
    assert.equal(r.rejectUnauthorized,true)
    assert.equal(r.agent,false)
  }
})

test('blocks local redirect targets and changed DNS answers on the same host', async t => {
  let count = 0
  const {requests} = fixtures(t,[
    {statusCode:301,headers:{location:'//127.0.0.1/'}},
    {statusCode:307,headers:{location:'/again'}}
  ],() => [{address: ++count === 3 ? '10.0.0.1':'8.8.8.8'}])
  await assert.rejects(publicGet('https://docs.example.org'),/Only public/)
  await assert.rejects(publicGet('https://docs.example.org'),/Only public/)
  assert.equal(requests.length,2)
})

test('does not forward credentials or arbitrary headers, and respects cancellation', async t => {
  const {requests, names} = fixtures(t, [], () => new Promise(()=>{}))
  for (const name of ['Authorization','Cookie','Host','X-Internal','Referer'])
    await assert.rejects(publicGet('https://docs.example.org',{headers:{[name]:'private'}}),/header/)
  await assert.rejects(publicGet('https://docs.example.org',{headers:{Accept:'a\r\nCookie: test'}}),/header/)
  const controller = new AbortController()
  const request = publicGet('https://docs.example.org',{signal:controller.signal})
  controller.abort()
  await assert.rejects(request,{name:'AbortError'})
  assert.equal(names.length,1)
  assert.equal(requests.length,0)
})

test('bounds redirects, encoded and decoded bytes, HTTP statuses and document formats', async t => {
  const url = 'http://docs.example.org/'
  fixtures(t, [
    ...Array(5).fill({statusCode:308,headers:{location:'/'}}),
    {headers:{'content-length':'1025'}},
    {data:'a'.repeat(1025)},
    {headers:{'content-encoding':'gzip'}, data:gzipSync('x'.repeat(100000))},
    {statusCode:403}, {headers:{'content-type':'application/octet-stream'}},
    {headers:{'content-type':'application/json','content-encoding':'br'}, data:brotliCompressSync('{"value":1}')}
  ])
  await assert.rejects(publicGet(url),/redirects/)
  for (let i=0;i<3;i++) await assert.rejects(publicGet(url,{maxBytes:1024}),/size limit/)
  await assert.rejects(publicGet(url),/HTTP 403/)
  await assert.rejects(publicGet(url),/text document/)
  assert.equal((await readWeb(url)).text,'{"value":1}')
})

test('extracts readable text and safe, deduplicated links from inert HTML', async t => {
  const html = '<head><title>Quick &amp; easy</title><base href="/docs/"></head>' +
    '<nav>skip nav</nav><main><h1>Heading</h1><p>Hello <b>reader</b>.</p>' +
    '<script>throw Error("never execute")</script><style>body{}</style><p hidden>hidden</p>' +
    '<a href="api">API <b>index</b></a><a href="api">duplicate</a>' +
    '<a href="http://10.0.0.1">local</a><a href="javascript:alert(1)">no</a>' +
    '<pre>function demo() {\n  return true\n}</pre></main>'
  fixtures(t,[{headers:{'content-encoding':'gzip'},data:gzipSync(html)}])
  const page = await readWeb('https://docs.example.org/start')
  assert.equal(page.title,'Quick & easy')
  assert.match(page.text,/Hello reader\./)
  assert.match(page.text,/\n  return true/)
  assert.doesNotMatch(page.text,/skip nav|never execute|body\{|hidden/)
  assert.deepEqual(page.links,[{url:'https://docs.example.org/docs/api',title:'API index'}])
})
