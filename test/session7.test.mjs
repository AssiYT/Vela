import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {Workspace} from '../server/workspace.mjs'

async function fixture(t){
  const dir=fs.mkdtempSync(join(tmpdir(),'vela-session-'))
  const env={VELA_DATA:dir,VELA_PROJECTS:join(dir,'projects'),VELA_EMBEDDED:'1',
    VELA_LLAMA:join(dir,'no-engine'),VELA_MODELS:join(dir,'empty'),VELA_TUNED_BINARY:'',VELA_FLYX_BINARY:'',
    VELA_BASE_URL:'http://127.0.0.1:99/v1',VELA_MODEL:'fixture',VELA_API_KEY:''}
  const prior={...process.env}
  Object.assign(process.env,env)
  let server
  t.mock.method(globalThis,'fetch',async()=>assert.fail('Unexpected network request'))
  t.after(async()=>{
    await server?.shutdown()
    for(const k of Object.keys(env))if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k]
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})
  })
  const projects=['new','legacy','intact','interrupted'].map(id=>{
    const root=join(dir,id)
    fs.mkdirSync(root)
    const project={id,root,memory:false}
    if(id==='new')return project
    if(id==='legacy')return {...project,undo:{version:0}}
    const w=new Workspace(root)
    for(const file of ['a.js','b.js']){
      fs.writeFileSync(join(root,file),'before')
      w.stage(file,'after')
    }
    w.apply()
    // Simulate exit between the two replacements during disk undo.
    if(id==='interrupted')fs.writeFileSync(join(root,'b.js'),'before')
    return {...project,undo:w.exportUndo()}
  })
  fs.writeFileSync(join(dir,'history.json'),JSON.stringify({projects,active:'interrupted'}))
  server=await import('../server/index.mjs?session='+encodeURIComponent(dir))
  return server.action
}

test('a failed project switch stays cancelled through the next edit and save',async t=>{
  const action=await fixture(t)
  const before=await action('state',{})
  const file=join(process.env.VELA_DATA,'history.json')
  const root=join(process.env.VELA_PROJECTS,'Created')
  const rename=fs.renameSync
  const fault=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file)throw Error('Profile locked')
    return rename(from,to)
  })
  for(const [op,data] of [['select',{id:'intact'}],['new',{name:'Created'}],['open',{root}]]){
    await assert.rejects(action(op,data),/Profile locked/)
    const state=await action('state',{})
    assert.equal(state.id,before.id)
    assert.deepEqual(state.projects,before.projects)
  }
  fault.mock.restore()
  const request={id:before.id,revision:before.revision,path:'a.js'}
  const {version}=await action('read',{...request,editor:true})
  await action('stage',{...request,expectedVersion:version,content:'my edit'})
  const saved=JSON.parse(fs.readFileSync(file,'utf8'))
  assert.equal(saved.active,before.id)
  assert.equal(saved.projects.length,before.projects.length)
  assert.ok(fs.statSync(root).isDirectory())
  assert.equal((await action('open',{root})).root,root)
})

test('a stale disk undo warns only in the affected project and leaves both files untouched',async t=>{
  const action=await fixture(t)
  const s=await action('state',{})
  assert.equal(s.undo,false)
  assert.match(s.recovery,/undo/i)
  assert.equal(fs.readFileSync(join(s.root,'a.js'),'utf8'),'after')
  assert.equal(fs.readFileSync(join(s.root,'b.js'),'utf8'),'before')
  for(const id of ['new','legacy','intact']){
    const other=await action('state',{id})
    assert.equal(other.recovery,'')
    assert.equal(other.undo,id==='intact')
  }
  const staged=await action('stage',{id:s.id,revision:s.revision,path:'a.js',content:'new draft'})
  const applied=await action('apply',{id:s.id,revision:staged.revision})
  assert.equal(applied.undo,true)
  assert.equal(applied.recovery,'')
})

