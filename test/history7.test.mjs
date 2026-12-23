import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {History} from '../server/history.mjs'

function fixture(t){
  const root=fs.mkdtempSync(join(tmpdir(),'vela-history7-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const file=join(root,'history.json')
  const turn={prompt:'Make the button larger',answer:'Done.',tools:[],stats:[]}
  const project={id:'p',root,threads:[{id:'one',turns:[turn]}],pending:[{path:'app.js',before:null,after:'draft'}]}
  const safe={projects:[project]}
  const history=new History(file)
  history.load()
  history.save(safe)
  return {file,history,safe}
}

test('a completed rename never triggers cleanup of an already committed save',t=>{
  const {file,history,safe}=fixture(t)
  const remove=fs.rmSync
  const mock=t.mock.method(fs,'rmSync',(target,...args)=>{
    if(target.endsWith('.tmp')&&!fs.existsSync(target))throw Error('cleanup denied')
    return remove(target,...args)
  })
  const changed={...safe,active:'p'}
  history.save(changed)
  mock.mock.restore()
  assert.deepEqual(new History(file).load(),changed)
  history.save(safe)
  assert.deepEqual(new History(file).load(),safe)
})

test('temporary cleanup failure never masks the original disk error',t=>{
  const {file,history,safe}=fixture(t)
  t.mock.method(fs,'renameSync',()=>{throw Error('disk write denied')})
  const remove=fs.rmSync
  t.mock.method(fs,'rmSync',(target,...args)=>{
    if(target.endsWith('.tmp'))throw Error('cleanup denied')
    return remove(target,...args)
  })
  assert.throws(()=>history.save({...safe,active:'p'}),/disk write denied/)
  assert.deepEqual(new History(file).load(),safe)
})

test('malformed nested history records cannot displace a usable backup',t=>{
  const {file,safe}=fixture(t)
  for(const damage of [
    p=>p.threads[0].turns.push(null),
    p=>p.threads[0].turns[0].tools.push(null),
    p=>p.threads[0].turns[0].stats.push(null),
    p=>p.threads[0].turns[0].answer={},
    p=>p.pending[0].after=null
  ]){
    const unsafe=structuredClone(safe)
    damage(unsafe.projects[0])
    const bytes=JSON.stringify(unsafe)
    fs.writeFileSync(file,bytes)
    const recovered=new History(file)
    assert.deepEqual(recovered.load(),safe)
    assert.match(recovered.recovery,/backup/)
    assert.throws(()=>recovered.save(unsafe),/incomplete/)
    assert.equal(fs.readFileSync(file,'utf8'),bytes)
  }
})

test('older text-only turns receive missing metadata in memory',t=>{
  const {file,safe}=fixture(t)
  const older=structuredClone(safe)
  const turn=older.projects[0].threads[0].turns[0]
  delete turn.stats
  delete turn.tools
  const bytes=JSON.stringify(older)
  fs.writeFileSync(file,bytes)
  const history=new History(file)
  assert.deepEqual(history.load(),safe)
  assert.equal(history.recovery,'')
  assert.equal(fs.readFileSync(file,'utf8'),bytes)
})
