import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {buildSync} from 'esbuild'
import {fileURLToPath} from 'node:url'

// Use the minified script so the serialized frame code must be self-contained.
const bundle = buildSync({
  entryPoints:[fileURLToPath(new URL('../ui/Before.jsx',import.meta.url))],
  bundle:true, format:'esm', target:'es2022', write:false, minify:true, jsx:'automatic', loader:{'.css':'empty'}
}).outputFiles[0]
const {originalFiles,installScroll,alignOriginal,holdEvents,comparisonKey} =
  await import('data:text/javascript;base64,'+Buffer.from(bundle.contents).toString('base64'))

test('comparison excludes newly staged dependencies but keeps existing empty files',()=>{
  const files=Object.freeze(['index.html','gallery.js','style.css'])
  const old=originalFiles(files,[{path:'style.css',before:''},{path:'gallery.js',before:null}])
  assert.deepEqual(old,['index.html','style.css'])
})

test('Escape from comparison controls closes only the comparison and leaves the workspace open',()=>{
  const actions=[]
  function dispatch(key){
    const event=new Event('keydown',{cancelable:true,bubbles:true})
    Object.assign(event,{key})
    comparisonKey(event,()=>actions.push('close comparison'))
    if (!event.cancelBubble) actions.push('document '+key)
    return event.defaultPrevented
  }
  assert.equal(dispatch('Escape'),true)
  assert.equal(dispatch('Enter'),false)
  assert.equal(dispatch('k'),false)
  assert.deepEqual(actions,['close comparison','document Enter','document k'])
})

test('only primary pointer presses are captured and all loss paths release',()=>{
  let held=false,captured
  const events=holdEvents(v=>{held=v})
  const pointer={pointerId:6,isPrimary:true,button:0,currentTarget:{setPointerCapture(id){captured=id}}}
  events.onPointerDown({...pointer,isPrimary:false})
  events.onPointerDown({...pointer,button:2})
  assert.equal(held,false)
  assert.equal(captured,undefined)
  for(const name of ['onPointerUp','onLostPointerCapture','onPointerCancel','onBlur']){
    events.onPointerDown(pointer)
    assert.equal(captured,6)
    assert.equal(held,true)
    events[name]()
    events.onClick({detail:1})
    assert.equal(held,false)
  }
})

test('holding Space or Enter peeks without scrolling or activating repeatedly',()=>{
  let held=false,prevented=0
  const events=holdEvents(v=>{held=typeof v==='function'?v(held):v})
  const preventDefault=()=>prevented++
  events.onKeyDown({key:'f',type:'keydown',preventDefault})
  assert.equal(prevented,0)
  for(const key of [' ','Enter']){
    events.onKeyDown({key,type:'keydown',preventDefault})
    assert.equal(held,true)
    events.onBlur()
    events.onKeyDown({key,type:'keydown',repeat:true,preventDefault})
    assert.equal(held,false)
    events.onKeyUp({key,type:'keyup',preventDefault})
    assert.equal(held,false)
  }
  assert.equal(prevented,6)
  events.onClick({detail:0})
  assert.equal(held,true)
  events.onClick({detail:0})
  assert.equal(held,false)
})

const origin='vela://app'
function frame(original) {
  let handler
  const scrolls=[],parent={}
  runInNewContext('('+installScroll.toString()+')('+JSON.stringify(origin)+','+original+')',{
    parent,scrollX:-6,scrollY:954,scrollTo:opts=>scrolls.push({...opts}),
    addEventListener(name,fn){assert.equal(name,'message');handler=fn}
  })
  return {scrolls,postMessage(data,_,ports=[],overrides={}){
    handler({data,ports,source:parent,origin,stopImmediatePropagation(){},...overrides})
  }}
}

test('comparison copies only scroll coordinates once, only toward the original',{timeout:3000},async()=>{
  const draft=frame(false),original=frame(true)
  const {promise,resolve}=Promise.withResolvers()
  const dispose=alignOriginal(draft,{postMessage(...args){original.postMessage(...args);resolve()}})
  await promise
  dispose()
  assert.deepEqual(original.scrolls,[{left:-6,top:954,behavior:'instant'}])
  assert.deepEqual(draft.scrolls,[])
})

test('other windows, invalid data and stale scroll requests cannot move a preview',async()=>{
  const draft=frame(false),original=frame(true)
  const malformed=[[1,'0'],[NaN,2],[Infinity,0],[1,2,3],{top:3},null]
  for(const value of malformed)original.postMessage({velaBefore:value})
  for(const override of [{source:{}},{origin:'null'}]){
    original.postMessage({velaBefore:[9,7]},'*',[],override)
    draft.postMessage({velaBefore:'offset'},'*',[{postMessage:()=>assert.fail()}],override)
  }
  draft.postMessage({velaBefore:[1,2]})
  alignOriginal(draft,original)()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(original.scrolls,[])
  assert.deepEqual(draft.scrolls,[])
})
