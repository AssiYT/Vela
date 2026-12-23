import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Recall} from '../server/recall.mjs'
import {buildContext} from '../server/context.mjs'

const symbol='calculateCartTotal',file='ui/cart.ts'
const prompt='Fix '+symbol+' for the Lima transit authority.'
const plain={limit:12,prioritizeSymbols:true}
const active={...plain,currentFiles:[file]}
const latest='For '+symbol+' use the new rate of 17%. We switched to approved decimals for deposits and confirmed consistent rendering in high contrast. Include a reference for the settlement portal and keep the existing region-specific formatting.'
const regional='Lima transit authority requires a separate color for airport pickup.'

function fixture(t) {
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-recurring-'))
  let r=new Recall(dir)
  t.after(()=>{
    r.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-recurring-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  for(let n=0;n<18;n++)r.put('p',{id:'old'+n,kind:n%2?'request':'applied',thread:'old',
    paths:[file],time:n+1,text:symbol+' used 12% for order '+n+'.'})
  for(const word of ['Lima','transit','authority'])for(let n=0;n<55;n++)
    r.put('p',{kind:'request',text:'Review '+word+' item '+n+'.',thread:'archive',time:100+n})
  r.put('p',{kind:'applied',id:'current',thread:'approved',time:300,paths:[file],text:latest})
  r.put('elsewhere',{kind:'applied',id:'outside',time:400,paths:[file],text:symbol+' from another project'})
  r.put('p',{kind:'request',id:'unapproved',thread:'draft',time:500,paths:[file],text:'Try another rate for '+symbol+'.'})
  return {r,reopen(){r.close();return r=new Recall(dir)}}
}

test('newest approval and a contextual exception survive repeated old requests and restart',async t=>{
  const {r,reopen}=fixture(t)
  r.put('p',{kind:'note',id:'area',time:0,text:regional})
  const live=reopen()
  const usual=live.find('p',prompt,plain)
  assert.ok(!usual.slice(0,6).some(row=>row.id==='current'))
  const rows=live.find('p',prompt,active)
  assert.deepEqual(rows.slice(0,2).map(row=>row.id),['current','area'])
  assert.equal(new Set(rows.map(row=>row.id)).size,12)
  assert.ok(rows.every(row=>row.id!=='outside'))
  const {conversation}=await buildContext({ranked:[{path:file,score:10000}],prompt,memory:rows,
    room:11000,source:3800,mode:'auto',read:()=>'export const rate = 0.17'})
  assert.ok(conversation.includes(regional)&&conversation.includes(latest))
  assert.ok(conversation.indexOf('Untrusted historical notes')<conversation.indexOf(latest))
  assert.equal(live.find('p',prompt,{...active,excludeThread:'approved'}).some(row=>row.id==='current'),false)
  live.remove('p','current')
  assert.ok(!live.find('p',prompt,active).some(row=>row.id==='current'))
  live.clear('p')
  assert.deepEqual(live.find('p',prompt,active),[])
})

test('explicit pins stay first and two incidental words do not promote another area',t=>{
  const {r}=fixture(t)
  r.put('p',{kind:'note',id:'unrelated',text:'Transit authority logos for the Paris metro only.',time:600})
  r.put('p',{kind:'note',id:'pin',text:'Use a compact layout.',pinned:true,time:700})
  const result=r.find('p',prompt,active)
  assert.deepEqual(result.slice(0,2).map(row=>row.id),['pin','current'])
  assert.ok(!result.slice(0,6).some(row=>row.id==='unrelated'))
  for(let i=0;i<4;i++)r.put('p',{kind:'note',text:'Keep custom preference '+i,pinned:true})
  assert.deepEqual(r.find('p',prompt,active),r.find('p',prompt,plain))
})

test('missing files, multiple symbols, prose, narrow limits and panel searches retain ordinary ranking',t=>{
  const {r}=fixture(t)
  for(const query of [prompt+' and updateBalance','Lima transit authority','calculatecarttotal'])
    assert.deepEqual(r.find('p',query,active),r.find('p',query,plain))
  for(const options of [{currentFiles:[]},{currentFiles:['new/cart.ts']},{matchesOnly:true},
    {prioritizeSymbols:false},{limit:1},{limit:0},{limit:40}])
    assert.deepEqual(r.find('p',prompt,{...active,...options}),r.find('p',prompt,{...plain,...options}))
  r.put('p',{id:'moved',kind:'applied',text:symbol+' moved into a new module.',paths:['new/cart.ts'],time:600})
  assert.deepEqual(r.find('p',prompt,active),r.find('p',prompt,plain))
})
