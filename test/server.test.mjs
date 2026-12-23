import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,existsSync} from 'node:fs'
import {EventEmitter,once} from 'node:events'
import http from 'node:http'
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {Workspace} from '../server/workspace.mjs'
import {Recall} from '../server/recall.mjs'

async function listen(s){
  s.listen(0,'127.0.0.1')
  await once(s,'listening')
  return s.address().port
}
test('review lifecycle, multi-tab stale draft protection, restart and cancelled model edits', {timeout:20000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'vela-qa-'))
  let server, calls=0
  const mock=http.createServer(async(req,res)=>{
    let input=''
    for await(const b of req)input+=b
    const opts=JSON.parse(input)
    assert.equal(opts.model,'tiny')
    calls++
    if(calls===2)return // cancel after first batch
    const answer={edits:[{path:'app.js',content:'export const a=3'}],more:calls===1,summary:'Drafted'}
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.end('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(answer)},finish_reason:'stop'}],usage:{prompt_tokens:724,completion_tokens:63}})+'\n\ndata: [DONE]\n\n')
  })
  const apiPort=await listen(mock)
  const placeholder=http.createServer()
  const port=await listen(placeholder)
  placeholder.close()
  const base='http://127.0.0.1:'+port
  let token
  async function stop(){
    if(server?.exitCode===null){
      const ended=once(server,'exit')
      server.kill()
      await ended
    }
  }
  t.after(async()=>{
    await stop()
    mock.closeAllConnections()
    mock.close()
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  async function start(){
    server=spawn(process.execPath,['server/index.mjs'],{windowsHide:true,env:{...process.env,VELA_DATA:dir,VELA_PROJECTS:join(dir,'projects'),VELA_EMBEDDED:'0',VELA_MODELS:join(dir,'no-models'),VELA_PORT:String(port),VELA_MODEL:'tiny',VELA_API_KEY:'',VELA_BASE_URL:'http://127.0.0.1:'+apiPort+'/v1'}})
    await once(server.stdout,'data')
    const html=await (await fetch(base)).text()
    token=html.match(/name="vela" content="([^"]+)"/)[1]
  }
  function send(op,b={}){
    return fetch(base+'/api/'+op,{method:'POST',headers:{origin:base,'content-type':'application/json','x-vela':token},body:JSON.stringify(b)})
  }
  async function api(op,b){
    const res=await send(op,b)
    const value=await res.json()
    if(!res.ok)throw Error(value.error)
    return value
  }
  await start()
  const sample=await api('state')
  assert.equal(sample.name,'Still')
  await assert.rejects(api('open',{root:dir}),/private history/)
  assert.ok(sample.files.includes('index.html'))
  const blank=await api('new',{name:'My test'})
  const identity=({id,revision})=>({id,revision})
  const draft=await api('stage',{...identity(blank),path:'app.js',content:'export const a=2'})
  const disk=join(draft.root,'app.js')
  assert.ok(!existsSync(disk))
  await assert.rejects(api('apply',identity(blank)),/another tab/)
  await assert.rejects(api('discard',identity(blank)),/another tab/)
  const opts={...identity(draft),model:'api:tiny',prompt:'Change the number',mode:'auto'}
  const pending=await send('run',opts)
  for(let i=0;calls<2 && i<120;i++)await wait(15)
  assert.equal(calls,2)
  await api('stop')
  const rows=(await pending.text()).trim().split('\n').map(l=>JSON.parse(l))
  assert.ok(rows.some(x=>x.type==='tool'&&x.name==='Edit'&&x.status==='done'))
  const stopped=rows.at(-1).state
  assert.match(stopped.threads[0].turns[0].answer,/Stopped/)
  assert.equal(stopped.changes[0].after,'export const a=2')
  const completed=await send('run',{...opts,...identity(stopped)})
  const finished=JSON.parse((await completed.text()).trim().split('\n').at(-1)).state
  assert.equal(finished.changes[0].after,'export const a=3')
  assert.equal(finished.threads[0].turns[0].stats[0].output,63)
  await stop();await start()
  const restored=await api('state')
  assert.deepEqual(restored.changes,finished.changes)
  const applied=await api('apply',identity(restored))
  assert.equal(readFileSync(disk,'utf8'),'export const a=3')
  await stop();await start()
  assert.equal((await api('state')).undo,true)
  const undone=await api('undo',identity(applied))
  assert.ok(!existsSync(disk))
  await api('stage',{...identity(undone),path:'app.js',content:'export const a=4'})
  writeFileSync(disk,'external edit')
  await stop();await start()
  const conflict=await api('state')
  assert.equal(conflict.conflict,true)
  await assert.rejects(api('apply',identity(conflict)),/changed outside/)
  await api('discard',identity(conflict))
  assert.equal(readFileSync(disk,'utf8'),'external edit')
})

