import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import test from 'node:test'
import {apps as original} from '../bench/apps.mjs'
import {apps} from '../bench/apps-more.mjs'

test('additional blank-page tasks match the pre-experiment fixture digest',()=>{
  assert.equal(createHash('sha256').update(JSON.stringify(apps)).digest('hex'),
    '9ed4c9f9cc34a16c7656aac0c19b5627a9fb05d0b17bdefffb027885bbbfd083')
  assert.equal(apps.length,5)
  for(const key of ['task','prompt']){
    const all=[...original,...apps]
    assert.equal(new Set(all.map(row=>row[key])).size,all.length)
  }
})

test('additional app scenarios use the same named actions and observations',()=>{
  const schema={click:['name'],fill:['name','value'],choose:['name','value'],check:['name'],
    enabled:['name'],disabled:['name'],visible:['text'],absent:['text']}
  let actions=0,assertions=0
  for(const {prompt,steps} of apps){
    for(const step of steps){
      assert.ok(Object.hasOwn(schema,step.op))
      assert.deepEqual(Object.keys(step).sort(),['op',...schema[step.op]].sort())
      for(const field of schema[step.op])assert.equal(typeof step[field],'string')
      if(step.name)assert.ok(prompt.includes('"'+step.name+'"'))
      if(step.op==='choose')assert.ok(prompt.includes('"'+step.value+'"'))
      if(['click','fill','choose','check'].includes(step.op))actions++
      else assertions++
    }
  }
  assert.deepEqual([actions,assertions],[67,160])
})
