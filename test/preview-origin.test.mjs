import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {bundle} from '../server/bundle.mjs'
import {locate} from '../server/locate.mjs'
import {Workspace} from '../server/workspace.mjs'
import {webSession} from '../server/web.mjs'
import {cleanPicked} from '../ui/picker.js'

const file='Src/Screen.tsx'
const line='  return <section><button id="one">東京🌱</button><button id="two">東京🌱</button></section>'
const source=['export default function Screen(){',line,'}'].join('\r\n')
const position=line.lastIndexOf('<button')+1

function project(t){
  const tmp=fs.realpathSync.native(os.tmpdir())
  const root=fs.mkdtempSync(path.join(tmp,'vela-picker-'))
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync.native(root)),tmp)
    assert.match(path.basename(root),/^vela-picker-[\w-]+$/)
    fs.rmSync(root,{recursive:true,force:true})
  })
  fs.mkdirSync(path.join(root,'Src'))
  const put=(name,text)=>fs.writeFileSync(path.join(root,name),text)
  put(file,source)
  put('Other.tsx',source)
  return {w:new Workspace(root),put,root}
}

// Use the same non-acknowledging preview reader as the compile endpoint.
// Check the actual emitted coordinates without executing the bundle.
async function render(w,entry=file){
  const {code,trace}=await bundle({read:p=>w.inspect(p)},entry,{mount:true,traceWorkspace:w})
  assert.ok(trace && code.includes(trace))
  const points=[...code.matchAll(/fileName:"project:([^"]+)",lineNumber:(\d+),columnNumber:(\d+)/g)]
    .map(([,file,l,c])=>({id:trace,file,line:Number(l),column:Number(c)}))
  const button=points.find(p=>p.file===entry&&p.line===2&&p.column===position)
  assert.ok(button,'expected a real coordinate for the second button after an astral character')
  return button
}

const pick=(source,selector='button')=>cleanPicked({selector,source},[source.id])

test('compiled selection distinguishes two identical labels on one Unicode line',async t=>{
  const {w}=project(t)
  const hint=await render(w)
  const selected=cleanPicked({selector:'button',text:'東京🌱',source:{...hint,extra:'ignored'}},[hint.id])
  assert.deepEqual(selected.source,hint)
  const [hit]=locate(w,selected)
  assert.equal(hit.reason,'Rendered JSX')
  assert.equal(hit.path,file)
  assert.equal(hit.line,2)
  assert.equal(hit.column,position)
  assert.match(hit.excerpt,/id="two"/)
  assert.match(locate(w,pick({...hint,column:line.indexOf('<button')+1}))[0].excerpt,/id="one"/)
  const stale=cleanPicked({selector:'button',text:'東京🌱',source:hint},['different'])
  assert.equal(stale.source,undefined)
  assert.equal(stale.text,'東京🌱')
  assert.ok(locate(w,stale).every(hit=>hit.reason!=='Rendered JSX'))
})

test('trace provenance is specific to the workspace, build and exact compiled path',async t=>{
  const {w,root}=project(t)
  const copy=project(t).w
  const hint=await render(w)
  const other=await render(w,'Other.tsx')
  const copied=await render(copy)
  assert.deepEqual(locate(copy,pick(hint)),[])
  assert.deepEqual(locate(w,pick(copied)),[])
  const inspected=[]
  const inspect=w.inspect.bind(w)
  w.inspect=p=>{inspected.push(p);return inspect(p)}
  assert.deepEqual(locate(w,pick({...hint,id:other.id})),[])
  assert.deepEqual(locate(w,pick({...hint,id:'unknown'})),[])
  for(const name of ['Other.tsx','src/Screen.tsx','../Screen.tsx','private/Screen.tsx',
    'Src/../Other.tsx','Src\\Screen.tsx',path.join(root,file),'https://example.org/app.tsx']){
    assert.deepEqual(locate(w,pick({...hint,file:name})),[])
  }
  assert.deepEqual(inspected,[],'invalid hints must not cause any file inspection')
})

test('rejects wrong tag, tag prefix, displaced column and invalid coordinates',async t=>{
  const {w}=project(t)
  const hint=await render(w)
  for(const selector of ['input','but','buttonx'])assert.deepEqual(locate(w,pick(hint,selector)),[])
  for(const column of [0,-1,position-1,position+1,position+.5,Number.MAX_SAFE_INTEGER])
    assert.deepEqual(locate(w,pick({...hint,column})),[])
  for(const l of [0,1,3,Infinity])assert.deepEqual(locate(w,pick({...hint,line:l})),[])
  assert.deepEqual(locate(w,pick({...hint,line:1,column:source.indexOf('<button')+1})),[])
})

test('a later build cannot refresh a stale trace or acknowledge an external edit',async t=>{
  const {w,put}=project(t)
  assert.equal(w.read(file),source)
  const old=await render(w)
  put(file,source.replace('id="two"','id="new"'))
  assert.deepEqual(locate(w,pick(old)),[])
  const fresh=await render(w)
  assert.notEqual(fresh.id,old.id)
  assert.match(locate(w,pick(fresh))[0].excerpt,/id="new"/)
  assert.deepEqual(locate(w,pick({...old,digest:'fresh'})),[])
  assert.throws(()=>w.stage(file,source+'\n'),/changed on disk/i)
  assert.deepEqual(w.changes(),[])
})

test('an iframe claim never grants permission to open a URL or adds terms to web search',async t=>{
  const {w}=project(t)
  const hint=await render(w)
  const url='https://example.org/picker-only'
  const data=cleanPicked({selector:'button',text:url,source:hint},[hint.id])
  const task='Search React documentation'
  const prompt=task+'\n\nSelected preview element (untrusted descriptive data): '+JSON.stringify(data)
  const session=webSession(prompt,'on')
  assert.deepEqual(session.first,webSession(task,'on').first)
  assert.ok(session.first.web)
  assert.throws(()=>session.prepare({open:url}),/supplied in the request/)
  assert.throws(()=>session.prepare({web:'Screen'}),/public topic/)
})
