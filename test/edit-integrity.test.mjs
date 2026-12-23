import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {Recall} from '../server/recall.mjs'

async function fixture(t,memory=false){
  const dir=fs.mkdtempSync(join(tmpdir(),'vela-atomic-'))
  const root=join(dir,'project'),history=join(dir,'history.json')
  const file=name=>join(root,name+'.js')
  fs.mkdirSync(root)
  for(const name of ['a','b'])fs.writeFileSync(file(name),'export const n = 0')
  // Start with an older profile missing its optional arrays.
  fs.writeFileSync(history,JSON.stringify({active:'test',projects:[{id:'test',root,memory}]}))
  const env={VELA_DATA:dir,VELA_PROJECTS:root,VELA_EMBEDDED:'1',VELA_LLAMA:join(dir,'no-engine'),
    VELA_MODELS:join(dir,'empty'),VELA_TUNED_BINARY:'',VELA_FLYX_BINARY:'',VELA_API_KEY:'',
    VELA_BASE_URL:'http://127.0.0.1:99/v1',VELA_MODEL:'fixture'}
  const prior={...process.env}
  Object.assign(process.env,env)
  let service,reply
  const queued=[]
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,env.VELA_BASE_URL+'/chat/completions')
    const chunk={choices:[{delta:{content:JSON.stringify(queued.length?await queued.shift()():reply)},finish_reason:'stop'}]}
    return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n')
  })
  t.after(async()=>{
    await service?.shutdown()
    for(const k of Object.keys(env))if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k]
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})
  })
  const act=async(s,op,data={})=>structuredClone(await service.action(op,{id:'test',revision:s?.revision,...data}))
  const restart=async()=>{
    await service?.shutdown()
    service=await import('../server/index.mjs?integrity='+randomUUID())
    return act(null,'state')
  }
  const run=async(s,n=1,other='b.js',options={})=>{
    reply={edits:['a.js',other].map(path=>({path,content:'export const n = '+n})),summary:'Updated both values.'}
    let result
    const res=Object.assign(new EventEmitter(),{writeHead(){},write(data){result=JSON.parse(data)},end(){this.writableEnded=true;this.emit('close')}})
    await service.action('run',{id:'test',revision:s.revision,thread:s.threads[0]?.id,mode:'auto',
      web:'off',model:'api:fixture',prompt:'Change a.js and b.js to '+n,...options},res)
    assert.equal(result.type,'finish')
    return result.state
  }
  const profile=()=>JSON.parse(fs.readFileSync(history)).projects[0]
  return {initial:await restart(),history,file,act,run,restart,profile,queued}
}

test('an edit limit rejects an entire mixed batch, including a preview hint, and survives restart',async t=>{
  const {initial,run,profile,restart}=await fixture(t)
  const before=await run(initial,3)
  const options={pins:['a.js','b.js'],editOnly:['a.js']}
  const state=await run(before,7,'b.js',options)
  assert.deepEqual(state.changes,before.changes)
  const turn=state.threads[0].turns.at(-1)
  assert.deepEqual(turn.editOnly,['a.js'])
  assert.match(turn.answer,/limited to the selected pins/)
  assert.deepEqual(turn.touched,[])
  assert.ok(turn.tools.some(tool=>tool.name==='Edit'&&tool.status==='error'))
  assert.deepEqual(profile().threads[0].turns.at(-1).editOnly,['a.js'])
  const restored=await restart()
  assert.deepEqual(restored.changes,before.changes)
  assert.deepEqual(restored.threads[0].turns.at(-1).editOnly,['a.js'])
})

test('the model can read other files and correct an out-of-scope proposal in the same request',async t=>{
  const {initial,run,queued,file}=await fixture(t)
  const edit=(path,n)=>({path,content:'export const n = '+n})
  queued.push(()=>({read:['b.js']}),()=>({edits:[edit('a.js',1),edit('b.js',2)]}),
    ()=>({edits:[edit('a.js',3)],summary:'Updated a.'}))
  const result=await run(initial,1,'b.js',{pins:['a.js'],editOnly:['a.js']})
  assert.equal(queued.length,0)
  assert.deepEqual(result.changes.map(c=>[c.path,c.after]),[['a.js','export const n = 3']])
  assert.deepEqual(result.threads[0].turns.at(-1).touched,['a.js'])
  assert.equal(fs.readFileSync(file('a'),'utf8'),'export const n = 0')
  assert.equal(fs.readFileSync(file('b'),'utf8'),'export const n = 0')
})

