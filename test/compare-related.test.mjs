import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {compareRelated} from '../server/compare-related.mjs'

const page={thread:'ui',tool:'click',label:'Continue',check:{steps:[
  {op:'click',name:'Continue'},{op:'visible',text:'Finished'}
]}}
const example=(file,n,linked=false)=>({
  thread:'math',tool:String(n),label:file,check:{file,explicit:true,linked,request:'sum(2,3) → '+n}
})
const plus='export function sum(a,b){return a+b}'
const minus='export function sum(a,b){return a-b}'
const pass={count:2},fail={count:1,reason:'not-visible'}

function fixture(t){
  const root=fs.mkdtempSync(join(tmpdir(),'vela-compare-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const put=(p,s)=>fs.writeFileSync(join(root,p),s)
  put('index.html','<button>Continue</button>')
  put('app.js','// disk')
  const w=new Workspace(root),ctl=new AbortController()
  const run=(selected,tryPage,validate=()=>{})=>compareRelated(w,selected,tryPage,ctl.signal,validate)
  return {root,put,w,ctl,run}
}

test('one click compares identical saved assertions against both versions of a linked function',async t=>{
  const {w,put,run}=fixture(t)
  put('caller.js','import {sum as calculate} from "./math.js"; export function sum(x,y){return calculate(x,y)}')
  put('math.js',plus)
  w.stage('math.js',minus)
  const pending=w.exportPending()
  const selected=[5,6,-1].map(n=>example('caller.js',n,true))
  const rows=await run(selected)
  assert.deepEqual(rows.map(({state})=>state),['regression','existing','passed'])
  assert.deepEqual(rows.map(({thread,tool,label})=>({thread,tool,label})),selected.map(({check,...ref})=>ref))
  assert.deepEqual(w.exportPending(),pending)
  assert.equal(w.readOriginal('math.js'),plus)
  assert.equal(w.inspect('math.js'),minus)
})

test('a fresh file has no disk baseline and unsupported or missing checks cannot report a regression',async t=>{
  const {w,put,run}=fixture(t)
  w.stage('new.js',minus)
  put('old.js','not valid javascript')
  w.stage('old.js',minus)
  const rows=await run([example('new.js',5),example('old.js',5),{...page,check:undefined}])
  assert.deepEqual(rows.map(r=>r.state),['unavailable','unavailable','unavailable'])
  await assert.rejects(run(Array(4).fill(page)),/three/)
})

test('only a measured draft failure launches the two disk checks, without newly staged files',async t=>{
  const {w,run}=fixture(t)
  w.stage('app.js','// draft')
  w.stage('extra.js','// new')
  for(const [result,state] of [[pass,'passed'],[undefined,'unavailable'],[fail,'regression']]){
    const calls=[]
    const rows=await run([page],async(files,steps,signal,{width})=>{
      calls.push([width,files['app.js'],files['extra.js']])
      return files['app.js']==='// disk'?pass:result
    })
    assert.equal(rows[0].state,state)
    const widths=[390,1040]
    assert.deepEqual(calls,[
      ...widths.map(n=>[n,'// draft','// new']),
      ...(result===fail?widths.map(n=>[n,'// disk',undefined]):[])
    ])
  }
})

test('a later check cannot hide a same-text replacement of an earlier dependency',async t=>{
  const {root,put,run}=fixture(t)
  put('math.js',plus)
  let changed=false
  await assert.rejects(run([example('math.js',5),page],async()=>{
    if(!changed){
      changed=true
      fs.renameSync(join(root,'math.js'),join(root,'backup.txt'))
      put('math.js',plus)
    }
    return pass
  }),/changed/i)
  assert.ok(changed)
})

test('edits, newly occupied paths, cancellation and switched projects invalidate pending comparisons',async t=>{
  for(const kind of ['draft','disk','stop','switch']){
    const {w,put,ctl,run}=fixture(t)
    w.stage('new.md','new')
    let active=true
    const gate=()=>{if(!active)throw Error('Project switched')}
    await assert.rejects(run([page],async(files,steps,signal,{width})=>{
      if(width===390){
        if(kind==='draft')w.stage('notes.md','unrelated')
        if(kind==='disk')put('new.md','external')
        if(kind==='stop')ctl.abort(Error('Cancelled'))
        if(kind==='switch')active=false
      }
      return pass
    },gate),kind==='stop'?/Cancelled/:kind==='switch'?/switched/:/changed/i)
  }
})
