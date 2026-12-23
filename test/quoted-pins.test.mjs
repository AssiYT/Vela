import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Recall} from '../server/recall.mjs'
import {buildContext} from '../server/context.mjs'

function fixture(t){
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-quoted-pins-'))
  const handles=[]
  t.after(()=>{
    for(const h of handles)h.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-quoted-pins-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  return ()=>{const r=new Recall(dir);handles.push(r);return r}
}
const pin=(id,text,time,extra={})=>({kind:'note',pinned:true,id,text,time,...extra})
const opts={limit:12,prioritizeSymbols:true}

test('a fresh thread recalls the newest rule for a quoted label after restart, within six notes',async t=>{
  const open=fixture(t),r=open()
  r.put('p',pin('old','Billing history displays refunds as positive amounts.',1,{thread:'old'}))
  const rule=r.put('p',pin('new','Billing history must display refunds as negative amounts.',2,{thread:'new'}))
  r.put('other',pin('other','Billing history must hide refunds.',300))
  r.put('p',pin('out-of-order','History includes billing records.',3))
  r.put('p',pin('gap','Billing card history is monthly.',4))
  r.put('p',pin('suffix','Billing historyLog is monthly. History is yearly.',5))
  r.put('p',pin('not-pinned','Billing history is read only.',6,{pinned:false}))
  r.put('p',{id:'auto',text:'Billing history might change.',kind:'request',time:7})
  for(let i=0;i<16;i++)r.put('p',pin('noise'+i,'Settings panel number '+i,100+i))
  r.close()
  const next=open(),prompt='Fix duplicate rows in “BILLING   history”.'
  const normal=next.find('p',prompt,{limit:12})
  const memory=next.find('p',prompt,opts)
  assert.deepEqual(memory,[rule,...normal.slice(0,11)])
  assert.equal(next.find('p',prompt,{...opts,excludeThread:'new'})[0].id,'old')
  assert.equal(next.find('other',prompt,opts)[0].id,'other')
  const {conversation}=await buildContext({ranked:[],prompt,memory,room:32000,source:14000,mode:'auto'})
  assert.ok(conversation.includes(rule.text))
  assert.equal(conversation.match(/"kind":"note"/g)?.length,6)
  assert.doesNotMatch(conversation,/positive amounts|hide refunds/)
})

test('whole symbols retain priority, phrase promotion is bounded and panel order stays intact',t=>{
  const r=fixture(t)()
  const symbol=r.put('p',pin('code','Use ocean blue in paintReceiptCard.',1))
  const label=r.put('p',pin('label','Keep “Cart (EU) + VAT” on one line.',2))
  r.put('p',pin('plain','Cart EU VAT should stack.',3))
  r.put('p',pin('latest','The home screen uses light text.',4))
  const latest=r.latest('p',4)
  const prompt='Adjust “Cart (EU) + VAT”.'
  assert.deepEqual(r.find('p',prompt,{...opts,limit:1}),[label])
  assert.deepEqual(r.find('p',prompt+' Use paintReceiptCard.',{...opts,limit:1}),[symbol])
  assert.deepEqual(r.find('p',prompt,opts),[label,latest[0],latest[1],symbol])
  for(const text of ['Cart (EU) + VAT','"Cart"','“VAT EU”','"first label" "second label" '+prompt,
    Array.from({length:24},(_,i)=>'word'+i).join(' ')+' '+prompt]){
    assert.deepEqual(r.find('p',text,opts),latest,text)
  }
  assert.deepEqual(r.find('p',prompt),latest)
  assert.deepEqual(r.find('p',prompt,{matchesOnly:true,prioritizeSymbols:true}),r.find('p',prompt,{matchesOnly:true}))
  assert.deepEqual(r.latest('p',4),latest)
})
