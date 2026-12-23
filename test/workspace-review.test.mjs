import {test} from 'node:test'
import assert from 'node:assert/strict'
import {workspaceTopic} from '../server/chat.mjs'
import {bytes} from '../server/context.mjs'

const pair=(user,answer,flags={})=>[{role:'user',content:user,...flags},{role:'assistant',content:answer}]
const old=pair('Style the invitation.','Updated typography.',{changed:true})
const edit=pair('Rename the button.','Changed its label.',{changed:true})
const undo=pair('Undo that.','The user undid this edit. Use current files.',{changed:true})
const general=pair('Explain gravity.','Gravity affects motion.')
const thanks=pair('Thanks!','You are welcome.')
const review=pair('What have you changed?','I changed the button label.')
const boundary=pair('Earlier request.','Do not carry.',{boundary:true,changed:true})
const text=items=>items.map(m=>m.content)
const topic=(prompt,history)=>text(workspaceTopic(prompt,history,10000))

test('a change review after a subject switch selects only the most recent edit or undo',()=>{
  for(const prompt of ['What have you changed?', 'What are the changes?', 'Why did you change this file?',
    'No, I meant the changes.', 'Why did you remove those changes?']){
    for(const last of [edit,undo]){
      assert.deepEqual(topic(prompt,[...old,...last,...general,...thanks]),text(last))
    }
  }
})

test('a follow-up to a review retains its edit without redirecting ordinary clarifications',()=>{
  const history=[...old,...edit,...general]
  for(const q of ['Why?', 'How so?', 'Explain that more simply.']){
    assert.deepEqual(topic(q,[...history,...review,...thanks]),text([...edit,...review]))
    assert.deepEqual(topic(q,[...history,...thanks]),text(general))
  }
  assert.deepEqual(topic('Why did you do that?',history),text(general))
  assert.deepEqual(topic('Why?',[...history,...review,...general]),text(general))
})

test('review selection respects boundaries, missing evidence and the twelve-exchange window',()=>{
  for(const history of [[...edit,...boundary,...general],general,[...edit,...Array(12).fill(general).flat()]]){
    assert.deepEqual(topic('What have you changed?',history),[])
  }
  assert.deepEqual(topic('Why?',[...edit,...boundary,...general,...review]),text(review))
  assert.deepEqual(topic('What have you changed?',[...boundary,...edit,...Array(11).fill(general).flat()]),text(edit))
})

test('a review chain stays within byte limits and strips internal flags',()=>{
  const large=pair('Request '+'🌱'.repeat(500),'Answer '+'漢'.repeat(900),{changed:true})
  const history=[...large,...general,...review]
  assert.deepEqual(workspaceTopic('Why?',history,100),[])
  const selected=workspaceTopic('Why?',history,6000)
  assert.equal(selected.length,4)
  assert.ok(selected.every(m=>m.content.isWellFormed()&&Object.keys(m).length===2))
  assert.ok(selected.reduce((n,m)=>n+bytes(m.content)+12,0)<=1000)
})
