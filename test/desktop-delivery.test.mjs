import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {EventEmitter} from 'node:events'
import {runInNewContext} from 'node:vm'

const preload=readFileSync(new URL('../desktop/preload.cjs',import.meta.url),'utf8')
function bridge(){
  let app
  const ipcRenderer=new EventEmitter()
  const contextBridge={exposeInMainWorld(name,value){assert.equal(name,'vela');app=value}}
  runInNewContext(preload,{process:{isMainFrame:true,argv:[]},require(name){
    assert.equal(name,'electron')
    return {ipcRenderer,contextBridge}
  }})
  return {app,ipcRenderer}
}
const start='{"type":"start","id":"chat","runId":"b"}\n'
const finish='{"type":"finish","thread":"chat","runId":"b","state":{"id":"project"}}\n'
const event=(ipc,id,data)=>ipc.emit('vela:event',{},data,id)

test('a fast desktop reply always delivers start and finish even when notifications are late',async()=>{
  for(const progress of [[],[start],[start,'tool\n','tool done\n']]){
    const {app,ipcRenderer:ipc}=bridge()
    const seen=[]
    ipc.invoke=async(channel,verb,body)=>{
      assert.equal(channel,'vela:request')
      assert.equal(verb,'run')
      assert.equal(body.runId,'b')
      event(ipc,'old','late progress\n')
      for(const row of progress)event(ipc,'b',row)
      return {value:{start,finish}}
    }
    await app.run({runId:'b'},chunk=>seen.push(chunk))
    event(ipc,'b','late answer\n')
    assert.deepEqual(seen,[...(progress.length?progress:[start]),finish])
    assert.equal(ipc.listenerCount('vela:event'),0)
  }
})

test('old notifications cannot satisfy start for a new desktop request',async()=>{
  const {app,ipcRenderer:ipc}=bridge()
  const seen=[]
  ipc.invoke=async()=>{
    event(ipc,'a',start)
    event(ipc,'a','stale\n')
    return {value:{start,finish}}
  }
  await app.run({runId:'b'},chunk=>seen.push(chunk))
  assert.deepEqual(seen,[start,finish])
})

test('desktop rejects missing terminal snapshots and releases listeners on every error',async()=>{
  const {app,ipcRenderer:ipc}=bridge()
  ipc.invoke=async()=>({value:{start}})
  await assert.rejects(app.run({runId:'b'},()=>{}),/Missing final project state/)
  assert.equal(ipc.listenerCount('vela:event'),0)
  ipc.invoke=async()=>({error:'Disk full.'})
  await assert.rejects(app.run({runId:'c'},()=>{}),/Disk full/)
  assert.equal(ipc.listenerCount('vela:event'),0)
  ipc.invoke=async()=>({value:{start,finish}})
  await assert.rejects(app.run({runId:'d'},()=>{throw Error('Closed receiver')}),/Closed receiver/)
  assert.equal(ipc.listenerCount('vela:event'),0)
})