test('a pinned set allows multiple named files but no new files',async t=>{
  const {initial,run,file}=await fixture(t)
  const opts={pins:['a.js','b.js'],editOnly:['a.js','b.js']}
  const result=await run(initial,4,'b.js',opts)
  assert.deepEqual(result.changes.map(c=>c.path).sort(),['a.js','b.js'])
  const denied=await run(result,5,'more.js',opts)
  assert.deepEqual(denied.changes,result.changes)
  assert.equal(fs.existsSync(file('more')),false)
})

test('invalid, unpinned and missing targets reject the request before inference',async t=>{
  const {initial,run,file,queued}=await fixture(t)
  queued.push(()=>({answer:'not expected'}))
  for(const scope of [false,null,[],['b.js'],[undefined],['a.js','a.js'],['../a.js']])
    await assert.rejects(run(initial,1,'b.js',{pins:['a.js'],editOnly:scope}),/pinned|pins/)
  fs.unlinkSync(file('a'))
  await assert.rejects(run(initial,1,'b.js',{pins:['a.js'],editOnly:['a.js']}),/pinned file is unavailable/)
  assert.equal(queued.length,1)
})

test('a preview refresh or fresh tab cannot authorize a stale editor save',async t=>{
  const {initial,act,file}=await fixture(t)
  const path='a.js'
  const editor=await act(initial,'read',{path,editor:true})
  const next='export const n = 900'
  fs.writeFileSync(file('a'),next)
  assert.equal((await act(initial,'read',{path,preview:true})).content,next)
  const other=await act(initial,'read',{path,editor:true})
  assert.notEqual(other.version,editor.version)
  await assert.rejects(act(initial,'stage',{path,content:'stale',expectedVersion:editor.version}),/changed/i)
  await assert.rejects(act(initial,'stage',{path:'b.js',content:'wrong file',expectedVersion:other.version}),/changed/i)
  const draft=await act(initial,'stage',{path,content:'saved',expectedVersion:other.version})
  assert.equal(draft.changes[0].before,next)
  const staged=await act(draft,'read',{path,editor:true})
  assert.notEqual(staged.version,other.version)
  await assert.rejects(act(draft,'stage',{path,content:'stale',expectedVersion:other.version}),/changed/i)
  assert.equal(fs.readFileSync(file('a'),'utf8'),next)
})

test('editor versions survive renames but reject file replacement with identical bytes',async t=>{
  const {initial,act,file,run}=await fixture(t)
  const prior=await run(initial),s=await act(prior,'discard')
  const path='a.js'
  const editor=await act(s,'read',{path,editor:true})
  const renamed=await act(s,'rename',{thread:s.threads[0].id,title:'Renamed'})
  assert.equal((await act(renamed,'read',{path,editor:true})).version,editor.version)
  fs.renameSync(file('a'),file('moved'))
  fs.writeFileSync(file('a'),editor.content)
  await assert.rejects(act(renamed,'stage',{path,content:'replacement',expectedVersion:editor.version}),/changed/i)
})

test('an unfinished repair is private and a zero net change preserves the previous reply undo',async t=>{
  const {initial,run,act,queued}=await fixture(t)
  const edited=await run(initial)
  const gate=Promise.withResolvers(),during=Promise.withResolvers()
  const edit=n=>({edits:[{path:'a.js',content:'export const n = '+n}]})
  queued.push(()=>({...edit(2),more:true}),async()=>{during.resolve();await gate.promise;return edit(1)})
  const next=run(edited,2)
  try{
    await Promise.race([during.promise,next])
    const snapshot=await act(edited,'state')
    assert.ok(snapshot.busy)
    assert.deepEqual(snapshot.changes,edited.changes)
    assert.equal((await act(edited,'read',{path:'a.js',preview:true})).content,'export const n = 1')
  }finally{gate.resolve()}
  const done=await next
  assert.deepEqual(done.replyEdit,edited.replyEdit)
  assert.deepEqual(done.changes,edited.changes)
  assert.deepEqual((await act(done,'replyEdit',done.replyEdit)).changes,[])
})

test('a thread from another project cannot be used to send a request',async t=>{
  const {initial,act}=await fixture(t)
  await assert.rejects(act(initial,'run',{thread:'another-project',prompt:'private',model:'api:fixture'}),/thread/i)
  assert.deepEqual((await act(initial,'state')).threads,[])
})

