import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Recall} from '../server/recall.mjs'
import {buildContext} from '../server/context.mjs'

function fixture(t) {
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-symbol-pin-'))
  const handles=[]
  t.after(()=>{
    for (const handle of handles) handle.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-symbol-pin-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  return ()=>{
    const r=new Recall(dir)
    handles.push(r)
    return r
  }
}
const pin=(id,text,time,extra={})=>({kind:'note',pinned:true,id,text,time,...extra})
const options={limit:12,prioritizeSymbols:true}
const ids=rows=>rows.map(r=>r.id)

test('one relevant design rule survives 60 turns, a restart and a fresh thread without expanding context',async t=>{
  const open=fixture(t), r=open()
  const rule=r.put('p',pin('accent','Keep paintReceiptCard in ocean blue.',1))
  for(let i=0;i<60;i++)r.put('p',{kind:'request',thread:'earlier',text:'Sort history page '+i,time:i+2})
  for(let i=0;i<15;i++)r.put('p',pin('pin'+i,'Archive section '+i+' uses a grid.',100+i))
  r.close()
  const next=open(),prompt='Adjust spacing in paintReceiptCard'
  const normal=next.find('p',prompt,{limit:12})
  assert.deepEqual(normal,next.latest('p',12))
  assert.ok(!ids(normal).includes(rule.id))
  const ranked=next.find('p',prompt,options)
  assert.deepEqual(ranked,[rule,...normal.slice(0,11)])
  assert.deepEqual(next.find('p',prompt,{limit:12}),normal)
  assert.deepEqual(next.latest('p',12),normal)
  const result=await buildContext({ranked:[],memory:ranked,prompt,history:[],room:32000,
    source:14000,mode:'auto',window:40960,stop(){}})
  assert.ok(result.conversation.includes(rule.text))
  assert.equal(result.conversation.match(/"kind":"note"/g)?.length,6)
})

test('promotes only full code identifiers in the pinned text, with bounded terms and no duplicates',t=>{
  const r=fixture(t)()
  r.put('p',pin('exact','Use parse_http_header for previews.',1))
  r.put('p',pin('parts','The parse HTTP Header dialog uses a dropdown.',2))
  r.put('p',pin('filename','Read the file before editing.',3,{paths:['parseHTTPHeader.ts']}))
  r.put('p',pin('prefix','Keep parseHTTPHeaderSuffix intact.',4))
  r.put('p',pin('ordinary','For every header use a full-width grid.',5))
  r.put('p',pin('latest','Apply this spacing everywhere.',6))
  const latest=r.latest('p',6)
  for(const name of ['parseHTTPHeader','parse_http_header','ParseHTTPHeader']) {
    const rows=r.find('p','Please edit '+name,{...options,limit:6})
    assert.deepEqual(ids(rows),['exact',...ids(latest.slice(0,5))])
    assert.deepEqual(r.find('p',name,{...options,limit:1}),[rows[0]])
    assert.deepEqual(r.find('p',name,{...options,limit:0}),[])
  }
  for(const query of ['header','HEADER','Parse HTTP Header','full-width','spacing','parse-http-header',
    'oneThing twoThings threeThings parseHTTPHeader',
    Array.from({length:24},(_,i)=>'word'+i).join(' ')+' parseHTTPHeader'
  ])assert.deepEqual(r.find('p',query,options),latest,query)
})

test('promotion preserves recency on ties, scope, exclusion, unpinning, editing and deletion',t=>{
  const r=fixture(t)()
  const query='renderInvoiceTable'
  r.put('p',pin('one',query+' older',1))
  r.put('p',pin('two',query+' current',2,{thread:'skip'}))
  r.put('p',pin('latest','Onboarding screens are compact.',3))
  r.put('other',pin('two',query+' unrelated project',4))
  const find=opts=>r.find('p',query,{...options,limit:1,...opts})[0]
  assert.equal(find().text,query+' current')
  assert.equal(find({excludeThread:'skip'}).id,'one')
  r.put('p',pin('two','A different topic',2,{thread:'skip'}))
  assert.equal(find().id,'one')
  r.put('p',pin('one',query+' older',1,{pinned:false}))
  assert.equal(find().id,'latest')
  r.put('p',pin('new',query+' latest rule',10))
  assert.equal(find().id,'new')
  r.remove('p','new')
  assert.equal(find().id,'latest')
  assert.deepEqual(ids(r.find('p',query,options)),['latest','two','one'])
  r.clear('p')
  assert.deepEqual(r.find('p','" OR '+query+' * )',options),[])
  assert.equal(r.find('other',query,options)[0].text,query+' unrelated project')
})
