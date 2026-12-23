// Offline replay of synthetic drafts. Test files and draft code stay inside QuickJS WASM.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {getQuickJS,shouldInterruptAfterDeadline} from 'quickjs-emscripten'
import {runLocalExamples} from '../../server/request-examples.mjs'

const harness=`
const jobs=[]
function test(label,fn){jobs.push(fn)}
function equal(a,b){
  if(Object.is(a,b))return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]))
}
function expect(a){return {toEqual(b){if(!equal(a,b))throw Error('wrong value')}}}
`
const engine=await getQuickJS()
function runClass(task,source,tests){
  const vm=engine.newContext()
  try{
    vm.runtime.setMemoryLimit(72*1024*1024)
    vm.runtime.setMaxStackSize(512*1024)
    vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now()+500))
    vm.runtime.setModuleLoader(name=>{
      if(name!==task.name+'.js')throw Error('Unavailable import')
      return source
    })
    const code=harness+tests.replace('../','./')+'\nexport const count=jobs.reduce((n,fn)=>{try{fn();return n+1}catch{return n}},0)'
    const result=vm.evalCode(code,'spec.js',{type:'module'})
    if(result.error){result.error.dispose();return 0}
    return result.value.consume(h=>vm.getProp(h,'count').consume(v=>vm.getNumber(v)))
  }finally{vm.dispose()}
}
async function runScreen(task,source){
  const {path,file,files,examples}=task
  const inspect=p=>p===path?source:Object.hasOwn(files,p)?files[p]:undefined
  const results=[]
  for(const request of examples){
    const result=await runLocalExamples({inspect},{file,request},new AbortController().signal)
    results.push(!!result.ok)
  }
  return [results.slice(0,5).filter(Boolean).length,results.slice(5).filter(Boolean).length]
}
for(const kind of ['classes','screens','helpers']){
  const {tasks,trials}=JSON.parse(readFileSync(new URL(kind+'.json',import.meta.url)))
  const classes=kind==='classes'
  assert.equal(tasks.length,classes?23:16)
  assert.equal(trials.length,classes?8:4)
  if(kind==='helpers'){
    const pairs=trials.map(({version,seed,index})=>[version,seed,index].join(' ')).sort()
    assert.deepEqual(pairs,['0.5.14 386 empty','0.5.14 917 index','0.5.15 386 empty','0.5.15 917 index'])
  }
  for(const task of tasks){
    if(classes){
      assert.equal(runClass(task,task.reference,task.visible),6)
      assert.equal(runClass(task,task.reference,task.held),6)
    }else{
      assert.deepEqual(task.prompt.split('\n').slice(1),task.examples.slice(0,5))
      assert.deepEqual(await runScreen(task,task.reference),[5,7])
      const [seen,hidden]=await runScreen(task,task.files[task.path])
      assert.ok(seen<5&&hidden<7)
    }
  }
  for(const trial of trials){
    const {version,seed,index,rows}=trial
    assert.deepEqual(rows.map(r=>r.name),tasks.map(t=>t.name))
    let repaired=0,ms=0
    for(const [i,t] of tasks.entries()){
      const r=rows[i],single=r.stage.length===1&&r.stage[0][0]===(classes?t.file:t.path)
      const source=single?r.stage[0][1]:null
      let ok
      if(classes){
        const visible=single?runClass(t,source,t.visible):0
        const held=single?runClass(t,source,t.held):0
        assert.deepEqual([visible===6,held===6,held],[r.visible,r.hidden,r.passed],r.name)
        ok=visible===6&&held===6
      }else{
        const pair=single?await runScreen(t,source):[0,0]
        assert.deepEqual(pair,[r.shown,r.held],r.name)
        ok=pair[0]===5&&pair[1]===7
      }
      assert.equal(ok,r.ok)
      repaired+=Number(ok)
      ms+=r.ms
    }
    console.log(kind,version,seed,index,repaired+'/'+rows.length,ms+' ms recorded')
  }
}

// The public transfer ledger contains scores and digests only. Check
// pairing and recompute totals without claiming to rerun external code.
const ledger=JSON.parse(readFileSync(new URL('transfer.json',import.meta.url)))
const catalog=ledger.tasks
assert.equal(catalog.length,50)
assert.equal(new Set(catalog.map(t=>t.id)).size,50)
assert.equal(catalog.filter(t=>t.failedUnseen).length,39)
assert.equal(catalog.filter(t=>t.explicit).length,40)
assert.equal(ledger.runs.length,4)
for(const [seed,index] of [[269,'empty'],[438,'index']]){
  const pair=['0.5.14','0.5.15'].map(version=>{
    const run=ledger.runs.find(t=>t.version===version&&t.seed===seed&&t.index===index)
    assert.equal(run.results.length,catalog.length)
    let ms=0
    const solved=run.results.map((r,i)=>{
      const t=catalog[i]
      assert.match(r.draft,/^[0-9a-f]{64}$/)
      assert.ok(Number.isInteger(r.ms)&&r.ms>=0&&r.shown>=0&&r.shown<=t.shown&&r.held>=0&&r.held<=t.held)
      ms+=r.ms
      return r.leaf&&r.shown===t.shown&&r.held===t.held
    })
    const count=group=>solved.filter((ok,i)=>ok&&catalog[i][group]).length
    console.log('Recorded transfer scores',version,index,seed,solved.filter(Boolean).length+'/50',
      'explicit',count('explicit')+'/40','failed unseen',count('failedUnseen')+'/39',ms+' ms')
    return solved
  })
  console.log('Gains',pair[1].filter((ok,i)=>ok&&!pair[0][i]).length,
    'losses',pair[0].filter((ok,i)=>ok&&!pair[1][i]).length)
}
