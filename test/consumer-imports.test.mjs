import {test} from 'node:test'
import assert from 'node:assert/strict'
import {check} from '../server/checks.mjs'
import {runAgent} from '../server/agent.mjs'

const source = 'export const ready = true'
const rename = 'export const start = true'
const uses = "import {ready as active} from './api.js'; console.log(active)"

async function inspect({path='api.js', before=source, after=rename, caller=uses,
  file='app.js', pending=[], extra={}, guarded=false, seen=[file]} = {}) {
  const reads=[]
  const context = {
    pending, seen:new Set(seen), paths:new Set([file,path,...Object.keys(extra)]),
    read(name) {
      reads.push(name)
      if (guarded || name !== file) throw Error('File changed or unavailable')
      return caller
    }
  }
  const result = await check({
    changes:()=>[{path,before,after}],
    read(name) { reads.push(name); return extra[name] ?? (name===file ? caller : null) }
  },new Set([path]),context)
  return {...result,reads}
}

test('a current ESM caller loses a previously exported binding, including aliases and explicit re-exports',async()=>{
  for (const options of [
    {},
    {before:'const local=1; export {local as ready}',caller:"export {ready as active} from './api.js'"},
    {before:'export default 1',caller:"import ready from './api.js'; console.log(ready)"},
    {file:'app.ts',path:'api.ts',before:'export const ready: boolean=true'},
    {path:'api/index.js',caller:uses.replace('./api.js','./api')},
    {before:'export const initial=true',pending:[{path:'api.js',after:source}]}
  ]) {
    const result = await inspect(options)
    assert.equal(result.ok,false,result.detail)
    assert.match(result.detail,/app\.[jt]s:1:.*No matching export.*api.*(ready|default)/)
  }
})

test('no repair for existing failures, ambiguous providers or unproved previous exports',async()=>{
  for (const options of [
    {before:'export const other=1'},
    {before:'export const ready=;'},
    {before:'module.exports={ready:true}'},
    {before:'export * from "./unknown.js"'},
    {pending:[{path:'api.js',after:'export const initial=true'}]},
    {after:'const start=true; export {start as ready}'},
    {caller:"import * as p from './api.js'; p.ready?.()"},
    {caller:uses.replace('./api.js','@/api')},
    {caller:uses.replace('./api.js','./api'),extra:{'api.vue':'<template/>'}},
    {extra:{'api.ts':source}},
    {caller:"import type {ready} from './api.js'; const active:ready=true",file:'app.ts'},
    {caller:uses+'; const active=0'},
    {caller:"import {other} from './api.js'; function apply(ready){ return ready() }; console.log(other)",
      before:'export const other=1, ready=true',after:'export const other=1, start=true'}
  ]) {
    const result=await inspect(options)
    assert.equal(result.ok,true,result.detail)
  }
})

test('only rechecks complete reads, with no lookup of other dependencies and no stale or guarded caller',async()=>{
  const hidden=await inspect({seen:[]})
  assert.equal(hidden.ok,true)
  assert.deepEqual(hidden.reads,[])
  const locked=await inspect({guarded:true})
  assert.equal(locked.ok,true)
  assert.deepEqual(locked.reads,['app.js'])
  const result=await inspect({caller:"import './private.js'; "+uses})
  assert.equal(result.ok,false,result.detail)
  assert.deepEqual(result.reads,['app.js'])
})

test('a cycle does not hide a missing export or turn a preserved one into a failure',async()=>{
  const caller=uses+'; export const tag=1'
  const cycle="import {tag} from './app.js'; export const label=()=>tag;"
  for (const tail of [source,rename]) {
    const result=await inspect({caller,before:cycle+source,after:cycle+tail})
    assert.equal(result.ok,tail===source,result.detail)
  }
})

test('a malformed context file cannot hide a directly broken staged import',async()=>{
  const workspace={changes:()=>[
    {path:'api.js',before:source,after:rename},
    {path:'direct.js',before:null,after:uses}
  ]}
  const result=await check(workspace,new Set(['api.js','direct.js']),{
    pending:[],seen:new Set(['broken.js']),paths:new Set(['api.js','direct.js','broken.js']),
    read:()=>uses+'; const invalid=;'
  })
  assert.equal(result.ok,false,result.detail)
  assert.match(result.detail,/direct\.js.*No matching export/)
})

test('a broken caller prompts one repair in an agent turn, but partial and stale reads do not',async()=>{
  for (const kind of ['full','partial','stale']) {
    const files = {'api.js':source,'app.js':uses+(kind==='partial'?'\n// '+'.'.repeat(60000):'')}
    let after, attempts=0
    const workspace={
      list:()=>Object.keys(files),search:()=>[],
      read:file=>file==='api.js' ? after??source : files[file],
      changes:()=>after?[{path:'api.js',before:source,after}]:[],
      stageBatch:items=>{after=items[0].content}
    }
    await runAgent({workspace,check,model:'fixture',prompt:'Rename ready in api.js and keep app.js working.',
      infer:async(_model,messages,opts)=>{
        if (++attempts===2) assert.match(messages.at(-1).content,/No matching export/)
        if (kind==='stale') files['app.js']+='\n// external update'
        const content=attempts===1 ? rename : rename+'; export {start as ready}'
        const text=JSON.stringify({edits:[{path:'api.js',content}],summary:'Updated.'})
        opts.delta(text)
        return {text,stats:{ms:5}}
      }
    })
    assert.equal(attempts,kind==='full'?2:1,kind)
    if (kind==='full') assert.match(after,/as ready/)
  }
})
