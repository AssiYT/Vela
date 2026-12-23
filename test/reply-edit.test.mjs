import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync,existsSync} from 'node:fs'
import {EventEmitter} from 'node:events'

async function draft(t) {
  const dir=mkdtempSync(join(tmpdir(),'vela-steps-'))
  const env={VELA_DATA:dir,VELA_PROJECTS:join(dir,'projects'),VELA_EMBEDDED:'1',
    VELA_LLAMA:join(dir,'no-engine'),VELA_MODELS:join(dir,'empty'),VELA_TUNED_BINARY:'',VELA_FLYX_BINARY:'',
    VELA_BASE_URL:'http://127.0.0.1:99/v1',VELA_MODEL:'fixture',VELA_API_KEY:''}
  const prior={...process.env}
  Object.assign(process.env,env)
  let service,reply,inputs=[]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    assert.equal(url,env.VELA_BASE_URL+'/chat/completions')
    inputs.push(JSON.parse(body).messages)
    const content=typeof reply==='string'?reply:JSON.stringify(reply)
    const chunk={choices:[{delta:{content},finish_reason:'stop'}]}
    return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n')
  })
  t.after(async()=>{
    await service?.shutdown()
    for(const k of Object.keys(env))if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k]
    rmSync(dir,{recursive:true,force:true,maxRetries:4})
  })
  const restart=async()=>{
    await service?.shutdown()
    service=await import('../server/index.mjs?undo='+randomUUID())
    return structuredClone(await service.action('state',{}))
  }
  await restart()
  const initial=await service.action('new',{name:'Tiny'})
  const file=join(initial.root,'app.js')
  writeFileSync(file,'export const n = 0')
  await service.action('memory',{id:initial.id,command:'toggle',enabled:false})
  const act=async(s,op,data={})=>structuredClone(await service.action(op,{id:s.id,revision:s.revision,...data}))
  const stage=(s,content)=>act(s,'stage',{path:'app.js',content})
  const flip=s=>act(s,'replyEdit',s.replyEdit)
  const run=async(s,answer,mode='auto')=>{
    reply=answer
    const events=[]
    const res=Object.assign(new EventEmitter(),{writeHead(){},write(data){events.push(JSON.parse(data))},end(){this.writableEnded=true;this.emit('close')}})
    await service.action('run',{id:s.id,revision:s.revision,thread:s.threads[0]?.id,mode,web:'off',model:'api:fixture',prompt:mode==='chat'?'Explain physics':'Edit app.js.'},res)
    const state=events.at(-1).state
    const turn=state.threads[0].turns.at(-1)
    assert.ok(!turn.error,turn.answer)
    return state
  }
  const answer={edits:[{path:'app.js',content:'export const n = 2'},{path:'other.js',content:'export const view = true'}],summary:'Replaced both values.'}
  return {initial,dir,file,flip,stage,run,act,answer,inputs,restart}
}

test('undo and redo below a reply toggle only that edit, including new files, after chat',async t=>{
  const {initial,stage,run,flip,file,act,answer,inputs}=await draft(t)
  const prior=await stage(initial,'export const n = 1')
  const s=await run(prior,answer)
  assert.equal(s.changes.length,2)
  assert.equal(s.replyEdit.redo,false)
  await assert.rejects(act(s,'replyEdit',{...s.replyEdit,thread:'bad'}),/latest edit/)
  await assert.rejects(act(s,'replyEdit',{...s.replyEdit,redo:true}),/latest edit/)
  const afterChat=await run(s,'A physics reply','chat')
  const original=await flip(afterChat)
  assert.equal(original.threads[0].turns[0].undone,true)
  assert.deepEqual(original.changes,prior.changes)
  assert.equal(original.replyEdit.redo,true)
  assert.equal(existsSync(join(initial.root,'other.js')),false)
  assert.equal(readFileSync(file,'utf8'),'export const n = 0')
  await assert.rejects(flip(afterChat),/changed/)
  const again=await flip(original)
  assert.equal(again.threads[0].turns[0].undone,undefined)
  assert.deepEqual(again.changes,s.changes)
  const before=await flip(again)
  const question=await run(before,{answer:'Read the current draft.'})
  assert.match(inputs.at(-1)[1].content,/user undid/)
  const staged=await stage(question,'export const n = 3')
  assert.equal(staged.replyEdit,undefined)
  await assert.rejects(act(staged,'replyEdit',before.replyEdit),/latest edit/)
})

test('restoring the file to its on-disk contents counts as an edit and can be reversed',async t=>{
  const {initial,stage,run,flip,act}=await draft(t)
  const prior=await stage(initial,'export const n = 1')
  const clean=await run(prior,{edits:[{path:'app.js',content:'export const n = 0'}]})
  assert.equal(clean.changes.length,0)
  assert.deepEqual(clean.threads[0].turns[0].touched,['app.js'])
  const restored=await flip(clean)
  assert.deepEqual(restored.changes,prior.changes)
  const applied=await act(restored,'apply')
  assert.equal(applied.replyEdit,undefined)
  assert.equal(applied.undo,true)
})

test('external replacement leaves the overlay and disk safe even on restart',async t=>{
  const {initial,run,flip,file,act,answer,restart}=await draft(t)
  const edited=await run(initial,answer)
  renameSync(file,file+'.bak')
  writeFileSync(file,'export const n = 0')
  await assert.rejects(flip(edited),/changed/i)
  assert.deepEqual((await act(edited,'state')).changes,edited.changes)
  const after=await restart()
  assert.equal(after.replyEdit,undefined)
  assert.ok(after.conflict)
  assert.deepEqual(after.changes,edited.changes)
  await assert.rejects(act(after,'apply'),/changed/i)
  await act(after,'discard')
  assert.equal(readFileSync(file,'utf8'),'export const n = 0')
})

test('failed save rolls back the reversible reply and allows another attempt',async t=>{
  const {initial,run,flip,dir,act,answer}=await draft(t)
  const s=await run(initial,answer)
  const path=join(dir,'history.json')
  const saved=readFileSync(path)
  writeFileSync(path,'{}')
  await assert.rejects(flip(s),/another Vela session/)
  assert.deepEqual((await act(s,'state')).changes,s.changes)
  writeFileSync(path,saved)
  assert.equal((await flip(s)).changes.length,0)
})

