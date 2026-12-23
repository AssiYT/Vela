import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from '../server/checks.mjs'
import { runAgent } from '../server/agent.mjs'

const source='export function groupRows(rows){ return rows }'
function inspect(files, before={}, touched) {
  const changes=Object.entries(files).map(([path,after])=>({path,after,before:before[path]??null}))
  return check({
    changes:()=>changes,
    list(){ throw Error('Must not walk the repository') },
    read(){ throw Error('Must not load unrelated code') }
  },touched&&new Set(touched))
}
async function clean(files,before,touched) {
  const result=await inspect(files,before,touched)
  assert.equal(result.ok,true,result.detail)
  assert.doesNotMatch(result.detail,/binding checks unavailable/i)
}

test('flags unbound calls in staged siblings with a mapped position and import suggestion',async()=>{
  const files={'src/format.js':source,'src/view.js':'export function view(rows){\n  return groupRows(rows)\n}'}
  const bad=await inspect(files)
  assert.equal(bad.ok,false,bad.detail)
  assert.match(bad.detail,/src\/view\.js:2:10 groupRows\(\).*import \{ groupRows \} from "\.\/format\.js"/)
  await clean({...files,'src/view.js':"import { groupRows } from './format.js';\n"+files['src/view.js']})
})

test('esbuild resolves function parameters, declarations, local destructuring, block scope and catches',async()=>{
  const code=`export function local(groupRows){ return groupRows([]) }
    export function hoisted(){ return groupRows(); function groupRows(){} }
    export function object({groupRows}){ return groupRows([]) }
    export function inner(f) {
      {const groupRows=f; groupRows()}
      try {f()} catch(groupRows) { groupRows() }
      return [1].map(groupRows=>groupRows())
    }`
  await clean({'helper.mjs':source,'view.mjs':code})
  const result=await inspect({'helper.mjs':source,'view.mjs':code+'\nexport const bad = groupRows()'})
  assert.equal(result.ok,false,result.detail)
  assert.match(result.detail,/groupRows\(\) has no local binding/)
})

test('detects an import removed in this edit and ignores a pre-existing free call',async()=>{
  const code='export const result = groupRows([])'
  const files={'helper.js':source,'view.js':code+'\n'}
  await clean(files,{'view.js':code})
  const removed=await inspect(files,{'view.js':"import { groupRows } from './helper.js';\n"+code})
  assert.equal(removed.ok,false,removed.detail)
})

test('keeps global functions, probes, property accesses and inert syntax out of repair',async()=>{
  await clean({
    'helpers.js':source+'; export const fetch=()=>0, alert=()=>0, requestAnimationFrame=()=>0, require=()=>0',
    'client.js':`export function display(obj) {
      /* groupRows() */ const text = "groupRows()";
      /groupRows\\(/.test(text)
      obj.groupRows([])
      if (typeof groupRows === 'function') groupRows([])
      fetch('/local')
      alert(text)
      requestAnimationFrame(()=>{})
    }`
  })
  for(const setup of ['/* global groupRows */','globalThis.groupRows = () => 1','window["groupRows"] = () => 1']){
    await clean({'shared.js':source, 'main.js':setup+'\nexport const result=groupRows()'})
  }
})

test('only considers unique named exports from staged ES module siblings',async()=>{
  const call='export const value = groupRows([])'
  await clean({'helpers.js':source, 'other.js':source,'app.js':call})
  await clean({'src/helpers.js':source, 'app.js':call})
  await clean({'helpers.js':source, 'globals.js':'groupRows([])'})
  await clean({'helpers.js':'export default function groupRows(){}','app.js':call})
  await clean({'helpers.js':source, 'app.js':call},{},['helpers.js'])
  const result=await inspect({'helpers.js':'const fn=()=>1; export {fn as groupRows}', 'app.jsx':'export const view = <b>{groupRows()}</b>'},{},['app.jsx'])
  assert.equal(result.ok,false,result.detail)
  assert.match(result.detail,/helpers\.js/)
})

test('a syntax error takes precedence and an unambiguous cross-file import never executes',async()=>{
  const bad=await inspect({'lib.js':source,'app.js':'export const result=groupRows(]'})
  assert.equal(bad.ok,false)
  assert.doesNotMatch(bad.detail,/binding/)
  await clean({'lib.js':source+'\nthrow Error("must never execute")','app.js':"import {groupRows as render} from './lib.js'; export const value=render([])"})
})

test('Auto mode can repair a newly missing binding using only the static diagnostic',async()=>{
  let files=new Map()
  const workspace={
    list:()=>[...files.keys()],
    read:path=>files.get(path),
    stageBatch:items=>{files=new Map([...files,...items.map(({path,content})=>[path,content])])},
    changes:()=>[...files].map(([path,after])=>({path,after,before:null}))
  }
  const app='export const caption = rows => groupRows(rows)'
  let turn=0
  await runAgent({workspace,check,mode:'auto',prompt:'Add a row grouping helper and a caption formatter.',
    infer:async(_model,messages)=>{
      turn++
      const edits=turn===1?[{path:'helper.js',content:source},{path:'caption.js',content:app}]
        :[{path:'caption.js',content:"import {groupRows} from './helper.js'\n"+app}]
      if(turn===2)assert.match(messages.at(-1).content,/groupRows\(\).*no local binding.*helper\.js/)
      return {text:JSON.stringify({edits})}
    }
  })
  assert.equal(turn,2)
  assert.equal((await check(workspace)).ok,true)
})

