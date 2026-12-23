import {test} from 'node:test'
import assert from 'node:assert/strict'
import {creationPlan,planDeliverable,notebookIssue,previewFormat} from '../server/deliverable.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'
import {gameAction} from '../server/games/spec.js'
import {mentionedPaths} from '../server/workspace.mjs'

const prompt='Simulate a pendulum in a Jupyter notebook'
const planned=creationPlan(prompt,new Set())
const edit=()=>({path:'motion.ipynb',cells:[{markdown:'Period in seconds at small angles'},{code:'import math\ng = 9.81\nT = lambda l: 2 * math.pi * math.sqrt(l/g)\nassert abs(T(4)/T(1)-2)<1e-10\nprint(T(1))'}]})
test('new notebooks preserve code and omit unobserved results',()=>{
  assert.equal(planned.kind,'notebook')
  assert.equal(creationPlan('Analyze sales.csv and plot trends',new Set(['sales.csv'])).kind,'notebook')
  assert.equal(creationPlan(prompt,new Set(['existing.py'])),undefined)
  const obj={edits:[edit()]}
  planDeliverable(obj,planned,new Set())
  const n=JSON.parse(obj.edits[0].content)
  assert.equal(notebookIssue(obj.edits[0].content,{fresh:true}),undefined)
  assert.equal(n.cells[1].source,edit().cells[1].code)
  assert.deepEqual(n.cells[1].outputs,[])
  assert(mentionedPaths('Read motion.ipynb').has('motion.ipynb'))
  for(const broken of [{},null,{...n,cells:[n.cells[1],n.cells[1]]},{...n,cells:[{...n.cells[1],execution_count:12}]},{...n,cells:[{...n.cells[1],source:' # TODO'}]}])
    assert.ok(notebookIssue(JSON.stringify(broken),{fresh:true}))
  assert.throws(()=>planDeliverable({edits:[edit()]},planned,new Set(['motion.ipynb'])))
  assert.throws(()=>planDeliverable({edits:[{...edit(),find:'x'}]},planned,new Set()))
})
test('a wrong web draft gets corrected before it reaches the workspace',async()=>{
  const files={},events=[]
  const workspace={list:()=>Object.keys(files),read:p=>files[p],changes:()=>Object.entries(files).map(([path,after])=>({path,after,before:null})),
    stageBatch:rows=>{for(const r of rows)files[r.path]=r.content}}
  let calls=0
  await runAgent({workspace,prompt,model:'test',check,emit:e=>events.push(e),
    infer:async(_model,messages)=>{
      assert.match(messages[0].content,/Jupyter notebook/)
      if(++calls===2)assert.match(messages.at(-1).content,/Expected a .ipynb/)
      return {text:JSON.stringify({edits:[calls===1?{path:'index.html',content:'wrong'}:edit()],summary:'Draft ready.'})}
    }})
  assert.equal(calls,2)
  assert.deepEqual(Object.keys(files),['motion.ipynb'])
  assert(events.some(e=>/Cells were not executed/.test(e.detail)))
})
test('a script request cannot silently stage only a webpage',()=>{
  const plan=creationPlan('Write a Python script that plots a trajectory',new Set())
  const edits=[{path:'index.html',content:'<p>Wrong</p>'}]
  assert.throws(()=>planDeliverable({edits},plan,new Set()),/Expected Python/)
  edits.push({path:'plot.py',content:'print(1)'})
  assert.doesNotThrow(()=>planDeliverable({edits},plan,new Set()))
})
test('preview exports follow successful build requests only',()=>{
  const browser={prompt:'Make a web app',touched:['index.html']}
  const desktop={prompt:'Make a desktop app',touched:['index.html']}
  assert.equal(previewFormat([browser,desktop]),'windows')
  for(const extra of [{undone:true},{sample:true},{error:'no'},{route:'chat'},{touched:[]}]){
    assert.equal(previewFormat([browser,{...desktop,...extra}]),'browser')
  }
  assert.equal(previewFormat([]),'windows')
  assert.equal(gameAction('Create a 3D racing game in Python','auto'),undefined)
})
