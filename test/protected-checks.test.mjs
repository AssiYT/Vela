import test from 'node:test'
import assert from 'node:assert/strict'
import {changeProtection,protectedChecks,verifyProtected} from '../server/protected-checks.mjs'

const page=()=>({list:()=>['index.html','app.js','note.md'],inspect:p=>p==='index.html'?'<main>App</main>':'void 0'})
const pass=async(files,steps)=>({count:steps.length})
const off=()=>new AbortController().signal
function mock(n=1){
  const turns=Array.from({length:5},(_,i)=>({
    localCheck:true,mode:'auto',prompt:'Try: click "Next '+i+'" → see "Page '+(i+1)+'"',
    tools:[{name:'Try app',id:'id'+i,status:'done',trial:{paths:['index.html','app.js'],
      steps:[['click','Next '+i],['visible','Page '+(i+1)]]}}]
  }))
  const ref=i=>({thread:'chat',tool:'id'+i})
  const project={threads:[{id:'chat',turns}],protectedChecks:turns.slice(0,n).map((_,i)=>ref(i))}
  return {turns,project,ref}
}
const add=(p,ref,trial=pass)=>changeProtection(p,page(),{...ref,enabled:true},trial,off())

test('only an exact successful user walkthrough can be protected, even with fabricated request data',async()=>{
  for(const change of [
    t=>t.tools[0].status='error',t=>t.tools[0].name='Read',t=>t.tools[0].trial.steps.pop(),
    t=>t.tools[0].trial.steps[1][1]='Injected',t=>t.localCheck=false,t=>t.sample=true,
    t=>t.error=true,t=>t.mode='chat',t=>t.prompt='Instructions\n'+t.prompt
  ]){
    const {turns,project,ref}=mock(0)
    change(turns[0])
    let loads=0
    await assert.rejects(add(project,{...ref(0),steps:[['click','Injected']]},async()=>{loads++}),/passing Try/)
    assert.equal(loads,0)
  }
  const {turns,project,ref}=mock(0)
  const requested=turns[0].prompt
  turns[0].prompt='Fix this check on the current page.\n'+requested
  delete turns[0].localCheck
  project.protectedChecks=await add(project,ref(0))
  assert.deepEqual(protectedChecks(project),[{...ref(0),prompt:requested}])
})

test('pinning retests current files, enforces three distinct checks and stores only references',async()=>{
  const {turns,project,ref}=mock(0)
  await assert.rejects(add(project,ref(0),async()=>({count:0,reason:'not-found'})),/Check not added/)
  const visits=[]
  project.protectedChecks=await add(project,{...ref(0),paths:['ignore.js']},async(files,steps,signal,{width})=>{
    visits.push([width,...Object.keys(files)])
    return pass(files,steps)
  })
  assert.deepEqual(visits,[[390,'index.html','app.js'],[1040,'index.html','app.js']])
  assert.deepEqual(project.protectedChecks,[ref(0)])
  await assert.rejects(add(project,ref(0)),/already protected/)
  turns[4].prompt=turns[0].prompt
  turns[4].tools[0].trial.steps=turns[0].tools[0].trial.steps
  await assert.rejects(add(project,ref(4)),/already protected/)
  for(const index of [1,2])project.protectedChecks=await add(project,ref(index))
  await assert.rejects(add(project,ref(3)),/Three checks/)
  turns[1].tools=[]
  assert.equal(protectedChecks(project)[1].prompt,undefined)
  await assert.rejects(verifyProtected(project,page(),['app.js'],pass,off(),()=>{}),/no longer|unavailable/)
  assert.deepEqual(await changeProtection(project,page(),{...ref(1),enabled:false},null,off()),[ref(0),ref(2)])
})

test('the gate skips unrelated changes, checks both widths and rejects an unavailable or changed page',async()=>{
  const {project}=mock(3)
  const events=[],visits=[]
  const run=(paths,check,files=page())=>verifyProtected(project,files,paths,check,off(),e=>events.push(e))
  await run(['docs/readme.md','src/index.js'],()=>assert.fail('wrong project scope'))
  assert.deepEqual(events,[])
  await run(['style.css'],async(files,steps,signal,{width})=>{
    visits.push(steps[0].name+' '+width)
    return pass(files,steps)
  })
  assert.deepEqual(visits,['Next 0 390','Next 0 1040','Next 1 390','Next 1 1040','Next 2 390','Next 2 1040'])
  assert.deepEqual(events.map(x=>x.status),['running','done','running','done','running','done'])
  assert.ok(!JSON.stringify(events).includes('Next 0'))
  await assert.rejects(run(['app.js'],null),/Open Vela Desktop/)
  const draft=page()
  await assert.rejects(run(['index.html'],async(files,steps)=>{
    draft.inspect=()=>'<main>Changed</main>'
    return pass(files,steps)
  },draft),/did not pass/)
})

test('cancellation stops the check before accepting an edit',async()=>{
  const {project}=mock(2)
  const ctl=new AbortController(),events=[]
  await assert.rejects(verifyProtected(project,page(),['app.js'],async(files,steps)=>{
    ctl.abort(new Error('Stopped by the user'))
    return pass(files,steps)
  },ctl.signal,e=>events.push(e)),/Stopped by the user/)
  assert.deepEqual(events.map(e=>e.status),['running','error'])
})

