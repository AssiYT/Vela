import { strict as assert } from 'node:assert'
import test from 'node:test'
import { apps } from '../bench/apps.mjs'

const schema = {
  click:['name'], fill:['name','value'], choose:['name','value'], check:['name'],
  visible:['text'], absent:['text'], enabled:['name'], disabled:['name']
}
const actions = new Set(['click','fill','choose','check'])
const normalize = text => text.trim().replace(/\s+/gu,' ').toLowerCase()

test('five distinct page requests keep the hidden action plans separate',()=>{
  assert.equal(apps.length,5)
  assert.equal(new Set(apps.map(x=>normalize(x.task))).size,apps.length)
  assert.equal(new Set(apps.map(x=>normalize(x.prompt))).size,apps.length)
  assert.deepEqual(JSON.parse(JSON.stringify(apps)),apps)
  for(const app of apps){
    assert.deepEqual(Object.keys(app).sort(),['prompt','steps','task'])
    assert.ok(app.task.trim() && app.prompt.trim())
    assert.ok(Array.isArray(app.steps))
    assert.equal(app.steps[0].op,'visible',app.task)
    assert.ok(app.steps.some(s=>actions.has(s.op)),app.task)
    assert.ok(!actions.has(app.steps.at(-1).op),app.task+' ends with an unchecked action')
  }
})

test('steps use only the supported declarative operations and plain strings',()=>{
  const seen=new Set()
  for(const {task,steps} of apps)for(const step of steps){
    assert.ok(Object.hasOwn(schema,step.op),task)
    assert.deepEqual(Object.keys(step).sort(),['op',...schema[step.op]].sort(),task)
    for(const k of schema[step.op]){
      assert.equal(typeof step[k],'string',task+' '+step.op+' '+k)
      if(k!=='value'||step.op!=='fill'){
        assert.ok(step[k].trim(),task)
        assert.equal(step[k],step[k].trim(),task)
      }
    }
    seen.add(step.op)
  }
  assert.deepEqual([...seen].sort(),Object.keys(schema).sort())
})

test('controls are named in the public request or derived from earlier user input',()=>{
  for(const {task,prompt,steps} of apps){
    const labels=new Set([...prompt.matchAll(/"([^"]+)"/g)].map(m=>normalize(m[1])))
    const entered=new Set()
    const kind=new Map()
    for(const step of steps){
      if(!step.name)continue
      const name=normalize(step.name)
      const dynamic=[...entered].some(v=>name.endsWith(' '+v)&&labels.has(name.slice(0,-v.length-1)))
      assert.ok(labels.has(name)||dynamic,task+' missing label '+name)
      const control=['click','enabled','disabled'].includes(step.op)?'button':step.op
      if(kind.has(name))assert.equal(kind.get(name),control,task+' ambiguous control '+name)
      kind.set(name,control)
      if(step.op==='choose')assert.ok(labels.has(normalize(step.value)),task+' missing option '+step.value)
      if(step.op==='fill'&&step.value.trim())entered.add(normalize(step.value))
    }
  }
})

test('no unchanged page is required to satisfy conflicting observations',()=>{
  for(const {task,steps} of apps){
    const shown=[],hidden=[],buttons=new Map()
    for(const step of steps){
      if(actions.has(step.op)){
        if(step.op==='click')assert.notEqual(buttons.get(normalize(step.name)),'disabled',task)
        shown.length=hidden.length=0
        buttons.clear()
      }else if(step.op==='visible'||step.op==='absent'){
        const text=normalize(step.text)
        if(step.op==='visible')shown.push(text)
        else hidden.push(text)
      }else{
        const name=normalize(step.name)
        if(buttons.has(name))assert.equal(buttons.get(name),step.op,task)
        buttons.set(name,step.op)
      }
      for(const absent of hidden){
        assert.ok(![...shown,...buttons.keys()].some(target=>target.includes(absent)),task+' contradictory text '+absent)
      }
    }
  }
})