test('a stale history rejects draft operations without losing an earlier reversible reply',async t=>{
  const {initial,run,act,history,file}=await fixture(t,true)
  const edited=await run(initial)
  const saved=fs.readFileSync(history)
  const memory=await act(edited,'memories')
  assert.equal(edited.changes.length,2)
  fs.writeFileSync(history,'{}')
  for(const attempt of [
    ()=>act(edited,'discard'),
    ()=>act(edited,'stage',{path:'a.js',content:'export const n = 9'}),
    ()=>act(edited,'rename',{thread:edited.threads[0].id,title:'Unsaved title'}),
    ()=>run(edited,2),
    ()=>act(edited,'apply')
  ]){
    await assert.rejects(attempt(),/another Vela session/)
    const after=await act(edited,'state')
    for(const key of ['changes','threads','lastEdit','replyEdit','revision'])assert.deepEqual(after[key],edited[key],key)
    assert.equal(fs.readFileSync(file('a'),'utf8'),'export const n = 0')
    assert.deepEqual((await act(edited,'memories')).items,memory.items)
  }
  fs.writeFileSync(history,saved)
  const undone=await act(edited,'replyEdit',edited.replyEdit)
  assert.equal(undone.changes.length,0)
  const applied=await act(await act(undone,'replyEdit',undone.replyEdit),'apply')
  const current=fs.readFileSync(history)
  fs.writeFileSync(history,'{}')
  await assert.rejects(act(applied,'undo'),/another Vela session/)
  assert.equal(fs.readFileSync(file('a'),'utf8'),'export const n = 1')
  fs.writeFileSync(history,current)
  await act(applied,'undo')
  assert.equal(fs.readFileSync(file('a'),'utf8'),'export const n = 0')
})

test('undoing the original reply leaves a saved branch unchanged',async t=>{
  const {initial,act,run}=await fixture(t)
  const edited=await run(initial)
  const branch=await act(edited,'branch',{thread:edited.threads[0].id,index:0})
  const after=await act(branch,'replyEdit',branch.replyEdit)
  assert.equal(after.threads[1].turns[0].undone,true)
  assert.equal(after.threads[0].turns[0].undone,undefined)
})

test('a transient history lock after apply retries only the profile write',async t=>{
  const {initial,run,act,history,file,restart}=await fixture(t)
  const edited=await run(initial)
  const rename=fs.renameSync
  let attempts=0,writes=0
  const mock=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file('a')||to===file('b'))writes++
    if(to===history&&++attempts===1)throw Object.assign(Error('Temporary sharing violation'),{code:'EBUSY'})
    return rename(from,to)
  })
  const applied=await act(edited,'apply')
  mock.mock.restore()
  assert.equal(writes,2)
  assert.equal(attempts,2)
  assert.equal(applied.revision,edited.revision+1)
  const reopened=await restart()
  assert.equal(reopened.conflict,false)
  assert.equal(reopened.undo,true)
  assert.deepEqual(reopened.changes,[])
})

test('an invalid multi-file reply keeps the prior draft reversible',async t=>{
  const {initial,act,run}=await fixture(t)
  const edited=await run(initial)
  const invalid=await run(edited,2,'../no.js')
  assert.deepEqual(invalid.changes,edited.changes)
  assert.equal((await act(invalid,'replyEdit',edited.replyEdit)).changes.length,0)
})

test('a request becomes searchable only after its turn and draft have been saved',async t=>{
  const {initial,run,history,profile}=await fixture(t,true)
  const reader=new Recall(dirname(history))
  const rename=fs.renameSync
  let visible
  const hook=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===history)visible=reader.count('test')
    return rename(from,to)
  })
  try{
    await run(initial)
    assert.equal(visible,0)
    assert.equal(reader.count('test'),1)
    assert.equal(reader.latest('test')[0].id,profile().draftOrigin.request)
  }finally{hook.mock.restore();reader.close()}
})

test('a stale session losing a simultaneous save cannot erase the winning request memory',async t=>{
  const {initial,run,act,profile}=await fixture(t,true)
  const instant=Date.now()
  t.mock.method(Date,'now',()=>instant)
  const first=await run(initial)
  const stale=await import('../server/index.mjs?stale='+randomUUID())
  try{
    const winner=await run(first,2)
    const origin=profile().draftOrigin
    const res=Object.assign(new EventEmitter(),{writeHead(){},write(){},end(){this.writableEnded=true}})
    await assert.rejects(stale.action('run',{id:first.id,revision:first.revision,thread:first.threads[0].id,
      prompt:'Change both files in the other window',mode:'auto',model:'api:fixture',web:'off'},res),/another Vela session/)
    const memories=await act(winner,'memories')
    assert.equal(memories.items.find(row=>row.id===origin.request)?.text,origin.text)
    assert.equal(memories.count,2)
  }finally{await stale.shutdown()}
})

