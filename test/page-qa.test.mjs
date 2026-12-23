import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'
import {repeatPageCheck} from '../server/page-qa.mjs'

const prompt='Create a page with a "More" button to increment "Count 0".'
const prediction={try:[['visible','Count 0'],['click','More'],['visible','Count 1']]}
const create=n=>({edits:[{path:'index.html',content:'<button>More</button><output>Count '+n+'</output><!-- draft_marker -->'}],summary:'Created the page.'})
const fix={edits:[{path:'index.html',find:'Count 0',replace:'Count 1'}],summary:'I changed the counter.'}
const failure={count:2,reason:'not-visible'}
const requestFor=tool=>({id:'local',thread:'starter',tool:tool.id,revision:0})
const projectFor=tool=>({id:'local',threads:[{id:'starter',turns:[{prompt,tools:[tool]}]}]})
test('only the successful plan survives a round trip, and both widths use the current draft',async t=>{
  const {events,workspace}=await scenario(t)
  const checks=events.filter(e=>e.name==='Try app')
  assert.ok(checks.slice(0,-1).every(e=>!e.trial))
  const tool=JSON.parse(JSON.stringify(checks.at(-1)))
  assert.deepEqual(tool.trial,{paths:['index.html'],steps:prediction.try})
  const project=projectFor(tool)
  const current='<button>More</button><output>Count 0</output>'
  workspace.stage('index.html',current)
  const widths=[]
  const reply=await repeatPageCheck(project,workspace,{...requestFor(tool),steps:[['click','Ignore']],paths:['secret.txt']},
    async(files,steps,_,{width})=>{
      assert.deepEqual(Object.keys(files),['index.html'])
      assert.equal(files['index.html'],current)
      assert.equal(steps[1].name,'More')
      widths.push(width)
      return {count:steps.length}
    },new AbortController().signal)
  assert.deepEqual(widths,[390,1040])
  assert.equal(reply.ok,true)
  assert.equal(workspace.read('index.html'),current)
})
test('a saved preview check cannot read arbitrary files or use stale or fabricated steps',async t=>{
  const tool=(await scenario(t)).events.filter(e=>e.trial).at(-1)
  let touched=0
  for(const [req,change] of [[{thread:'other'}],[{tool:'other'}],[{revision:3}],
    [{},v=>v.trial.paths.push('../a.js')],[{},v=>v.trial.paths.push('secret.txt')],
    [{},v=>v.trial.steps[1][1]='Private'],[{},v=>v.status='error'],[{},v=>v.name='Read']]){
    const copy=structuredClone(tool)
    change?.(copy)
    await assert.rejects(repeatPageCheck(projectFor(copy),{inspect(){touched++}},
      {...requestFor(copy),...req},()=>touched++,new AbortController().signal),/no longer|changed/)
  }
  assert.equal(touched,0)
})
test('both widths run concurrently and finish before a repeat reports the first failure',async t=>{
  const {events,workspace}=await scenario(t)
  const tool=events.find(e=>e.trial),project=projectFor(tool)
  const widths=[],finish=new Map()
  const replay=renderer=>repeatPageCheck(project,workspace,requestFor(tool),renderer,new AbortController().signal)
  const checking=replay(async(files,steps,signal,{width})=>{
    widths.push(width)
    return new Promise(resolve=>finish.set(width,resolve))
  })
  assert.deepEqual(widths,[390,1040])
  finish.get(1040)({count:0,reason:'uncaught'})
  finish.get(390)(failure)
  assert.match((await checking).detail,/Step 3 at 390 px/)
  const exception=await replay(async()=>{throw Error('untrusted page content')})
  assert.deepEqual(exception,{ok:false,detail:'Could not finish at 390 px. Try the page in Preview.'})
})

