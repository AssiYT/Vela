import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {createHash} from 'node:crypto'
import {beginCoverage} from '../desktop/preview-coverage.mjs'

const signature=s=>({hash:createHash('sha256').update(s).digest('hex'),size:s.length})
const app=signature('function save(){return "東京🌱"}')
const other=signature('function other(){return 2}')
const forged=signature('function fake(){return "東京🌱"}')
const parsed={scriptId:'17',hash:app.hash,length:app.size,url:'vela-local://probe/synthetic.js'}
const fn=(startOffset=0,endOffset=app.size,count=1)=>({ranges:[{startOffset,endOffset,count}]})
const hit={scriptId:parsed.scriptId,functions:[fn()]}

// Only this emitter pretends to speak CDP. Never start a renderer.
function fixture(){
  const dbg=new EventEmitter()
  const frame={url:'about:srcdoc'}
  const wc={debugger:dbg,isDestroyed:()=>false,getURL:()=>'vela://try/',mainFrame:{frames:[frame]}}
  const state={
    wc,frame,attached:false,attaches:0,detaches:0,shots:0,commands:[],
    target:{targetId:'child',parentFrameId:'owner',parentId:'owner',type:'iframe',url:frame.url},
    tree:{frame:{id:'child',parentId:'owner',loaderId:'initial',url:frame.url}},
    scripts:[[parsed,'child-session']],result:[hit],
    emit:(name,params={},session)=>dbg.emit('message',{},name,params,session),
    begin:(scripts=[app])=>beginCoverage(wc,frame,scripts),
    clean:()=>{
      assert.equal(state.attached,false)
      assert.equal(state.detaches,state.attaches)
      assert.equal(dbg.listenerCount('message'),0)
    }
  }
  dbg.isAttached=()=>state.attached
  dbg.attach=()=>{state.attaches++;state.attached=true}
  dbg.detach=()=>{state.detaches++;state.attached=false}
  dbg.sendCommand=async(method,params,session)=>{
    state.commands.push([method,session])
    if(method===state.fail)throw Error('Target closed')
    if(method==='Page.getFrameTree')return {frameTree:session?state.tree:{frame:{id:'owner'}}}
    if(method==='Target.setAutoAttach'){
      const target={targetInfo:state.target,sessionId:'child-session'}
      state.emit('Target.attachedToTarget',target,state.parentSession)
      if(state.sibling)state.emit('Target.attachedToTarget',{...target,sessionId:'second'})
    }
    if(method==='Debugger.enable')
      for(const [row,id] of state.scripts)state.emit('Debugger.scriptParsed',row,id)
    if(method==='Profiler.takePreciseCoverage')
      return {result:++state.shots===1?[{...hit,functions:[fn(1,2)]}]:state.result}
    return {}
  }
  return state
}

test('only post-baseline complete ranges for the exact child and bundle are returned',async()=>{
  const f=fixture()
  f.scripts.push([{...parsed,scriptId:'untrusted',hash:forged.hash},'child-session'])
  f.result=[
    {...hit,scriptId:'untrusted',url:parsed.url},
    {...hit,functions:[fn(),fn(1,4,0),fn(-1,4),fn(4,4),fn(1,app.size+1),fn(1.5,4),
      {ranges:[...fn().ranges,...fn(1,2).ranges]}]}
  ]
  const p=await f.begin([other,app])
  assert.ok(p)
  assert.equal(f.shots,1)
  assert.deepEqual(await p.read(),[[1,0,app.size]])
  assert.equal(f.shots,2)
  assert.ok(f.commands.filter(([name])=>/^(Debugger|Profiler)\./.test(name)).every(([,id])=>id==='child-session'))
  assert.ok(!f.commands.some(([name])=>/evaluate|getScriptSource|getTargets/.test(name)))
  p.close()
  f.clean()
})

test('rejects spoofed source URLs, size mismatches, other sessions and duplicate identities',async()=>{
  for(const rows of [
    [[{...parsed,hash:forged.hash},'child-session']],
    [[{...parsed,length:app.size-1},'child-session']],
    [[parsed,'other-session']],
    [[parsed,'child-session'],[{...parsed,scriptId:'another'},'child-session']],
    [[parsed,'child-session'],[{...parsed,hash:other.hash,length:other.size},'child-session']]
  ]){
    const f=fixture()
    f.scripts=rows
    assert.equal(await f.begin([app,other]),undefined)
    f.clean()
  }
  const f=fixture()
  assert.equal(await f.begin([app,app]),undefined)
  assert.equal(f.attaches,0)
})

test('does not attach to an editor or take over an existing debugger',async()=>{
  const f=fixture()
  f.wc.getURL=()=> 'vela://editor/'
  assert.equal(await f.begin(),undefined)
  assert.equal(f.attaches,0)
  const busy=fixture()
  busy.attached=true
  assert.equal(await busy.begin(),undefined)
  assert.equal(busy.attaches+busy.detaches,0)
  assert.equal(busy.attached,true)
})

test('requires a single matching direct child and cleans up on setup failure',async()=>{
  for(const breakIdentity of [
    f=>f.target.parentFrameId='wrong',f=>f.target.parentId='wrong',f=>f.target.type='worker',
    f=>f.target.url='about:blank',f=>f.parentSession='nested',f=>f.sibling=true,
    f=>f.tree.frame.id='different',f=>f.tree.frame.parentId='other',f=>f.tree.frame.loaderId='',
    f=>f.tree.childFrames=[{}],f=>f.wc.mainFrame.frames.push({url:'about:srcdoc'}),
    f=>f.fail='Debugger.enable',f=>f.fail='Profiler.takePreciseCoverage'
  ]){
    const f=fixture()
    breakIdentity(f)
    assert.equal(await f.begin(),undefined,String(breakIdentity))
    f.clean()
  }
})

test('discards coverage after navigation, detach, replacement, late targets and failed collection',async()=>{
  for(const interrupt of [
    f=>f.emit('Page.frameNavigated',{},'child-session'),
    f=>f.emit('Target.detachedFromTarget',{sessionId:'child-session'}),
    f=>f.emit('Target.attachedToTarget',{targetInfo:f.target,sessionId:'late'}),
    f=>f.tree.frame.loaderId='next',f=>f.tree.frame.id='new',
    f=>f.frame.url='about:blank',f=>f.wc.getURL=()=> 'vela://editor/',
    f=>f.wc.mainFrame.frames=[{url:f.frame.url}],f=>f.wc.isDestroyed=()=>true,
    f=>f.fail='Profiler.takePreciseCoverage',f=>f.fail='Page.getFrameTree',
    f=>f.result=Array(257).fill(hit),f=>f.result=[{...hit,functions:Array(4096).fill(fn())}]
  ]){
    const f=fixture()
    const p=await f.begin()
    assert.ok(p)
    interrupt(f)
    assert.deepEqual(await p.read(),[],String(interrupt))
    f.clean()
  }
  const f=fixture()
  const p=await f.begin()
  p.close()
  p.close()
  f.clean()
})
