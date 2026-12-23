import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {SourceIndex,sourceCandidates} from '../server/source-index.mjs'
import {Workspace} from '../server/workspace.mjs'
import {buildContext,bytes,focusedRead} from '../server/context.mjs'

const symbol='calculateShippingTax',prompt='Fix '+symbol
const definition='packages/order/src/policy.ts',barrel='packages/order/src/index.ts'
const secondary='packages/order/src/public.ts',caller='ui/checkout.tsx'
const code='export function '+symbol+'(amount: number) { return amount * 0.15 }'
const exp='export { '+symbol+' as taxForOrder } from "./policy.js"'
const imported='import { taxForOrder as charge } from "../packages/order/src/public"'
const use='export const total = charge(477)'
const padding='// Other checkout fields\n'.repeat(1300)

async function fixture(t,noise=65){
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-export-chain-'))
  const root=path.join(dir,'project'),data=path.join(dir,'data')
  let index=new SourceIndex(data)
  t.after(async()=>{
    await index.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-export-chain-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const write=(file,body)=>{
    const disk=path.join(root,file)
    fs.mkdirSync(path.dirname(disk),{recursive:true})
    fs.writeFileSync(disk,body)
  }
  write(definition,code)
  for(let i=0;i<noise;i++)write('reports/'+i+'.md','Generated check for '+symbol)
  await index.refresh('p',root)
  return {write,root,index,async reopen(){
    await index.close()
    return index=new SourceIndex(data)
  }}
}

test('a named caller through two re-exports reaches the prompt even behind long history and a long alias',async t=>{
  const {root,write,index,reopen}=await fixture(t)
  write(barrel,exp)
  write(secondary,'export { taxForOrder } from "./index"')
  write(caller,imported+'\n'+padding+use)
  await index.refresh('p',root)
  const live=await reopen()
  const reads=t.mock.method(Workspace.prototype,'inspect')
  const stamps=t.mock.method(Workspace.prototype,'indexStamp')
  const hits=live.find('p',prompt)
  assert.deepEqual(hits.slice(0,4),[definition,caller,barrel,secondary])
  assert.ok(reads.mock.callCount()<=4 && stamps.mock.callCount()<=40)
  assert.equal(hits.length,6)
  const memory=[{kind:'applied',text:'Previous change',paths:Array.from({length:8},(_,i)=>'reports/'+i+'.md')}]
  const retrieved=[...new Set(sourceCandidates(prompt,memory,hits))].slice(0,7)
  assert.deepEqual(retrieved.slice(0,4),hits.slice(0,4))
  const w=new Workspace(root),seen=new Set()
  const result=await buildContext({ranked:retrieved.map(path=>({path,score:10000})),
    mode:'auto',prompt,room:11000,source:3800,memory,read:p=>w.read(p),seen})
  const text=result.fragments.join('')
  for(const s of [code,exp,imported,use])assert.ok(text.includes(s),s)
  assert.ok(bytes(text)<=3800&&!seen.has(caller))
  assert.deepEqual(live.find('p',prompt,1),[definition])
  assert.ok(!live.find('p',prompt,6,{useSites:false}).includes(caller))
  assert.equal(live.find('p','Inspect reports/3.md and '+symbol,2)[0],'reports/3.md')
})

test('a wildcard re-export can reach a namespace member, never an unrelated object',async t=>{
  const {root,write,index}=await fixture(t)
  write(barrel,'export * from "./policy.js"')
  const ns='import * as tax from "../packages/order/src"\n'
  write(caller,ns+'export const value = tax.'+symbol+'(99)')
  await index.refresh('p',root)
  assert.deepEqual(index.find('p',prompt,3),[definition,caller,barrel])
  write(caller,ns+'export const value = other.'+symbol+'(99)')
  await index.refresh('p',root)
  assert.ok(!index.find('p',prompt).includes(caller))
  write(caller,ns+'export const value = tax.'+symbol+'(99)')
  write(barrel,'export * from "./policy.js"; export { tax as '+symbol+' } from "./other"')
  await index.refresh('p',root)
  assert.ok(!index.find('p',prompt).includes(caller))
})

test('a rare identifier needs no minimum mention count to locate its renamed caller',async t=>{
  const {root,write,index}=await fixture(t,0)
  write(barrel,exp)
  write(caller,imported.replace('/public','')+'\n'+use)
  await index.refresh('p',root)
  assert.ok(index.find('p',prompt).includes(caller))
  assert.ok(!index.find('p',prompt,6,{useSites:false}).includes(caller))
})

test('a re-export changed mid-read invalidates the suggestion until a refresh',async t=>{
  const {root,write,index}=await fixture(t)
  write(barrel,exp)
  write(caller,imported.replace('/public','')+'\n'+use)
  await index.refresh('p',root)
  const baseline=index.find('p',prompt,6,{useSites:false})
  const read=Workspace.prototype.inspect
  const spy=t.mock.method(Workspace.prototype,'inspect',function(file){
    const body=read.call(this,file)
    if(file===caller)write(barrel,'export const moved = true')
    return body
  })
  assert.deepEqual(index.find('p',prompt),baseline)
  assert.ok(spy.mock.calls.some(c=>c.arguments[0]===caller))
  spy.mock.restore()
  await index.refresh('p',root)
  assert.deepEqual(index.find('p',prompt),baseline)
  write(barrel,exp)
  await index.refresh('p',root)
  assert.ok(index.find('p',prompt).includes(caller))
  await index.clear('p')
  assert.deepEqual(index.find('p',prompt),[])
})

test('quoted, commented and unused bindings cannot displace ordinary results',async t=>{
  const {root,write,index}=await fixture(t)
  const line='import { '+symbol+' as tax } from "../packages/order/src/policy.js"'
  write('ui/one.ts','/*\n'+line+'\n*/\ntax(1)')
  write('ui/two.ts','const example = \x60;'+line+'\x60; tax(2)')
  write('ui/three.ts',line+'\nconst demo="tax(3)"\nother.tax(4)')
  write('ui/four.ts','const example=\';'+line+'\';tax(5)')
  await index.refresh('p',root)
  assert.deepEqual(index.find('p',prompt),index.find('p',prompt,6,{useSites:false}))
})

test('ordinary prose and smaller path sets preserve history order',()=>{
  const links=Array.from({length:8},(_,i)=>'old'+i+'.ts')
  const memory=[{paths:links}]
  const live=[definition,caller,barrel,secondary,'readme.md','notes.md']
  assert.deepEqual(sourceCandidates('Fix shipping tax',memory,live),[...links,...live])
  assert.deepEqual(sourceCandidates(prompt,[{paths:['old.ts']}],live),['old.ts',...live])
  assert.deepEqual(sourceCandidates('Inspect shipping_tax',memory,live),[...live.slice(0,4),...links,...live.slice(4)])
  assert.deepEqual(sourceCandidates('Fix policy.ts',memory,[]),links)
})

test('quoted UI labels find the complete phrase beyond first-word matches and comments',()=>{
  for(const [a,b] of ['""',"''",'“”','‘’','\x60\x60']){
    const target='<button className="submit">Save as template</button>'
    const body='const Save = true\n/* Save as template */\n'+padding+target+'\n'+padding
    const out=focusedRead('Panel.tsx',body,'Improve '+a+'Save as template'+b+'.',900)
    assert.ok(out.includes(target)&&!out.includes('const Save')&&!out.includes('/*'))
    assert.ok(bytes(out)<=900)
  }
  const text='  "tooltip": "Send Sam\'s gift"'
  assert.ok(focusedRead('en.json',padding+text,'Find “Send Sam\'s gift”',900).includes(text))
})

test('a label shares the existing excerpt budget with a symbol or line, and missing phrases fall back',()=>{
  const target='<button>View profile</button>'
  const body=target+'\n'+padding+code
  const file='Panel.tsx'
  for(const request of [prompt,'Inspect Panel.tsx:1302']){
    const result=focusedRead(file,body,request+' near “View profile”',1600)
    assert.ok(result.includes(target)&&result.includes(code))
    assert.ok(bytes(result)<=1600)
  }
  assert.equal(focusedRead(file,body,prompt+' near “New profile”',1600),focusedRead(file,body,prompt,1600))
  assert.equal(focusedRead(file,body,'Try “One item”, “Two items”, then “View profile”',1600),'')
})

test('forced refreshes after a scanned path changes share one fresh pass',async t=>{
  const {root,write,index}=await fixture(t,0)
  // Root files precede subfolders in the worker walk.
  write('entry.ts','export const priorCharge = 10')
  for(let n=0;n<1200;n++)write('generated/item'+n+'.ts','export const item'+n+' = '+n)
  const scanning=index.refresh('p',root)
  while(index.status('p').busy&&!index.status('p').scanned)await delay(5)
  assert.ok(index.status('p').scanned>=512)
  write('entry.ts','export const newCharge = 20')
  const saves=Array.from({length:5},()=>index.refresh('p',root,{force:true}))
  const results=await Promise.all([scanning,...saves])
  assert.ok(results.every(result=>result.changed===1&&result.reused===1201))
  assert.deepEqual(index.find('p','newCharge'),['entry.ts'])
  assert.deepEqual(index.find('p','priorCharge'),[])
  assert.equal(index.status('p').busy,false)
})

test('clear cancels an active refresh and its requested follow-up together',async t=>{
  const {root,index}=await fixture(t,0)
  const active=index.refresh('p',root)
  await Promise.resolve()
  const forced=index.refresh('p',root,{force:true})
  await index.clear('p')
  assert.equal((await active).cancelled,true)
  assert.equal((await forced).cancelled,true)
  assert.equal(index.status('p').files,0)
  assert.deepEqual(index.find('p',prompt),[])
})

test('cancelling a folder change cannot restore paths from the previous project root',async t=>{
  const {root,index,reopen}=await fixture(t,0)
  const moved=path.join(path.dirname(root),'moved')
  fs.mkdirSync(moved)
  fs.writeFileSync(path.join(moved,'new.ts'),'export function migratedCharge() {}')
  assert.deepEqual(index.find('p',symbol),[definition])
  async function cancel(live){
    const pending=live.refresh('p',moved)
    await live.pause('p')
    assert.equal((await pending).cancelled,true)
  }
  await cancel(index)
  assert.equal(index.status('p').files,0)
  assert.deepEqual(index.find('p',symbol),[])
  const cold=await reopen()
  await cancel(cold)
  assert.equal(cold.status('p').files,0)
  assert.deepEqual(cold.find('p',symbol),[])
  await cold.refresh('p',moved)
  await cancel(cold)
  assert.equal(cold.status('p').files,1)
  assert.deepEqual(cold.find('p','migratedCharge'),['new.ts'])
  assert.deepEqual(cold.find('p',symbol),[])
})