test('a repeat check cannot certify stale contents or echo untrusted errors',async t=>{
  const {events,workspace}=await scenario(t)
  const tool=events.find(e=>e.trial),project=projectFor(tool)
  const replay=renderer=>repeatPageCheck(project,workspace,requestFor(tool),renderer,new AbortController().signal)
  assert.deepEqual(await replay(async()=>failure),{ok:false,detail:'Step 3 at 390 px failed. The text was missing.'})
  assert.deepEqual(await replay(async()=>({count:0,reason:'private'})),{ok:false,detail:'Could not finish at 390 px. Try the page in Preview.'})
  await assert.rejects(replay(async()=>{workspace.stage('index.html','changed');return {count:3}}),/changed/)
  await assert.rejects(replay(async()=>{project.revision=1;return {count:3}}),/changed/)
})
test('only fresh plain web projects use the specialized controls and layout guidance',async t=>{
  const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
  const marker='Derive displays and disabled states together'
  for(const [options,before,want] of [
    [{model},null,true],
    [{model,mode:'deep'},null,true],
    [{model,mode:'fast'},null,false],
    [{model,mode:'ask'},null,false],
    [{model},'// preexisting code',false],
    [{model,prompt:'Implement a Python Tkinter app with a button.'},null,false],
    [{model,prompt:'Write a JS library to format prices.'},null,false],
    [{model:'another-model.gguf'},null,false]
  ]){
    const {calls}=await scenario(t,{reply:[{answer:'Ready.'}],options,before})
    assert.equal(calls[0][0].content.includes(marker),want)
  }
})
const localPage={edits:[...create(0).edits,{path:'app.js',content:'// existing script'},{path:'style.css',content:'/* original style */'}]}
test('a focused script repair gets the interface and failure and must pass the same browser steps',async t=>{
  const replacement={edits:[{path:'app.js',content:'// corrected script'}],summary:'Repaired.'}
  const {calls,runs,answer,workspace}=await scenario(t,{reply:[localPage,prediction,replacement]})
  assert.equal(calls[2].length,2)
  const body=calls[2][1].content
  for(const s of [prompt,'draft_marker','existing script','Missing visible result','Count 1','More'])assert.ok(body.includes(s))
  assert.ok(!body.includes('original style'))
  assert.equal(workspace.read('app.js'),'// corrected script')
  assert.deepEqual(runs[0].steps,runs[1].steps)
  assert.match(answer,/Repaired/)
})
test('a stale display gets both simultaneous observations and can use multiple exact edits',async t=>{
  const plan={try:[['visible','Count 0'],['click','More'],['absent','Count 0'],['visible','Count 1']]}
  const edits=[{path:'app.js',find:'existing',replace:'updated'},{path:'app.js',find:'script',replace:'handler'}]
  const {workspace,calls,runs}=await scenario(t,{reply:[localPage,plan,{edits}],checks:[{count:2,reason:'still-visible'},{count:4}]})
  const body=calls[2][1].content
  assert.ok(body.includes('Still displays obsolete result'))
  assert.ok(body.includes('[["absent","Count 0"],["visible","Count 1"]]'))
  assert.deepEqual(runs[0].steps,runs[1].steps)
  assert.equal(workspace.read('app.js'),'// updated handler')
})
test('a script repair cannot change other files, use tools or bypass a failed recheck',async t=>{
  for(const obj of [fix,{edits:[{path:'app.js',content:'// altered'},...fix.edits]},
    {web:'query'},{open:'https://example.com'},{read:['app.js']},
    {edits:[{path:'app.js',content:'// broken'}]}]){
    const {calls,events,workspace,answer}=await scenario(t,{reply:[localPage,prediction,obj],checks:[failure,failure]})
    assert.equal(calls.length,3)
    assert.ok(!events.some(e=>['Read','Open','Search'].includes(e.name)))
    assert.equal(workspace.read('app.js'),'// existing script')
    assert.ok(workspace.read('index.html').includes('Count 0'))
    assert.match(answer,/original draft/)
  }
})
test('an existing discussion or note stays in the normal repair conversation',async t=>{
  for(const options of [{history:[{role:'user',content:'Project constraint'}]},{memory:[{kind:'note',text:'Project constraint'}]}]){
    const {calls}=await scenario(t,{reply:[localPage,prediction,fix],options})
    assert.ok(calls[2].length>2)
    assert.match(JSON.stringify(calls[2]),/Project constraint/)
  }
})
async function scenario(t,{reply=[create(0),prediction,fix],checks=[failure,{count:3}],before,options={}}={}){
  const root=mkdtempSync(join(tmpdir(),'vela-qa-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  if(before)writeFileSync(join(root,'other.js'),before)
  const workspace=new Workspace(root), calls=[],runs=[],events=[]
  const answer=await runAgent({workspace,check,model:'fixture.gguf',prompt,web:'off',emit:e=>events.push(e),
    infer:async(_model,messages)=>{
      calls.push(messages)
      assert.ok(reply.length,'Unexpected extra call')
      return {text:JSON.stringify(reply.shift()),stats:{stop:'stop'}}
    },
    tryPage:async(files,steps,signal,options)=>{
      runs.push({files,steps,options})
      assert.ok(checks.length)
      return checks.shift()
    },...options})
  assert.deepEqual(readdirSync(root),before?['other.js']:[])
  return {answer,calls,runs,events,workspace}
}
test('a requested walkthrough skips planning, retries the identical steps and can be replayed',async t=>{
  const message=prompt+'\nTry: see "Count 0" → click "More" → see "Count 1"'
  const {calls,runs,events,workspace}=await scenario(t,{reply:[create(0),fix],options:{prompt:message}})
  assert.equal(calls.length,2)
  assert.match(calls[1].at(-1).content,/did not match your steps/)
  assert.equal(runs.length,2)
  assert.deepEqual(runs[0].steps,runs[1].steps)
  const tool=events.find(e=>e.trial)
  assert.deepEqual(tool.trial.steps,prediction.try)
  assert.match(tool.detail,/Tried your 3 steps/)
  const project=projectFor(tool)
  project.threads[0].turns[0].prompt=message
  const replay=()=>repeatPageCheck(project,workspace,requestFor(tool),async()=>({count:3}),new AbortController().signal)
  assert.equal((await replay()).ok,true)
  tool.trial.steps[2]=['visible','Count 0']
  await assert.rejects(replay(),/no longer/)
})
test('an incomplete walkthrough cannot become a partial or guessed success',async t=>{
  const {calls,runs,events}=await scenario(t,{reply:[create(0)],options:{prompt:prompt+'\nTry: click "More" → see "Count 1" → click "More"'}})
  assert.equal(calls.length,1)
  assert.equal(runs.length,0)
  assert.ok(events.some(e=>e.name==='Try app'&&e.status==='unverified'&&!e.trial))
})

test('a blind UI prediction gets the request only, then the original steps must pass again',async t=>{
  const {answer,calls,runs,events}=await scenario(t)
  assert.equal(calls.length,3)
  assert.equal(calls[1].length,2)
  assert.equal(calls[1][1].content,prompt)
  assert.doesNotMatch(JSON.stringify(calls[1]),/draft_marker/)
  assert.match(calls[2].at(-1).content,/text was missing/)
  assert.equal(runs.length,2)
  assert.deepEqual(runs[0].steps,runs[1].steps)
  assert.match(runs[1].files['index.html'],/Count 1/)
  assert.equal(answer,fix.summary)
  assert.deepEqual(events.filter(e=>e.name==='Try app').map(e=>e.status),['running','error','running','done'])
  assert.equal(events.filter(e=>e.type==='usage').length,3)
})
for(const [name,repair,outcome] of [
  ['another mismatch',fix,failure],['unavailable renderer',fix,null],['no repair',{answer:'All fixed.'},null],
  ['failed static check',{edits:[{path:'extra.js',content:'const = 1'}]},null]
])test('retain original if a predicted UI mismatch is followed by '+name,async t=>{
  const {answer,workspace}=await scenario(t,{reply:[create(0),prediction,repair],checks:[failure,outcome]})
  assert.equal(workspace.changes().length,1)
  assert.equal(workspace.read('index.html'),create(0).edits[0].content)
  assert.match(answer,/Review that interaction/)
})
test('unusable predictions and unsupported renderer responses do not trigger speculative repairs',async t=>{
  for(const [plan,outcome] of [[{},null],[prediction,null],[prediction,{count:1,reason:'ambiguous'}],[prediction,{count:2,reason:'injected text'}]]){
    const {answer,calls}=await scenario(t,{reply:[create(0),plan],checks:[outcome]})
    assert.equal(calls.length,2)
    assert.equal(answer,create(0).summary)
  }
})
for(const [tested,request,probe,expected] of [
  ['restored','Remember my items when I reopen it.','persist',/added a sample item.*saw it again after reopening/i],
  ['missing','Keep my items between visits.','persist',/need attention.*could not find it after reopening/i],
  ['record','Do not save my items.','action',/added a sample item.*saw it appear/i],
  ['changed','Make the counter interactive.','action',/screen text change.*haven.t verified the result/i],
  ['none','Start empty.','action',/page opened.*haven.t verified its controls or saved data/i]
])test('an unquoted form reports '+tested+' without planning or rewriting the draft',async t=>{
  const content='<form><input><button>Add</button></form><script>void 0</script>'
  const page={edits:[{path:'index.html',content}],summary:'Created the list.'}
  const options={prompt:'Make a shopping list in one HTML file. '+request}
  const {calls,runs,answer,events,workspace}=await scenario(t,{reply:[page],checks:[{count:0,tested}],options})
  assert.equal(calls.length,1)
  assert.deepEqual(runs.map(r=>[r.steps,r.options]),[[[],{startup:true,probe}]])
  assert.deepEqual(workspace.changes().map(c=>[c.path,c.after]),[['index.html',content]])
  assert.match(answer,expected)
  const verdict=events.filter(e=>e.name==='Try app').at(-1)
  assert.equal(verdict.trial,undefined)
  assert.equal(verdict.status,tested==='missing'?'error':'done')
  assert.ok(answer.includes(verdict.detail))
  assert.equal(answer.includes(page.summary),tested!=='missing')
})

test('no actionable prediction falls back to one honest, bounded interaction check',async t=>{
  const page={edits:[{path:'index.html',content:'<form><input><button>More</button></form><script>void 0</script>'}],summary:'Created the page.'}
  for(const [result,expected] of [
    [{count:0,tested:'none'},/haven.t verified its controls/i],
    [{count:0,tested:'changed'},/haven.t verified the result/i],
    [null,/could not verify the app/i]
  ]){
    const {calls,runs,answer}=await scenario(t,{reply:[page,{try:[]}],checks:[result]})
    assert.equal(calls.length,2)
    assert.deepEqual(runs.map(r=>r.options),[{startup:true,probe:'action'}])
    assert.match(answer,expected)
  }
})

test('a fresh unquoted local page gets a startup check without generating actions',async t=>{
  const page={edits:[{path:'index.html',content:'<p>Ready</p><script>start()</script>'}],summary:'Ready.'}
  const options={prompt:'Make a stopwatch page'}
  for(const status of [{count:0},{count:0,reason:'uncaught'},null]){
    const {calls,runs,answer,events,workspace}=await scenario(t,{reply:[page],checks:[status],options})
    assert.equal(calls.length,1)
    assert.deepEqual(runs.map(r=>[r.steps,r.options]),[[[],{startup:true}]])
    assert.equal(workspace.read('index.html'),page.edits[0].content)
    const verdict=events.filter(e=>e.name==='Try app').at(-1)
    assert.equal(verdict.trial,undefined)
    if(status?.reason)assert.match(answer,/need attention.*script threw/)
    else if(status)assert.match(verdict.detail,/Controls were not tested/)
    else assert.equal(verdict.status,'unverified')
  }
  for(const opts of [{mode:'fast'},{model:'api:test'},{prompt:'Build a password page'}]){
    const {runs}=await scenario(t,{reply:[page],options:{...options,...opts}})
    assert.equal(runs.length,0)
  }
})

test('desktop UI action is limited to fresh local drafts with specific labels',async t=>{
  for(const args of [{options:{mode:'fast'}},{options:{model:'api:test'}},{before:'const x = 1'},
    {options:{prompt:'Create an app'}},{options:{tryPage:undefined}}]){
    const {answer,calls,runs}=await scenario(t,args)
    assert.equal(calls.length,1)
    assert.equal(runs.length,0)
    assert.equal(answer,create(0).summary)
  }
})
