// Offline regression cases for the agent's treatment of a failed example and its repair.
// Run from the workspace with node --test test/recheck.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

import {runAgent} from '../server/agent.mjs'
const path='calc.js', prompt='Fix calc.js.\nsum(2,3) -> 5\nsum(0,0) -> 0'
const wrong='export const sum = (a,b) => a-b'
async function repair(next, question=prompt, initial=wrong) {
  const files=new Map([[path,'export const sum = (a,b) => 0']]), staged=new Map()
  const workspace={
    list:()=>[...new Set([...files.keys(),...staged.keys()])],
    read:p=>staged.get(p)??files.get(p)??null,
    changes:()=>[...staged].filter(([p,v])=>v!==files.get(p)).map(([path,after])=>({path,after,before:files.get(path)??null})),
    stageBatch:items=>items.forEach(({path,content})=>staged.set(path,content))
  }
  const events=[], responses=[{edits:[{path,content:initial}],summary:'Draft.'},next]
  const result=await runAgent({
    workspace,model:'test',prompt:question,web:'off',emit:e=>events.push(e),
    check:async()=>({ok:true,checked:1,detail:'Static checks passed.'}),
    infer:async(_model,_messages,opts)=>{
      if(!responses.length) throw Error('unexpected additional inference')
      const text=JSON.stringify(responses.shift())
      opts.delta(text)
      return {text,stats:{ms:5}}
    }
  })
  return {result,staged, examples:events.filter(e=>e.name==='Examples').map(e=>e.status)}
}

for(const [description,edit] of [
  ['an unrelated module', {path:'widgets.js',content:'export const widget=()=>1'}],
  ['a second export', {path,content:wrong+';export const another = 2'}],
  ['an unavailable runtime API', {path,content:'export const sum = (a,b) => window.sum(a,b)'}],
  ['a missing return', {path,content:'export const sum=(a,b)=>{a+b}'}],
  ['a comment mentioning imports', {path,content:'// No import needed\n'+wrong}]
]){
  test('a previously failed example is not silently cleared by '+description,async()=>{
    const {result,examples}=await repair({edits:[edit],summary:'Fixed.'})
    assert.deepEqual(examples.slice(0,2),['running','error'])
    assert.notEqual(result,'Fixed.')
    assert.match(result,/mismatch|verif|re-?check|example|attention/i)
  })
}

test('a successful recheck clears the previous failure', async()=>{
  const {result,examples}=await repair({edits:[{path,content:'export const sum=(a,b)=>a+b'}],summary:'Fixed.'})
  assert.deepEqual(examples,['running','error','running','done'])
  assert.equal(result,'Fixed.')
})

test('an answer alone never clears a known mismatch',async()=>{
  const {result,examples}=await repair({answer:'Fixed.'})
  assert.deepEqual(examples,['running','error'])
  assert.match(result,/mismatch/)
})

