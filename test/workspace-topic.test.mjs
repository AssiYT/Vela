import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runAgent} from '../server/agent.mjs'
import {workspaceTopic} from '../server/chat.mjs'
import {bytes} from '../server/context.mjs'

const pair=(user,answer,flags={})=>[{role:'user',content:user,...flags},{role:'assistant',content:answer}]
const old=pair('Timer shortcut edit','OLD_SHORTCUT_RESPONSE',{changed:true})
const focus=pair('Explain gravity','Gravity curves spacetime.')
const ack=pair('Thanks!','You are welcome.')
const long='🌱界α'.repeat(1500)

test('workspace follow-ups retain only the latest exchange and its subject, respecting boundaries',()=>{
  const topic=history=>workspaceTopic('Why?',history,10000).map(m=>m.content)
  const expected=focus.map(m=>m.content)
  assert.deepEqual(topic([...old,...focus,...Array(10).fill(ack).flat()]),expected)
  const question=pair('Give me another example','Imagine an orbit.')
  assert.deepEqual(topic([...old,...focus,...question]),[...expected,...question.map(m=>m.content)])
  assert.deepEqual(topic([...old,...focus,...pair('I meant magnetism','Magnetic fields exert forces.')]),
    ['I meant magnetism','Magnetic fields exert forces.'])
  for(const label of ['error','sample','citation']){
    assert.deepEqual(topic([...focus,...pair(label,'do not carry',{boundary:true}),...ack]),[])
  }
  const undo=pair('Undo that','The user undid this edit. Use current files.',{changed:true})
  assert.deepEqual(topic([...focus,...undo]),undo.map(m=>m.content))
  assert.equal(workspaceTopic('Create a shopping list.',focus,10000),undefined)
  assert.equal(workspaceTopic('Thanks!',focus,10000),undefined)
})

test('small workspace windows retain prior questions, current evidence and hard input budgets after repeated compaction',async()=>{
  const paths=Array.from({length:44},(_,i)=>'module-'+i+'/step-handler.js')
  const body='// Timer shortcut reset and pause controls.\n'.repeat(540)
  const workspace={list:()=>paths,read:()=>body,changes:()=>[],
    search:q=>paths.map((path,line)=>({path,line,text:'MATCH_'+q+' '+body.slice(0,320)}))}
  const modes={fast:3072,auto:4608,deep:6144,ask:3072}
  const history=[...old,...pair('GRAVITY_REQUEST '+long,'GRAVITY_ANSWER '+long),...ack,...ack]
  for(const contextSize of [12288,24576])for(const [mode,max] of Object.entries(modes)){
    const limit=contextSize-max-1000
    for(const forced of [false,true]){
      let n=0
      await runAgent({workspace,mode,prompt:'Why?',history,model:'fixture',contextSize,web:'on',
        webTools:{search:async()=>assert.fail('unexpected search'),read:async()=>assert.fail('unexpected read')},
        signal:new AbortController().signal,infer:async(_,messages)=>{
          const text=messages.map(m=>m.content).join('\n')
          const used=messages.reduce((s,m)=>s+bytes(m.content)+32,0)
          assert.ok(used<=limit,mode+' input exceeds '+limit)
          assert.ok(text.includes('GRAVITY_REQUEST') && text.includes('GRAVITY_ANSWER'))
          assert.ok(text.includes('Why?') && !text.includes('OLD_SHORTCUT_RESPONSE'))
          assert.ok(!text.includes('\ufffd') && text.isWellFormed())
          if(n){
            if(forced || n===2){
              assert.ok(text.includes('Latest tool output:'))
              assert.ok(text.lastIndexOf('Latest tool output:')<text.lastIndexOf('GRAVITY_ANSWER'))
              // A later search may have fit without another compaction.
              const retained=messages.find(m=>m.role==='user'&&m.content.includes('Latest tool output:'))
              assert.ok(retained.content.endsWith('Latest request:\nWhy?'))
            }
            assert.ok(text.includes(n===1?'MATCH_timer':'MATCH_reset'))
          }
          const action=[{search:'timer'},{search:'reset'},{answer:'Done.'}][n++]
          return {text:JSON.stringify(action),stats:forced?{input:limit-5,output:12}:{}}
        }
      })
      assert.equal(n,3)
    }
  }
})
