import test from 'node:test'
import assert from 'node:assert/strict'
import {relatedChecks} from '../server/related-checks.mjs'
import {resolveCheck} from '../server/protected-checks.mjs'

const file='src/prices.js',helper='src/rates.js'
const names=[file,helper,'index.html','app.js']
const fn=(id,time,text='price(2) → 10',extra={})=>({
  time,mode:'auto',localCheck:true,prompt:'Try: '+file+'\n'+text,
  tools:[{id,status:'done',name:'Examples',examplePath:file,...extra}]
})
const page=(id,time,expect='Page 2',entry)=>({
  time,mode:'auto',localCheck:true,prompt:'Try: click "Next" → see "'+expect+'"',
  tools:[{id,status:'done',name:'Try app',trial:{entry,paths:entry?[entry,helper]:['index.html','app.js'],
    steps:[['click','Next'],['visible',expect]]}}]
})
function repair(turn){
  const action=turn.tools[0].name==='Examples'?'these function examples':'this check on the current page'
  return {...turn,localCheck:false,prompt:'Fix '+action+'.\n'+turn.prompt}
}
const project=(...threads)=>({threads:threads.map((turns,i)=>({id:'chat'+i,turns}))})
const ids=(p,path=file,files=names)=>relatedChecks(p,[{path}],files).map(r=>r.tool)

test('newest explicit successes win across threads by turn time, not fork order',()=>{
  const old=fn('old',1),newer=repair(fn('current',2,'price(2) → 12'))
  const other=fn('other',3,'price(1) → 5')
  const p=project([old],[newer,other],[old,{...other}])
  const before=structuredClone(p)
  assert.deepEqual(ids(p),['other','current'])
  for(const item of relatedChecks(p,[file],names)){
    assert.deepEqual(item.check,resolveCheck(p,item))
    assert.ok(item.label.includes('price('))
  }
  assert.deepEqual(p,before)
  p.threads.push({id:'tie',turns:[fn('tie',2,'price(2) → 11')]})
  assert.deepEqual(ids(p),['other'])
})

test('never replay samples, failed checks, undone repairs, stale tools or model-generated examples',()=>{
  const bad=fn('failed',4,'price(2) → 4',{status:'error'})
  const p=project([fn('ok',1),{...fn('sample',2),sample:true},{...fn('error',3),error:true},
    bad,{...repair(fn('undone',5)),undone:true},{...fn('automatic',6),localCheck:false},
    fn('stale',7,'price(2) → 7',{examplePath:helper}),{...page('suggested',8),localCheck:false}])
  assert.deepEqual(ids(p),['ok'])
  assert.deepEqual(ids(p,'app.js'),[])
  assert.deepEqual(ids(p,helper),[])
  assert.deepEqual(ids({...p,memory:false}),[])
  assert.deepEqual(relatedChecks(p,[],names),[])
})

test('a linked helper must really overlap, and a newer unlinked Try supersedes the older input',()=>{
  const linked=fn('caller',2,'price(2) → 10',{exampleFiles:[file,helper]})
  const p=project([linked])
  assert.deepEqual(ids(p,helper),['caller'])
  assert.deepEqual(ids(p,'rates.js'),[])
  assert.deepEqual(ids(p,helper,[helper]),[])
  p.threads.push({id:'new',turns:[fn('new',4,'price(2) → 33')]})
  assert.deepEqual(ids(p,helper),[])
  assert.deepEqual(ids(p),['new'])
})

test('page checks need the same current entry and matching paths, with no automatic trials',()=>{
  const p=project([page('before',1),repair(page('after',3,'Page 3'))],
    [page('component',2,'Page 2','src/App.tsx')])
  assert.deepEqual(ids(p,'app.js'),['after'])
  assert.deepEqual(ids(p,helper),[])
  assert.deepEqual(ids(p,helper,['src/App.tsx',helper]),['component'])
  assert.deepEqual(ids(p,helper,['src/App.tsx','src/main.tsx',helper]),[])
  assert.deepEqual(ids(p,file),[])
})

test('protected duplicates and superseded batches are excluded, and selection is capped at three',()=>{
  const turns=Array.from({length:6},(_,i)=>fn('r'+i,i,'price('+i+') → 5'))
  const p=project(turns,[fn('copy',9,'price(5) → 5'),fn('batch',1,'price(1) → 5\nprice(2) → 7')])
  p.protectedChecks=[{thread:'chat0',tool:'r5',file}]
  assert.deepEqual(ids(p),['r4','r3','r2'])
  assert.deepEqual(ids(project([fn('batch',1,'price(1) → 5\nprice(2) → 7'),fn('now',2)])),['now'])
})

test('the current repair is already checked, including forks and conflicting older expectations',()=>{
  const current=repair(fn('current',7,'price(2) → 12'))
  const p=project([structuredClone(current)],[fn('prior',1),current],[fn('other',7,'price(3) → 8')])
  p.lastEdit={thread:'chat1',time:7}
  assert.deepEqual(ids(p),['other'])
  delete p.lastEdit // A manual edit invalidates the previous verification.
  assert.deepEqual(ids(p),['current','other'])
})

test('a current page repair reserves its walkthrough even after a later chat reply',()=>{
  const p=project([page('prior',1),repair(page('now',2,'Page 3')),{time:3,prompt:'Explain this.',tools:[]}])
  p.lastEdit={thread:'chat0',time:2}
  assert.deepEqual(ids(p,'app.js'),[])
  p.lastEdit={thread:'chat0',time:3}
  assert.deepEqual(ids(p,'app.js'),['now'])
})
