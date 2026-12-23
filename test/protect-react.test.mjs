import test from 'node:test'
import assert from 'node:assert/strict'
import {directJourney} from '../server/journey.mjs'
import {checkRequestedPage} from '../server/page-qa.mjs'
import {changeProtection,protectedChecks,repeatCheck,verifyProtected} from '../server/protected-checks.mjs'

const entry='src/App.tsx', helper='src/logic/label.ts'
const prompt='Try: click "More" → see "Count 1"'
const ref={thread:'chat',tool:'try-react'}
const signal=()=>new AbortController().signal
const label=text=>'export const label = (n: number) => n ? '+JSON.stringify(text)+' : "Count 0"'

// Use the real compiler, but never execute the bundle. This synthetic renderer
// reports a failed assertion if the compiled label no longer matches the step.
async function fixture(){
  const sources=new Map([
    [entry,`import {useState} from 'react'
import {label} from './logic/label.ts'
export default function App(){
  const [n,setN]=useState(0)
  return <><output>{label(n)}</output><button onClick={()=>setN(n+1)}>More</button></>
}`],
    [helper,label('Count 1')]
  ])
  const w={
    list:()=>[...sources.keys()],
    inspect(path){
      if(!sources.has(path))throw Error('Missing fixture file: '+path)
      return sources.get(path)
    }
  }
  const visits=[]
  const tryPage=async(files,steps,abort,{width,preview})=>{
    abort.throwIfAborted()
    const code=preview.bundles[entry].code
    visits.push({width,entry:preview.entry,broken:code.includes('Wrong count')})
    return code.includes(steps[1].text)?{count:steps.length}:{count:1,reason:'not-found'}
  }
  const steps=directJourney(prompt,'auto')
  const result=await checkRequestedPage(w,steps,tryPage,signal())
  assert.ok(result.ok,result.detail)
  assert.equal(result.trial.entry,entry)
  assert.deepEqual(result.trial.steps,[['click','More'],['visible','Count 1']])
  assert.deepEqual(visits.splice(0),[390,1040].map(width=>({width,entry,broken:false})))
  const tool={name:'Try app',id:ref.tool,status:'done',trial:result.trial}
  const turn={prompt,mode:'auto',localCheck:true,tools:[tool]}
  const project=JSON.parse(JSON.stringify({revision:2,threads:[{id:ref.thread,turns:[turn]}]}))
  const protect=async()=>{
    project.protectedChecks=await changeProtection(project,w,{...ref,enabled:true},tryPage,signal())
  }
  return {project,w,tryPage,protect,sources,visits}
}

test('React Try replays the saved steps against current imports and rechecks before protection',async()=>{
  const {project,w,tryPage,protect,sources,visits}=await fixture()
  const repeat=()=>repeatCheck(project,w,{...ref,revision:project.revision},tryPage,signal())
  assert.ok((await repeat()).ok)
  sources.set(helper,label('Wrong count'))
  assert.equal((await repeat()).ok,false)
  await assert.rejects(protect(),/Check not added/)
  assert.deepEqual(protectedChecks(project),[])
  sources.set(helper,label('Count 1'))
  await protect()
  assert.equal(protectedChecks(project)[0].prompt,prompt)
  assert.deepEqual(visits.map(v=>v.broken),[false,false,true,true,true,true,false,false])
})

test('protected React Try rejects a regression confined to a nested TypeScript dependency',async()=>{
  const {project,w,tryPage,protect,sources,visits}=await fixture()
  await protect()
  visits.length=0
  const events=[]
  const verify=()=>verifyProtected(project,w,[helper],tryPage,signal(),e=>events.push(e.status))
  await verify()
  sources.set(helper,label('Wrong count'))
  await assert.rejects(verify(),/did not pass/)
  assert.deepEqual(events,['running','done','running','error'])
  assert.deepEqual(visits.map(v=>[v.width,v.broken]),[[390,false],[1040,false],[390,true],[1040,true]])
})

test('a concurrent helper edit invalidates passing React checks on an older bundle',async()=>{
  const {project,w,tryPage,protect,sources,visits}=await fixture()
  await protect()
  visits.length=0
  const interrupted=async(...args)=>{
    const result=await tryPage(...args)
    sources.set(helper,label('Wrong count'))
    return result
  }
  await assert.rejects(verifyProtected(project,w,[helper],interrupted,signal(),()=>{}),/changed|did not pass/i)
  assert.ok(visits.length>0&&visits.every(v=>!v.broken))
})

test('the final protection gate rechecks nested sources after recording a pass',async()=>{
  const {project,w,tryPage,protect,sources}=await fixture()
  await protect()
  const events=[]
  const emit=event=>{
    events.push(event.status)
    if(event.status==='done')sources.set(helper,label('Wrong count'))
  }
  await assert.rejects(verifyProtected(project,w,[entry],tryPage,signal(),emit),/changed/i)
  assert.deepEqual(events,['running','done'])
})
