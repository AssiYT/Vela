import test from 'node:test'
import {parse} from 'acorn'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'
import {compiledPage} from '../server/compiled-page.mjs'
import {checkRequestedPage} from '../server/page-qa.mjs'
import {bundle} from '../server/bundle.mjs'
import {locate} from '../server/locate.mjs'

const source=[
  "import {useState} from 'react'",
  "import records from './records'",
  "import {bump} from './flow'",
  'export default function App(){',
  ' const [n,setN]=useState(0)',
  ' return <main><button onClick={()=>setN(bump(n))}>More</button>',
  ' <output>Count {n}</output><footer>{records.length}</footer></main>',
  '}'
].join('\n')
const edit={edits:[{path:'math.ts',find:'value - 1',replace:'value + 1'}]}
const answer=JSON.stringify(edit)
const target=[{op:'click',name:'More'},{op:'visible',text:'Count 1'}]
const prompt='Fix this check on the current page.\nTry: click "More" → see "Count 1"'
// Stand in for V8 by finding the spans of the user callback and the
// subtraction function in the real generated bundle. The renderer test uses
// the actual profiler. Neither path passes file names to the server.
function ranges(preview){
  const code=preview.bundles['App.tsx'].code
  const queue=[parse(code,{ecmaVersion:'latest'})],found=[]
  while(queue.length){
    const node=queue.pop()
    if(node.type==='ArrowFunctionExpression'&&node.start>code.lastIndexOf('sample')&&
       (node.body.type==='CallExpression'||node.body.operator==='-'&&node.body.right.value===1))
      found.push([0,node.start,node.end])
    for(const child of Object.values(node))if(child&&typeof child==='object')queue.push(child)
  }
  assert.ok(found.length>=2)
  return found
}
function project(t,large=false){
  const root=mkdtempSync(join(tmpdir(),'vela-checked-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  const put=(p,body)=>writeFileSync(join(root,p),body)
  put('App.tsx',source)
  put('math.ts','export const delta=(value:number)=>value - 1')
  put('records.ts','export default '+JSON.stringify(['sample'.repeat(large?4100:4)]))
  put('flow.ts',"export {delta as bump} from './math'")
  put('other.ts','export const unrelated = "not part of this UI"')
  const workspace=new Workspace(root)
  const signal=new AbortController().signal
  const responses=[],messages=[],visits=[]
  const tryPage=async(files,steps,_,{width,preview,coverage})=>{
    visits.push({width,tracked:coverage?.at})
    assert.equal(preview.entry,'App.tsx')
    assert.ok(!Object.hasOwn(files,'other.ts'))
    assert.deepEqual(steps,target)
    return files['math.ts'].includes('value + 1')?{count:2}:{count:1,reason:'not-visible',ranges:coverage?ranges(preview):undefined}
  }
  const run=options=>runAgent({workspace,model:'fixture',prompt,mode:'auto',check,signal,tryPage,
    infer:async(_model,msg)=>{
      messages.push(structuredClone(msg))
      const packet=responses.shift()??answer
      return typeof packet==='string'?{text:packet,stats:{stop:'stop'}}:packet
    },...options})
  return {put,workspace,signal,responses,messages,visits,tryPage,run}
}

test('action coverage selects a nested state update through a re-export, excluding 24KB of unrelated data',async t=>{
  const f=project(t,true)
  const reply=await f.run()
  assert.match(reply,/Staged a repair in math.ts/)
  assert.deepEqual(f.visits,[390,1040,390,390,1040].map((width,i)=>({width,tracked:i===2?0:undefined})))
  assert.equal(f.messages.length,1)
  const msg=f.messages[0][1].content
  assert.match(msg,/math\.ts:\nexport const delta/)
  assert.match(msg,/"lines":\[6\]/)
  assert.doesNotMatch(msg,/sample|unrelated|vela\.clicked|jsxDEV/)
  assert.deepEqual(f.workspace.changes().map(c=>c.path),['math.ts'])
})

test('an invalid execution range cannot select a source in an oversized app',async t=>{
  const f=project(t,true)
  const reply=await f.run({tryPage:async()=>({count:1,reason:'not-visible',ranges:[[0,-5,50],[0,30,1e9],[2,50,80]]})})
  assert.match(reply,/too large/)
  assert.equal(f.messages.length,0)
  assert.deepEqual(f.workspace.changes(),[])
})

test('an incomplete second viewport is not usable evidence for an edit',async t=>{
  const f=project(t)
  const result=await checkRequestedPage(f.workspace,target,async(_f,_s,_a,{width})=>
    width===390?{count:1,reason:'not-visible'}:null,f.signal)
  assert.equal(result.ok,false)
  assert.equal(result.fixable,undefined)
  assert.match(result.detail,/1040 px/)
})

test('a shadowing import created after compilation invalidates the whole walkthrough',async t=>{
  const f=project(t)
  const compiled=await compiledPage(f.workspace,f.workspace.list(),f.signal)
  assert.ok(compiled.paths.includes('math.ts'))
  f.put('math.js','export const delta=x=>x')
  assert.throws(compiled.validate,/resolution changed/)
})

test('an out-of-band edit to a proposed new import invalidates the proof before acceptance',async t=>{
  const f=project(t)
  f.put('new.ts','export const replacement=(n:number)=>n+1')
  f.responses.push(JSON.stringify({edits:[{path:'flow.ts',find:"export {delta as bump} from './math'",replace:"export {replacement as bump} from './new'"}]}))
  const old=[{op:'click',name:'Clear'},{op:'visible',text:'Cleared'}]
  const previous={entry:'App.tsx',paths:['App.tsx','records.ts','flow.ts','math.ts'],steps:old}
  let changed=false
  const response=await f.run({previous,tryPage:async(files,steps)=>{
    if(steps[0].name==='Clear'){
      if(files['new.ts']&&!changed){changed=true;f.put('new.ts','export const replacement=()=>0')}
      return {count:2}
    }
    return files['new.ts']?{count:2}:{count:1,reason:'not-visible'}
  }})
  assert.equal(changed,true)
  assert.match(response,/changed|did not pass/)
  assert.deepEqual(f.workspace.changes(),[])
})

test('a prose/code mixture triggers one new proposal, never an extracted or competing command',async t=>{
  const preface='Consider this:\n~~~typescript\nvalue + 1\n~~~\n'.replaceAll('~','\x60')
  const block='\x60\x60\x60json\n'+answer+'\n\x60\x60\x60'
  const f=project(t)
  f.responses.push(preface+block,answer)
  assert.match(await f.run(),/Staged a repair/)
  assert.equal(f.messages.length,2)
  assert.match(f.messages[1].at(-1).content,/No edit was accepted/)
  for(const first of [preface+block+'\n'+block,JSON.stringify({answer:'cancel'})+'\n'+block,
    {text:preface+block,stats:{stop:'length'}},JSON.stringify({edits:[{...edit.edits[0],path:'other.ts'}]})]){
    const rejected=project(t)
    rejected.responses.push(first,answer)
    await rejected.run()
    assert.equal(rejected.messages.length,1)
    assert.deepEqual(rejected.workspace.changes(),[])
  }
})

test('the compiled picker ignores source tags found only in comments',async t=>{
  const f=project(t)
  const fake='// <button>Never rendered</button>'
  f.put('App.tsx',fake+'\n'+source)
  const w=f.workspace
  const result=await bundle({read:p=>w.inspect(p)},'App.tsx',{mount:true,traceWorkspace:w})
  assert.deepEqual(locate(w,{selector:'button',source:{id:result.trace,file:'App.tsx',line:1,column:4}}),[])
})