async function localService(t,endpoint=''){
  const dir=mkdtempSync(join(tmpdir(),'vela-embedded-'))
  const projects=join(dir,'projects'),root=join(projects,'Existing'),file=join(dir,'history.json')
  mkdirSync(root,{recursive:true})
  const state={active:'missing',projects:[{}, {id:'missing',root:join(projects,'Moved')}, {id:'p',root}]}
  writeFileSync(file,JSON.stringify(state))
  const env={VELA_DATA:dir,VELA_PROJECTS:projects,VELA_EMBEDDED:'1',VELA_MODELS:join(dir,'models'),
    VELA_LLAMA:join(dir,'unavailable'),VELA_BASE_URL:endpoint,VELA_MODEL:'tiny',VELA_API_KEY:''}
  const prior={...process.env}
  Object.assign(process.env,env)
  let service
  t.after(async()=>{
    try { await service?.shutdown() }
    finally {
      for(const key of Object.keys(env)){
        if(prior[key]===undefined)delete process.env[key]
        else process.env[key]=prior[key]
      }
      rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
    }
  })
  service=await import('../server/index.mjs?fixture='+encodeURIComponent(dir))
  return {service,file,projects,root,state}
}

test('a legacy catalog opens the available project and snapshot failures create no new folders',async t=>{
  const {service,file,projects,state}=await localService(t)
  const s=await service.action('state',{})
  assert.equal(s.name,'Existing')
  assert.deepEqual(s.threads,[])
  assert.deepEqual(s.projects.map(p=>p.name),['Moved','Existing'])
  const fault=t.mock.method(Workspace.prototype,'list',()=>{throw Error('Listing unavailable')})
  await assert.rejects(service.action('state',{}),/Listing unavailable/)
  fault.mock.restore()
  assert.deepEqual(readdirSync(projects),['Existing'])
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),state)
})

test('undo persists when the optional memory cleanup fails',async t=>{
  const {service,file,root}=await localService(t)
  const run=(op,args={})=>service.action(op,{id:'p',...args})
  const staged=await run('stage',{revision:0,path:'hello.js',content:'export const value = 42'})
  const applied=await run('apply',{revision:staged.revision})
  assert.equal(existsSync(join(root,'hello.js')),true)
  t.mock.method(Recall.prototype,'remove',()=>{throw Error('Memory unavailable')})
  const undone=await run('undo',{revision:applied.revision})
  assert.equal(existsSync(join(root,'hello.js')),false)
  assert.equal(undone.undo,false)
  const saved=JSON.parse(readFileSync(file,'utf8')).projects.find(p=>p.id==='p')
  assert.equal(saved.undo,null)
  assert.equal(saved.revision,undone.revision)
  assert.equal(saved.appliedId,undefined)
  assert.match((await run('memories')).warning,/Undo succeeded/)
})

test('shutdown cancels an outstanding mocked request and closes the service once',{timeout:10000},async t=>{
  const mock=http.createServer()
  const port=await listen(mock)
  t.after(()=>{mock.closeAllConnections();mock.close()})
  const {service,file}=await localService(t,'http://127.0.0.1:'+port+'/v1')
  const arrived=once(mock,'request')
  const res=Object.assign(new EventEmitter(),{
    writeHead(){},write(){},end(){this.writableEnded=true;this.emit('close')}
  })
  const run=service.action('run',{id:'p',revision:0,model:'api:tiny',mode:'chat',prompt:'Hello'},res)
  await arrived
  const closing=service.shutdown()
  assert.equal(service.shutdown(),closing)
  await Promise.all([closing,run])
  assert.equal(res.writableEnded,true)
  const saved=JSON.parse(readFileSync(file,'utf8')).projects.find(p=>p.id==='p')
  assert.match(saved.threads[0].turns[0].answer,/Stopped/)
  await assert.rejects(service.action('state',{}),/closing/)
})

