import test from 'node:test'
import assert from 'node:assert/strict'
import {tasks} from '../bench/explicit.mjs'
import {evaluate} from '../bench/projects.mjs'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
import {inspectRequestExamples} from '../server/request-examples.mjs'

// Keep solutions out of the task catalog. Both checks run in QuickJS.
const reference={
  'cues.js':`export function snap(time,cues,tolerance){
    let best=time,distance=Infinity
    for (const cue of cues){
      const d=Math.abs(cue-time)
      if(d<=tolerance && (d<distance || (d===distance && cue<best))){
        distance=d
        best=cue
      }
    }
    return best
  }`,
  'snippet.js':`export function preview(text,budget){
    let total=0,prefix=''
    for(const c of text){
      const cp=c.codePointAt(0)
      total+=cp<128?1:cp<2048?2:cp<65536?3:4
      if(total+3<=budget)prefix+=c
    }
    return total<=budget?text:budget<3?'':prefix+'…'
  }`,
  'segments.js':`export function widths(weights,pixels){
    const total=weights.reduce((a,b)=>a+b,0)
    if(!total)return weights.slice()
    const result=weights.map(w=>Math.floor(w*pixels/total))
    const remaining=pixels-result.reduce((a,b)=>a+b,0)
    const order=weights.map((w,i)=>({i,rest:w*pixels%total}))
    order.sort((a,b)=>b.rest-a.rest||a.i-b.i)
    for(const {i} of order.slice(0,remaining))result[i]++
    return result
  }`,
  'links.js':`export function resolveLink(base,link){
    const at=link.search(/[?#]/)
    const path=at===-1?link:link.slice(0,at)
    const suffix=link.slice(path.length)
    if (!path) return base+suffix
    const out=path.startsWith('/')?[]:base.split('/').slice(1,-1)
    for(const part of path.split('/')){
      if(part==='..')out.pop()
      else if(part!=='' && part!=='.')out.push(part)
    }
    return '/'+out.join('/')+suffix
  }`,
  'paste.js':`export function cells(row){
    const out=['']
    let quoted=false
    for(let i=0;i<row.length;i++){
      const c=row[i]
      if(c===','&&!quoted)out.push('')
      else if(c!=='"')out[out.length-1]+=c
      else if(quoted && row[i+1]==='"'){out[out.length-1]+=c;i++}
      else quoted=!quoted
    }
    return out
  }`,
  'startup.js':`export function startup(graph,roots){
    const active=new Set(),done=new Set()
    function visit(id){
      if(done.has(id))return true
      if(active.has(id)||!Object.hasOwn(graph,id))return false
      active.add(id)
      if(!graph[id].every(visit))return false
      active.delete(id)
      done.add(id)
      return true
    }
    return roots.every(visit)?[...done]:null
  }`,
  'status.js':`export function status(events){
    let revision=0,state='saved'
    for(const [type,rev] of events){
      if(type==='edit'){revision=rev;state='dirty'}
      else if(rev===revision){
        if(type==='send' && ['dirty','failed'].includes(state))state='saving'
        else if(type==='ok' && state==='saving')state='saved'
        else if(type==='error' && state==='saving')state='failed'
      }
    }
    return [state,revision]
  }`,
  'prefs.js':`export function patch(base,delta){
    const isRecord=v=>v!==null && typeof v==='object' && !Array.isArray(v)
    if(!isRecord(delta))return delta
    const out=isRecord(base)?{...base}:{}
    for(const [key,value] of Object.entries(delta)){
      if(value===null)delete out[key]
      else out[key]=patch(out[key],value)
    }
    return out
  }`
}

// A deliberately overfit patch passes the examples exactly as shown. Its
// first unseen input must still fail behavior grading, even for empty arrays.
function memorized(prompt) {
  const examples=prompt.split('\n').slice(1)
  assert.equal(examples.length,2)
  const name=examples[0].split('(')[0]
  const branches=examples.map(line=>{
    const [args,result]=line.slice(name.length+1).split(') -> ')
    return 'if(key==='+JSON.stringify('['+args+']')+')return '+result
  })
  return 'export function '+name+'(...args){const key=JSON.stringify(args)\n'+branches.join('\n')+'\nreturn {unknown:true}}'
}

test('explicit suite keeps starter, visible examples and hidden checks separate',()=>{
  assert.equal(tasks.length,8)
  assert.equal(new Set(tasks.map(t=>t.task)).size,8)
  assert.equal(new Set(tasks.map(t=>t.prompt)).size,8)
  assert.deepEqual(tasks.flatMap(t=>Object.keys(t.files)).sort(),Object.keys(reference).sort())
})
for(const variant of ['starter','reference','memorized']){
  test('explicit examples and behavior checks grade '+variant+' patches',async()=>{
    const reports=[]
    const rows=await evaluate({tasks,Workspace,check,runAgent:async({workspace,prompt})=>{
      const [path]=workspace.list()
      assert.equal(workspace.list().length,1)
      const candidate=variant==='starter'?workspace.read(path)+'\n// Unchanged behavior\n':
        variant==='reference'?reference[path]:memorized(prompt)
      workspace.stage(path,candidate)
      reports.push(await inspectRequestExamples(prompt,new Map([[path,candidate]])))
    }})
    assert.equal(rows.length,8)
    for(const [i,row] of rows.entries()){
      const report=reports[i]
      assert.equal(report?.ok,variant!=='starter',row.task+' '+(report?.detail||row.detail))
      assert.equal(row.passed,variant==='reference',row.task+' '+row.detail)
      if(variant==='starter'){
        assert.match(report.detail,/^User example mismatch/)
        assert.match(row.detail,/^requested example [12]$/)
      }else{
        assert.match(report.detail,/^2 requested examples passed/)
        if(variant==='reference')assert.equal(row.detail,'8 hidden checks passed')
        else {
          assert.doesNotMatch(row.detail,/^requested example/)
          assert.ok(tasks[i].tests.includes(JSON.stringify(row.detail)),row.task+' '+row.detail)
        }
      }
    }
  })
}
