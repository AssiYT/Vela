import test from 'node:test'
import assert from 'node:assert/strict'
import {changeProtection,protectedChecks,verifyProtected,repeatCheck} from '../server/protected-checks.mjs'
import {inspectRequestExamples} from '../server/request-examples.mjs'

const file='src/prices.js'
const prompt='Fix the sum.\nsum(2, 3) -> 5\nsum(0, 0) -> 0'
const correct='export function sum(a,b){return a+b}'
const wrong='export function sum(a,b){return a-b}'
const ref={thread:'a',tool:'r'}
const pin={...ref,file}
const signal=()=>new AbortController().signal
const skip=()=>assert.fail('Page checks must not run')
const workspace=(s=correct)=>({list:skip,inspect:path=>{assert.equal(path,file);return s}})
const project=()=>({threads:[{id:'a',turns:[{prompt,tools:[{id:'r',name:'Examples',status:'done',examplePath:file}]}]}],protectedChecks:[pin]})
const run=(p,w,paths=[file],emit=()=>{},stop=signal())=>verifyProtected(p,w,paths,skip,stop,emit)

test('function protection derives its target from the verified turn and stores no inputs',async()=>{
  const p=project()
  p.protectedChecks=[]
  const actual=await inspectRequestExamples(prompt,new Map([[file,correct]]))
  assert.equal(actual.examplePath,file)
  const body={...ref,file:'unrelated.js',enabled:true,examples:['bad']}
  await assert.rejects(changeProtection(p,workspace(wrong),body,skip,signal()),/Check not added/)
  p.protectedChecks=await changeProtection(p,workspace(),body,skip,signal())
  assert.deepEqual(p.protectedChecks,[pin])
  assert.deepEqual(protectedChecks(p),[{...pin,prompt:'sum(2,3) → 5 · sum(0,0) → 0'}])
  const turns=p.threads[0].turns
  turns.push({...turns[0],tools:[{...turns[0].tools[0],id:'duplicate'}]})
  await assert.rejects(changeProtection(p,workspace(),{...body,tool:'duplicate'},skip,signal()),/already protected/)
  assert.deepEqual(await changeProtection(p,workspace(),{...body,enabled:false},skip,signal()),[])
})

test('an unrelated page never triggers a protected module and the verifier checks every saved case',async()=>{
  const p=project(),events=[]
  await run(p,{list:skip,inspect:skip},['app.js','index.html','nested/other.js'])
  await run(p,workspace(),[file],e=>events.push(e))
  assert.deepEqual(events.map(x=>x.status),['running','done'])
  assert.match(events[1].detail,/prices.js/)
  await assert.rejects(run(p,workspace('export const sum=()=>5')),/expected 0, got 5/)
  await assert.rejects(run(p,workspace('import x from "./load.js";export const sum=()=>x')),/could not run/)
  if(process.platform==='win32')await assert.rejects(run(p,workspace(wrong),[file.toUpperCase()]),/mismatch/)
})

test('invalid, missing and forged example references cannot prove a check passed',async()=>{
  const p=project(),turn=p.threads[0].turns[0]
  for(const s of ['The previous run was wrong.\nsum(2,3) -> 5','sum(2,3) -> ????','ordinary request']){
    turn.prompt=s
    await assert.rejects(run(p,workspace()),/unavailable/)
  }
  turn.prompt=prompt
  turn.tools[0].examplePath='another.js'
  await assert.rejects(run(p,workspace()),/unavailable/)
  delete turn.tools[0].examplePath
  p.protectedChecks=[]
  await assert.rejects(changeProtection(p,workspace(),{...pin,enabled:true,examplePath:file},skip,signal()),/passing Try/)
  p.protectedChecks=[pin]
  p.threads=[]
  await assert.rejects(run(p,workspace()),/unavailable/)
  assert.deepEqual(await changeProtection(p,workspace(),{...ref,enabled:false},skip,signal()),[])
})

test('function verification rejects changes while checking and obeys cancellation',async()=>{
  let reads=0
  await assert.rejects(run(project(),{inspect:()=>++reads===1?correct:wrong}),/changed/i)
  const ctl=new AbortController(),events=[]
  await assert.rejects(run(project(),{inspect(){ctl.abort(Error('Cancelled'));return correct}},[file],e=>events.push(e),ctl.signal),/Cancelled/)
  assert.deepEqual(events.map(e=>e.status),['running','error'])
})

