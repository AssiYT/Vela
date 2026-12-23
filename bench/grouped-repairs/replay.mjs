// Recheck the archived drafts with Vela's isolated function checker. No model or network.
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {runLocalExamples} from '../../server/request-examples.mjs'
import {testExamples} from '../../server/test-examples.mjs'

const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'))
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const cases=read('cases.json')
const {runs,fixture,checks}=read('trials.json')
assert.equal(sha(cases.map(c=>c.task)),fixture)
assert.equal(sha(cases.map(c=>c.check)),checks)
assert.equal(cases.length,24)

const cache=new Map()
async function verify(c,src){
  if(typeof src!=='string')return [false,false,0]
  const key=sha([c.name,src])
  if(cache.has(key))return cache.get(key)
  const signal=new AbortController().signal
  const run=async request=>{
    const report=await runLocalExamples({inspect:path=>{assert.equal(path,c.file);return src}},
      {request,file:c.file},signal)
    return report?.ok===true
  }
  const lines=c.visible.split('\n'),held=c.hiddenRequest.split('\n')
  assert.equal(lines.length,12)
  assert.equal(held.length,6)
  const visible=(await run(lines.slice(0,6).join('\n')))&&(await run(lines.slice(6).join('\n')))
  const hidden=await run(c.hiddenRequest)
  let count=hidden?6:0
  if(!hidden)for(const line of held)if(await run(line))count++
  const result=[visible,hidden,count]
  cache.set(key,result)
  return result
}

for(const {check,task,test} of cases){
  assert.equal(task.name,check.name)
  assert.equal(task.file,check.file)
  const blocks=testExamples(task.path,test,p=>p===task.file)
  assert.equal(blocks.map(b=>b.prompt.slice(b.prompt.indexOf('\n')+1)).join('\n'),check.visible)
  assert.deepEqual(await verify(check,check.reference),[true,true,6])
  const [visible,hidden]=await verify(check,check.broken)
  assert.equal(visible||hidden,false)
}

const totals=new Map(),seen=new Set()
for(const {build,seed,index,rows} of runs){
  const key=build+' '+index
  assert.ok(['empty','index'].includes(index))
  assert.ok([633,942].includes(seed))
  assert.ok(['0.5.12','0.5.13'].includes(build))
  assert.ok(!seen.has(key+seed))
  seen.add(key+seed)
  const t=totals.get(key)??{solved:0,visible:0,held:0,staged:0,ms:0,calls:0,input:0,output:0}
  totals.set(key,t)
  assert.equal(rows.length,cases.length)
  for(const [i,row] of rows.entries()){
    const {check:c}=cases[i]
    assert.equal(row.name,c.name)
    const single=row.changes.length===1&&row.changes[0][0]===c.file
    const [visible,hidden,passed]=await verify(c,single?row.changes[0][1]:null)
    assert.deepEqual([visible,hidden,passed],row.grade,[key,seed,c.name].join('/'))
    t.solved+=Number(visible&&hidden)
    t.visible+=Number(visible)
    t.held+=passed
    t.staged+=Number(single)
    for(const k of ['ms','input','output','calls']){
      assert.ok(Number.isInteger(row[k])&&row[k]>=0)
      t[k]+=row[k]
    }
  }
}
assert.equal(seen.size,8)
console.table(Object.fromEntries(totals))
console.log('Verified 24 controls, 24 broken originals and 192 attempts. Times and tokens are from the recorded runs.')