test('a late Stop from a different request cannot interrupt the current reply',async t=>{
  const action=await fixture(t)
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  globalThis.fetch.mock.mockImplementation(async(url,{signal})=>{
    entered.resolve(signal)
    await release.promise
    signal.throwIfAborted()
    throw Error('Expected request cancellation')
  })
  const data={id:'new',revision:0,runId:'current',model:'api:fixture',prompt:'Hello',mode:'chat',web:'off'}
  const events=[]
  const res=Object.assign(new EventEmitter(),{writeHead(){},write(line){events.push(JSON.parse(line))},end(){this.writableEnded=true}})
  const pending=action('run',data,res)
  try{
    const signal=await Promise.race([entered.promise,pending.then(()=>assert.fail('Reply exited before inference'))])
    await assert.rejects(action('run',{...data,runId:'other'},res),/Stop the current request/)
    for(const stale of [{runId:'other'},{}]){
      await action('stop',stale)
      assert.equal(signal.aborted,false)
    }
    await action('stop',{runId:data.runId})
    assert.equal(signal.aborted,true)
  }finally{release.resolve();await pending}
  assert.equal(events.at(-1).state.busy,false)
  assert.equal(events.at(-1).state.threads[0].turns.length,1)
  assert.match(events.at(-1).state.threads[0].turns[0].answer,/Stopped/)
})

test('Stop during the final check of an unfinished edit preserves the original draft',async t=>{
  const action=await fixture(t)
  const draft=await action('stage',{id:'new',revision:0,path:'notes.txt',content:'manual text'})
  const replies=[{edits:[{path:'new.js',content:'export const n = 1'}],more:true},{answer:'Done.'}]
  globalThis.fetch.mock.mockImplementation(async()=>{
    const chunk={choices:[{delta:{content:JSON.stringify(replies.shift())},finish_reason:'stop'}]}
    return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n')
  })
  const runId='unfinished'
  let stopped=false
  const res=Object.assign(new EventEmitter(),{writeHead(){},end(){this.writableEnded=true},write(line){
    const event=JSON.parse(line)
    if(event.name==='Check'&&event.status==='done'){stopped=true;void action('stop',{runId})}
  }})
  await action('run',{id:'new',revision:draft.revision,runId,model:'api:fixture',prompt:'Create new.js',mode:'auto',web:'off'},res)
  assert.ok(stopped)
  const after=await action('state',{id:'new'})
  assert.deepEqual(after.changes,draft.changes)
  assert.match(after.threads[0].turns[0].answer,/Stopped/)
})

test('disconnecting before the stream opens cannot run the prompt or commit a turn',async t=>{
  const action=await fixture(t)
  const res=Object.assign(new EventEmitter(),{
    writeHead(){this.destroyed=true;this.emit('close')},write(){},end(){}
  })
  await assert.rejects(action('run',{id:'new',revision:0,model:'api:fixture',prompt:'Hello',mode:'chat',web:'off'},res),/Receiver closed/)
  assert.equal(globalThis.fetch.mock.callCount(),0)
  const state=await action('state',{id:'new'})
  assert.equal(state.busy,false)
  assert.equal(state.revision,0)
  assert.deepEqual(state.threads,[])
})

test('failure writing headers or the first message leaves the session ready to retry',async t=>{
  const action=await fixture(t)
  for(const fail of ['write','writeHead']){
    const res=Object.assign(new EventEmitter(),{writeHead(){},write(){},[fail](){throw Error('Receiver closed')}})
    await assert.rejects(action('run',{id:'new',revision:0,model:'api:fixture',prompt:'Hello',mode:'chat',web:'off'},res),/Receiver closed/)
    const state=await action('state',{id:'new'})
    assert.equal(state.busy,false)
    assert.equal(state.revision,0)
    assert.deepEqual(state.threads,[])
  }
  assert.equal((await action('stage',{id:'new',revision:0,path:'new.js',content:'draft'})).changes.length,1)
})