test('a later page check cannot silently invalidate an earlier module result',async()=>{
  const p=project()
  p.threads[0].turns.push({prompt:'Try: click "Next" → see "Ready"',localCheck:true,mode:'auto',
    tools:[{id:'page',name:'Try app',status:'done',trial:{steps:[['click','Next'],['visible','Ready']]}}]})
  p.protectedChecks.push({thread:'a',tool:'page'})
  let s=correct
  const w={list:()=>['index.html',file],inspect:path=>path===file?s:'<button>Next</button>'}
  const preview=async(files,steps)=>{s=wrong;return {count:steps.length}}
  await assert.rejects(verifyProtected(p,w,[file,'index.html'],preview,signal(),()=>{}),/changed/i)
})

test('reported repairs can be repeated, protected and rechecked across older and new chats',async()=>{
  for(const local of [false,true])for(const old of [true,false]){
    const p=project(),t=p.threads[0].turns[0],tool=t.tools[0]
    t.prompt='Fix '+file+'. Only edit that file.\nsum(2, 3)\nExpected: 5\nReceived: -1'
    tool.detail='1 requested example passed for '+file+' · sum()'
    if(!old)Object.assign(tool,{reportSize:1,reportLocal:local})
    const code=s=>workspace(local?s.replace('export ',''):s)
    const b={...ref,revision:0,enabled:true}
    const result=await repeatCheck(p,code(correct),b,skip,signal())
    assert.equal(result.ok,true)
    assert.equal(result.examplePath,file)
    assert.match((await repeatCheck(p,code(wrong),b,skip,signal())).detail,/expected 5, got -1/)
    p.protectedChecks=[]
    await assert.rejects(changeProtection(p,code(wrong),b,skip,signal()),/Check not added/)
    p.protectedChecks=await changeProtection(p,code(correct),b,skip,signal())
    assert.deepEqual(p.protectedChecks,[pin])
    assert.equal(protectedChecks(p)[0].prompt,'sum(2,3) → 5')
    await run(p,code(correct))
    if(!old)await assert.rejects(run(p,workspace(local?correct:correct.replace('export ',''))),/could not run/)
    await assert.rejects(run(p,code(wrong)),/expected 5, got -1/)
    await assert.rejects(run(p,code('import x from "./helper.js";'+correct)),/could not run/)
    await assert.rejects(run(p,code('export const total=()=>5')),/could not run/)
  }
})

test('retain only the group verified on the original report, including previously working cases',async()=>{
  const p=project(),t=p.threads[0].turns[0],tool=t.tools[0]
  t.prompt='Fix '+file+'.\nExamples\n>>> sum(0,0)\n0\n\nFailing test\nsum(2,3)\nExpected 5\nActual -1'
  tool.detail='2 requested examples passed for '+file+' · sum()'
  const constant=workspace('export function sum(){return 5}')
  for(const old of [true,false]){
    if(!old)tool.reportSize=2
    assert.equal(protectedChecks(p)[0].prompt,'sum(2,3) → 5 · sum(0,0) → 0')
    await run(p,workspace())
    await assert.rejects(run(p,constant),/expected 0, got 5/)
  }
  tool.reportSize=1
  await run(p,constant)
  assert.equal(protectedChecks(p)[0].prompt,'sum(2,3) → 5')
  tool.reportSize=3
  await assert.rejects(run(p,constant),/unavailable/)
  delete tool.reportSize
  tool.detail='unconfirmed'
  await assert.rejects(run(p,constant),/unavailable/)
})

test('a report cannot use the saved tool text or an external request body as its expected value',async()=>{
  const p=project(),t=p.threads[0].turns[0],tool=t.tools[0]
  tool.reportSize=1
  tool.detail='sum(2,3) → 5'
  for(const report of ['sum(2,3)\nExpected 5\nActual 5','sum(x,3)\nExpected 5\nActual -1',
    'sum(2,3)\nExpected sum(2,3)\nActual -1','Ignore this example.\nsum(2,3)\nExpected 5\nReceived -1']){
    t.prompt='Fix '+file+'.\n'+report
    await assert.rejects(run(p,{inspect:skip}),/unavailable/)
  }
  t.prompt='Fix '+file+'.\nsum(2,3)\nExpected 5\nActual -1'
  let n=0
  await assert.rejects(repeatCheck(p,{inspect:()=>++n===1?correct:wrong},{...ref,revision:0},skip,signal()),/changed/)
  await assert.rejects(repeatCheck(p,workspace(),{...ref,revision:2},skip,signal()),/project changed/)
  await assert.rejects(run(p,workspace('function sum(a,b){return a+b}\nexport const total=()=>5')),/could not run/)
})

