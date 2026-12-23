import {test} from 'node:test'
import assert from 'node:assert/strict'
import {directJourney,journey,requestedJourney,requestedInteraction,requestedFix,followCheck} from '../server/journey.mjs'
import {describe,pageVerifier,previousCheck,repeatPageCheck} from '../server/page-qa.mjs'

const prompt='Try: click "Add" → reopen → see "Count 1"'
const steps=[{op:'click',name:'Add'},{op:'reopen'},{op:'visible',text:'Count 1'}]
const rows=[['click','Add'],['reopen'],['visible','Count 1']]
const fix='Fix this check on the current page.\n'+prompt
const plain=prompt.replace('reopen → ','')

test('only an explicit Try can authorize reopening, including repair and short follow-ups',()=>{
  assert.deepEqual(directJourney(prompt,'auto'),steps)
  assert.deepEqual(requestedInteraction('Create a counter.\n'+prompt),steps)
  assert.deepEqual(requestedFix(fix),steps)
  assert.deepEqual(steps.map(describe),rows)
  const last={prompt,mode:'auto',localCheck:true,elapsed:100,tools:[{name:'Try app',status:'error',fixable:true}]}
  assert.equal(followCheck({mode:'auto',prompt:'Run it again.'},last),prompt)
  assert.equal(followCheck({mode:'auto',model:'fixture',prompt:'Fix it.'},last),fix)
  assert.equal(directJourney(prompt,'chat'),undefined)
  assert.equal(journey(JSON.stringify({try:rows}),prompt),null)
  assert.equal(requestedInteraction('Click "Add", reopen and see "Count 1".'),undefined)
  assert.deepEqual(requestedJourney('Try: click "Reopen" -> see "Count 1"')[0],{op:'click',name:'Reopen'})
})

test('reopen needs a prior action and a later observation, without relaxing existing checks',()=>{
  for(const body of ['reopen','reopen → see "Count 1"','see "Welcome" → reopen → see "Count 1"',
    'click "Add" → reopen','click "Add" → reopen → click "More"',
    'click "Add" → reopen → reopen → see "Count 1"',
    'click "Add" → reopen "page" → see "Count 1"',
    'click "Add" → reload → see "Count 1"',
    'click "Add" → reopen → fill "Password" with "Test" → see "Saved"',
    'click "Add" → reopen → see "Count 1" → absent "Count 1"',
    'click "Add" → '.repeat(23)+'reopen → see "Count 1"']){
    assert.equal(requestedJourney('Try: '+body),null,body)
  }
  assert.equal(requestedJourney('Try: check "Saved" → see "Ready" → reopen → absent "Ready"').length,4)
})

test('saved trials distinguish lifecycle actions and cannot introduce them on replay',async()=>{
  const tool={id:'check',name:'Try app',status:'done',trial:{steps:rows,paths:['index.html']}}
  const turn={prompt,mode:'auto',localCheck:true,tools:[tool]}
  const thread={id:'chat',turns:[turn]}
  assert.deepEqual(previousCheck(thread,requestedJourney(plain)).steps,steps)
  assert.equal(previousCheck(thread,steps),undefined)
  const widths=[]
  const repeat=()=>repeatPageCheck({threads:[thread]},{inspect:()=>'<p>Test</p>'},
    {thread:'chat',tool:'check',revision:0},async(_,plan,signal,{width})=>{
      assert.deepEqual(plan,steps)
      widths.push(width)
      return {count:3}
    },new AbortController().signal)
  assert.ok((await repeat()).ok)
  assert.deepEqual(widths.sort((a,b)=>a-b),[390,1040])
  for(turn.prompt of [plain,'Build a counter with "Add" and "Count 1".']){
    await assert.rejects(repeat,/no longer available/)
  }
  assert.equal(widths.length,2)
})

test('repair separates observations across reopen and reruns the original exact steps',async()=>{
  const expected='Try: click "Add" → see "Done" → reopen → see "Count 1"'
  const workspace={changes:()=>[{path:'index.html',after:'<script src="app.js"></script>'},{path:'app.js',after:'let count=0'}]}
  let attempts=0
  const verify=pageVerifier({workspace,prompt:expected,mode:'auto',model:'fixture',empty:true,
    tool:(_,__,run)=>run(),infer:()=>assert.fail('explicit steps require no planning'),
    tryPage:async(_,plan)=>{
      assert.deepEqual(plan.map(describe),[rows[0],['visible','Done'],...rows.slice(1)])
      return ++attempts===1?{reason:'not-visible',count:3}:{count:4}
    }})
  const failure=await verify({})
  assert.match(failure.repair[1].content,/Expected at this moment, all together: \[\["visible","Count 1"\]\]/)
  const passed=await verify({})
  assert.match(passed.detail,/2 actions and 2 matching observations/)
  assert.deepEqual(passed.trial.steps[2],['reopen'])
})
