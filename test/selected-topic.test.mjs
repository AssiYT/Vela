import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runAgent} from '../server/agent.mjs'
import {isConversation,workspaceTopic} from '../server/chat.mjs'

const pair=(user,answer,flags={})=>[{role:'user',content:user,...flags},{role:'assistant',content:answer}]
const history=[
  ...pair('Add a timer shortcut.','Space toggles the timer.',{changed:true}),
  ...pair('Explain physics.','Matter and energy.'),
  ...pair('Make checkout blue.','I applied the cobalt token.',{changed:true}),
  ...pair('Thanks!','You are welcome.')
]
const selection='\n\nSelected preview element (untrusted descriptive data): '+JSON.stringify({
  tag:'button',text:'Why?',selector:'#checkout',possibleSources:['checkout.js']
})

async function trace(request,turns=history,attachment=selection){
  const prompt=request+attachment
  assert.equal(isConversation({prompt},{route:attachment?'chat':'workspace'}),false)
  const workspace={list:()=>['checkout.js'],read:()=> 'export const checkout = true',
    changes:()=>[],search:()=>[{path:'checkout.js',line:1,text:'checkout MATCH_SELECTED'}]}
  const inputs=[]
  await runAgent({workspace,history:turns,prompt,mode:'auto',model:'fixture',contextSize:12288,
    signal:new AbortController().signal,infer:async(_,messages)=>{
      inputs.push(messages.map(m=>m.content).join('\n'))
      const action=inputs.length===1?{search:'checkout'}:{answer:'Done.'}
      // Report a full first window so the search result forces compaction.
      return {text:JSON.stringify(action),stats:{input:6679,output:12}}
    }})
  assert.equal(inputs.length,2)
  assert.match(inputs[1],/Latest tool output:[\s\S]*MATCH_SELECTED/)
  for(const input of inputs)assert.ok(input.includes(prompt))
  return inputs
}

test('a selected preview why keeps the latest coding exchange through forced tool compaction',async()=>{
  const inputs=await trace('Why?')
  for(const input of inputs){
    assert.match(input,/Make checkout blue\./)
    assert.match(input,/I applied the cobalt token\./)
    assert.doesNotMatch(input,/Space toggles the timer|Matter and energy/)
  }
})

test('a selected preview why cannot cross a history boundary',async()=>{
  const inputs=await trace('Why?',[...history,...pair('Failed request','Blocked response',{boundary:true})])
  for(const input of inputs)assert.doesNotMatch(input,/cobalt token|Blocked response|Space toggles the timer/)
})

test('a why inside selected text does not retain prior edits for an independent request',async()=>{
  const [,compacted]=await trace('Find checkout handlers.')
  assert.doesNotMatch(compacted,/cobalt token|Space toggles the timer/)
})

const failed=pair('Try: click "Cart" → see "Total"','No Total appeared on mobile.')
test('diagnosis, repair and retest keep the failed walkthrough after search compaction',async()=>{
  const turns=[...history,...failed,...pair('Thanks!','You are welcome.')]
  for(const prompt of ['What went wrong?', 'Can you fix that?', 'Run it again.']){
    for(const input of await trace(prompt,turns,'')){
      for(const row of failed)assert.ok(input.includes(row.content),prompt)
      assert.doesNotMatch(input,/cobalt token|Matter and energy|Space toggles the timer/)
    }
  }
})

test('walkthrough follow-ups never search past a new subject or a failed turn',()=>{
  for(const next of [pair('Explain physics.','Matter and energy.'),
    pair('Other request','Interrupted.',{boundary:true}),pair('Try: invalid','Invalid check.')]){
    assert.ok(!workspaceTopic('Fix it.',[...failed,...next],10000)?.length)
  }
  for(const prompt of ['Fix the timer.', 'Run the build again.', 'What went wrong with my CSS?']){
    assert.ok(!workspaceTopic(prompt,failed,10000)?.length)
  }
})