test('panel search finds older matching pins without filling the results with unrelated rules',async t=>{
  const action=await fixture(t)
  const note=(text,extra={})=>action('memory',{id:'new',command:'note',pinned:true,text,...extra})
  const search=async query=>(await action('memories',{id:'new',query})).items
  const symbol='legacyLayoutAdapter'
  const old=(await note(symbol+' keeps a red toolbar')).items[0]
  for(let n=0;n<85;n++)await note('Layout rule number '+n+' uses a green border')
  await note(symbol+' is under review',{pinned:false})
  await note(symbol+' belongs to a different project',{id:'legacy'})
  assert.ok(!(await search('')).some(row=>row.id===old.id))
  const hits=await search(symbol)
  assert.equal(hits.length,2)
  assert.equal(hits[0].id,old.id)
  assert.ok(hits.some(row=>!row.pinned))
  assert.ok((await search('missingLayoutIdentifier')).length>0,'fall back to matching parts')
  assert.deepEqual(await search('totallyAbsentIdentifier'),[])
  await note('Use blue for invoice status',{noteId:old.id})
  assert.equal((await search(symbol)).length,1)
  assert.equal((await search('invoice'))[0].id,old.id)
})

test('panel searches for standalone source terms distinguish JS from JSON and TS from ordinary words',async t=>{
  const action=await fixture(t)
  const rules=['Document CSS variables','Respect JS boundaries','Use JSON syntax','Prefer TS modules','Run tests']
  for(const text of rules)await action('memory',{id:'new',command:'note',text})
  for(const [i,query] of ['css','JS','Json','TS'].entries()){
    const result=await action('memories',{id:'new',query})
    assert.deepEqual(result.items.map(row=>row.text),[rules[i]])
  }
  assert.deepEqual((await action('memories',{id:'legacy',query:'CSS'})).items,[])
})

test('saving an edit after another tab deleted the note reports the conflict',async t=>{
  const action=await fixture(t)
  const data={id:'new',command:'note',text:'Original note'}
  const noteId=(await action('memory',data)).items[0].id
  await action('memory',{id:'new',command:'forget',noteId})
  await assert.rejects(action('memory',{...data,noteId,text:'Keep this unsaved text'}),/note.*removed/i)
  assert.equal((await action('memories',{id:'new'})).count,0)
})

test('forgetting an outdated note preserves newer edits and pin changes until reviewed',async t=>{
  const action=await fixture(t)
  const memory=fields=>action('memory',{id:'new',...fields})
  const original={text:'First rule',pinned:false}
  const noteId=(await memory({command:'note',...original})).items[0].id
  const forget=expectedNote=>memory({command:'forget',noteId,expectedNote})
  const updated={text:'Revised rule',pinned:false}
  await memory({command:'note',noteId,...updated})
  await assert.rejects(forget(original),/note changed/i)
  const pinned={...updated,pinned:true}
  await memory({command:'note',noteId,...pinned})
  await assert.rejects(forget(updated),/note changed/i)
  assert.equal((await action('memories',{id:'new'})).items[0].text,updated.text)
  assert.equal((await forget(pinned)).count,0)
})

test('a stale pin or edit cannot replace another tab’s newer note',async t=>{
  const action=await fixture(t)
  const save=fields=>action('memory',{id:'new',command:'note',...fields})
  const previous={text:'Original rule',pinned:true}
  const noteId=(await save(previous)).items[0].id
  const current={text:'Updated rule',pinned:true}
  await save({noteId,...current,expectedNote:previous})
  await assert.rejects(save({noteId,...previous,pinned:false,expectedNote:previous}),/note changed/i)
  await save({noteId,...current,pinned:false,expectedNote:current})
  await assert.rejects(save({noteId,text:'Late update',pinned:true,expectedNote:current}),/note changed/i)
  const saved=(await action('memories',{id:'new'})).items[0]
  assert.equal(saved.text,current.text)
  assert.equal(saved.pinned,false)
})