test('forgetting an earlier edit cannot attribute its restored draft to a later request',async t=>{
  const {initial,run,act,profile}=await fixture(t,true)
  const first=await run(initial)
  const origin=profile().draftOrigin
  const second=await run(first,2)
  const later=profile().draftOrigin
  assert.notEqual(origin.request,later.request)
  await act(second,'memory',{command:'forget',noteId:origin.request})
  const restored=await act(second,'replyEdit',second.replyEdit)
  assert.equal(profile().draftOrigin,undefined)
  await act(restored,'replyEdit',restored.replyEdit)
  assert.deepEqual(profile().draftOrigin,later)
})

for(const fail of [false,true])test('clearing memory removes reply metadata before '+(fail?'a failed save':'a concurrent rewind'),async t=>{
  const {initial,run,act,profile,history}=await fixture(t,true)
  const first=await run(initial)
  const forgotten=profile().draftOrigin.text
  const second=await run(first,2)
  const bytes=fs.readFileSync(history)
  if(fail)fs.writeFileSync(history,'{}')
  const clear=act(second,'memory',{command:'clear'})
  if(fail){
    await assert.rejects(clear,/another Vela session/)
    fs.writeFileSync(history,bytes)
  }
  const rewound=await act(second,'replyEdit',second.replyEdit)
  if(!fail)await clear
  assert.equal(profile().draftOrigin,undefined)
  const applied=await act(rewound,'apply')
  const memory=await act(applied,'memories')
  assert.ok(!memory.items.some(row=>row.text===forgotten))
})

for(const enabled of [false,true])test('failed save keeps project memory '+(enabled?'on':'off'),async t=>{
  const {initial,act,history}=await fixture(t,enabled)
  const bytes=fs.readFileSync(history)
  fs.writeFileSync(history,'{}')
  await assert.rejects(act(initial,'memory',{command:'toggle',enabled:!enabled}),/another Vela session/)
  fs.writeFileSync(history,bytes)
  assert.equal((await act(initial,'state')).memory,enabled)
  assert.equal((await act(initial,'memories')).enabled,enabled)
  assert.equal((await act(initial,'memory',{command:'toggle',enabled:!enabled})).enabled,!enabled)
})

for(const command of ['clear','forget'])for(const backup of [false,true]){
  test(command+' survives '+(backup?'backup recovery':'a failed profile save and restart')+' followed by Apply',async t=>{
    const {initial,run,act,history,profile,restart}=await fixture(t,true)
    const edited=await run(initial)
    const {text,request}=profile().draftOrigin
    const saved=fs.readFileSync(history)
    if(!backup)fs.writeFileSync(history,'{}')
    const result=act(edited,'memory',{command,noteId:request})
    if(backup){
      await result
      fs.writeFileSync(history,'{')
    }else{
      await assert.rejects(result,/another Vela session/)
      fs.writeFileSync(history,saved)
    }
    const recovered=await restart()
    assert.equal((await act(recovered,'memories')).count,0)
    const applied=await act(recovered,'apply')
    const {items}=await act(applied,'memories')
    assert.equal(items.length,1)
    assert.equal(items[0].kind,'applied')
    assert.notEqual(items[0].text,text)
    assert.match(items[0].text,/^Applied changes to /)
  })
}

for(const [op,next] of [['apply','apply'],['apply','undo'],['undo','undo']])test('interrupted '+op+' permits '+next+' after restart',async t=>{
  const {initial,run,act,file,restart}=await fixture(t)
  const applied=await act(await run(initial),'apply')
  const before=op==='apply'?await run(applied,2):applied
  const rename=fs.renameSync
  const mock=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file(op==='apply'?'b':'a'))throw Error('locked file')
    return rename(from,to)
  })
  await assert.rejects(act(before,op),/locked file/)
  mock.mock.restore()
  for(const name of ['a','b'])assert.equal(fs.readFileSync(file(name),'utf8'),'export const n = 1')
  const recovered=await restart()
  assert.equal(recovered.conflict,false)
  assert.equal(recovered.undo,!before.changes.length)
  assert.deepEqual(recovered.changes,before.changes)
  const retry=await act(op===next?recovered:await act(recovered,'discard'),next)
  assert.equal(retry.changes.length,0)
  for(const name of ['a','b'])assert.equal(fs.readFileSync(file(name),'utf8'),'export const n = '+(next==='apply'?2:0))
})
