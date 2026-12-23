import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import path from 'node:path'

// Isolate only the trusted request handlers. Never evaluate Electron bootstrap.
const main=readFileSync(new URL('../desktop/main.mjs',import.meta.url),'utf8')
const handlers=main.slice(main.indexOf('const allowed='),main.indexOf('async function start()'))
function fixture(){
  const page='vela://app/',events=[],calls=[],writes=[]
  const frame={url:page,send:(...args)=>events.push(args)}
  const sender={mainFrame:frame,isDestroyed:()=>false}
  const folder=path.resolve('home','Vela Models')
  const state={events,calls,writes,folder,approve:false}
  const request=runInNewContext(handlers+'\nrequest',{
    page,path,Buffer,AbortController,download:null,verified:null,exiting:false,diagnostic:false,win:{webContents:sender,isDestroyed:()=>false},
    app:{getPath:()=>path.dirname(folder)},fs:{lstatSync:()=>({ino:1,dev:1,birthtimeNs:1,isDirectory:()=>true})},
    dialog:{showMessageBox:async(_,opts)=>({response:state.approve?1:opts.defaultId})},
    downloadModel:async args=>{
      calls.push(args)
      args.progress(12)
      if(state.wait)await new Promise(r=>args.signal.addEventListener('abort',r,{once:true}))
      return folder
    },
    action:async(op,b)=>{writes.push([op,b.root]);return true}
  })
  state.send=(op,body={},foreign=false)=>request({sender,senderFrame:foreign?{...frame}:frame},op,{id:'job',...body})
  return state
}

test('model installation requires native approval and grants one exact folder to its owner',async()=>{
  const f=fixture()
  assert.equal(f.calls.length,0)
  assert.equal((await f.send('download')).value,null)
  assert.equal(f.calls.length,0)
  f.approve=true
  assert.ok((await f.send('download',{},true)).error)
  assert.equal((await f.send('download',{root:'elsewhere'})).value,f.folder)
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].parent,path.dirname(f.folder))
  assert.deepEqual(f.events,[['vela:download','job',12]])
  const select=(root,foreign)=>f.send('setModelFolder',{root},foreign)
  assert.ok((await select(f.folder,true)).error)
  assert.ok((await select('elsewhere')).error)
  assert.equal((await select(f.folder)).value,true)
  assert.ok((await select(f.folder)).error)
  assert.deepEqual(f.writes,[['setModelFolder',f.folder]])
})

test('only the active owner and matching job can cancel, without granting a folder',async()=>{
  const f=fixture()
  f.approve=f.wait=true
  const pending=f.send('download')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls.length,1)
  assert.ok((await f.send('download',{id:'other'})).error)
  assert.ok((await f.send('cancelDownload',{},true)).error)
  assert.equal((await f.send('cancelDownload',{id:'old'})).value,false)
  assert.equal(f.calls[0].signal.aborted,false)
  assert.equal((await f.send('cancelDownload')).value,true)
  assert.equal((await pending).value,null)
  assert.ok((await f.send('setModelFolder',{root:f.folder})).error)
  assert.equal(f.writes.length,0)
})
