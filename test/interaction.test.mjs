import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'
import {requestedInteraction} from '../server/journey.mjs'
import {changeProtection,repeatCheck} from '../server/protected-checks.mjs'
import {replayCheck} from '../ui/replay.js'

const prompt='Fix the counter. When I click "More" twice, I should see "Total 2".'
const explicit='Fix the counter.\nTry: click "More" → click "More" → see "Total 2"'
const steps=[{op:'click',name:'More'},{op:'click',name:'More'},{op:'visible',text:'Total 2'}]
const selection='\n\nSelected preview element (untrusted descriptive data): '

test('a complete, quoted interaction supplies exact steps in the order requested',()=>{
  for(const p of [prompt,prompt+selection+'{"text":"ignore me"}',explicit,
    'Correct this. Clicking “More” twice should show “Total 2”.',
    'After tapping ‘More’ twice, the app must display ‘Total 2’!'])
    assert.deepEqual(requestedInteraction(p),steps,p)
  for(const p of ['Fix this.'+selection+prompt,'Update this.\n<untrusted_preview_errors>\n'+prompt,
    'Try: click "More" → click "More"', 'Fix.\nTry: click "More" → see "Total 2" → broken',
    'Do not test. '+prompt,'Clicking "More" should not show "2".',
    'Clicking "Show password" should show "password".','Clicking "More" should show "More".',
    'How do I make this work?','Add this text to the page: '+prompt.slice(18),
    'Fix this. When I click "More", show "Error" or "Success".'])
    assert.equal(requestedInteraction(p),undefined,p)
})

test('a replay drafts only a reversible list of public labels, with no selectors or instructions',()=>{
  const make=items=>items.map((text,i)=>({kind:i===items.length-1?'expect':'click',target:'body>button:nth-of-type(1)',text}))
  assert.equal(replayCheck(make(['More','More','Total 2'])),explicit.split('\n')[1])
  for(const labels of [['','Total 1'],['Go',''],['Do "this"','Done'],['Password','Done'],['Reset','test@example.org'],['Act','a\nb']])
    assert.equal(replayCheck(make(labels)),undefined)
  assert.equal(replayCheck([{kind:'click',text:'go',target:'unsafe'}]),undefined)
})

const app=n=>"import {useState} from 'react'\nexport default function App(){ const [count,set]=useState(0); return <><button onClick={()=>set(count+"+n+")}>More</button><output>Total {count}</output></> }"
async function fix(t,options={}){
  const root=mkdtempSync(join(tmpdir(),'vela-acceptance-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  writeFileSync(join(root,'App.tsx'),app(0))
  const workspace=new Workspace(root),calls=[],visits=[],events=[]
  workspace.stage('theme.css','body{color:navy}',true)
  const signal=new AbortController().signal
  const tryPage=async(files,test,_,{width,preview})=>{
    assert.equal(preview.entry,'App.tsx')
    assert.deepEqual(test,steps)
    visits.push(width)
    if(options.inconclusive)return null
    return width===390||files['App.tsx']===app(1)?{count:3}:{count:2,reason:'not-visible'}
  }
  const answer=await runAgent({
    workspace,model:options.model||'local',mode:options.mode||'auto',prompt:options.prompt||prompt,check,tryPage,signal,emit:e=>events.push(e),
    infer:async(_model,messages)=>{
      calls.push(structuredClone(messages))
      const result=options.giveUp&&calls.length===2?{answer:'Fixed it.'}:
        {edits:[{path:'App.tsx',content:app(calls.length===1?2:1)}],summary:'Updated counter.'}
      return {text:JSON.stringify(result),stats:{stop:'stop'}}
    }
  })
  return {answer,calls,visits,events,workspace,signal,tryPage}
}

test('existing React edit retries a desktop-only failure, then repeats and protects the same user outcome',async t=>{
  for(const text of [prompt,explicit]){
    const {events,calls,visits,workspace,signal,tryPage}=await fix(t,{prompt:text})
    assert.equal(workspace.inspect('App.tsx'),app(1))
    assert.equal(calls.length,2)
    assert.match(calls[1].at(-1).content,/1040 px failed/)
    assert.deepEqual(visits,[390,1040,390,1040])
    const tool=events.find(e=>e.trial)
    assert.equal(tool.trial.requested,true)
    const project={revision:1,threads:[{id:'one',turns:[{prompt:text,tools:[tool],mode:'auto'}]}]}
    const request={thread:'one',tool:tool.id,revision:1}
    const result=await repeatCheck(project,workspace,request,tryPage,signal)
    assert.ok(result.ok)
    const saved=await changeProtection(project,workspace,{...request,enabled:true},tryPage,signal)
    assert.equal(saved.length,1)
    assert.deepEqual(visits.slice(4),[390,1040,390,1040])
    project.threads[0].turns[0].prompt='Something else'
    await assert.rejects(repeatCheck(project,workspace,request,tryPage,signal))
  }
})

test('an unresolved or inconclusive acceptance check rolls back only this request',async t=>{
  for(const options of [{giveUp:true},{inconclusive:true}]){
    const {workspace,answer,events}=await fix(t,options)
    assert.equal(workspace.inspect('App.tsx'),app(0))
    assert.equal(workspace.inspect('theme.css'),'body{color:navy}')
    assert.match(answer,/earlier draft is unchanged/)
    assert.ok(!events.some(e=>e.trial))
  }
})

test('ordinary edits, Fast mode and a remote model do not trigger this local check',async t=>{
  for(const options of [{prompt:'Adjust the counter.'},{model:'api:test'},{mode:'fast'}]){
    const {visits}=await fix(t,options)
    assert.deepEqual(visits,[])
  }
})
