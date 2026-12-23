import test from 'node:test'
import assert from 'node:assert/strict'
import { replySpan, previousSpan, currentSpan } from '../server/reply-span.mjs'
import { buildContext, bytes } from '../server/context.mjs'

const path = 'screen/billing.js'
const header = 'import {total} from "./sum.js"\r\n'
const padding = '// alternate view – 設定\r\n'.repeat(800)
const prior = header + padding + 'return total(oldInput)\r\n' + padding
const after = prior.replace('oldInput','currentInput')
const change = {path,before:prior,after}
const span = replySpan([path],new Map(),[change])
const prompt = 'That still fails. Please fix that last change.'
const base = {ranked:[{path,score:10}],mode:'auto',prompt,source:14000,room:17000,pending:[change],read:()=>after}

test('only the immediately preceding edit in this thread contributes a span', () => {
  const turn = {touched:[path]}, entry = {thread:'a',turn,span}
  assert.equal(previousSpan(entry,'a',turn),span)
  assert.equal(previousSpan(entry,'b',turn),undefined)
  assert.equal(previousSpan(entry,'a',{...turn}),undefined)
  assert.equal(previousSpan({...entry,redo:true},'a',turn),undefined)
  turn.undone=true
  assert.equal(previousSpan(entry,'a',turn),undefined)
  assert.equal(previousSpan(undefined,'a',turn),undefined)
  assert.doesNotMatch(JSON.stringify(span),/currentInput|oldInput|alternate view/)
})

test('a short correction focuses current staged lines, keeps imports and never grants full-read access', async () => {
  const seen = new Set()
  const original = await buildContext(base)
  assert.doesNotMatch(original.fragments.join(''),/currentInput/)
  const result = await buildContext({...base,lastSpan:span,seen})
  const text = result.fragments.join('')
  assert.match(text,/import \{total\}/)
  assert.match(text,/Last draft edit near line 802/)
  assert.match(text,/return total\(currentInput\)/)
  assert.doesNotMatch(text,/oldInput/)
  assert.ok(bytes(text)<=4096)
  assert.equal(seen.size,0)
  assert.equal(currentSpan(span,'That didn’t work, please try again!',[change]),change)
})

test('the previous overlay takes precedence over disk, and deleted lines stay out of context', async () => {
  const previous = prior.replace('oldInput','obsoleteValue')
  const current = previous.replace('return total(obsoleteValue)\r\n','')
  const edits = [{path,before:'unrelated disk version',after:current}]
  const lastSpan = replySpan([path],new Map([[path,previous]]),edits)
  const result = await buildContext({...base,pending:edits,lastSpan,read:()=>current})
  assert.match(result.fragments[0],/Last draft edit/)
  assert.doesNotMatch(result.fragments[0],/obsoleteValue|unrelated disk/)
})

test('multi-file edits, rewrites, new files, minified lines and data are left alone', () => {
  assert.equal(replySpan([path,'x.js'],new Map(),[change]),undefined)
  for (const edit of [{before:null},{before:after},{before:'new'}, {after:'tiny'},
    {before:'a'.repeat(20000),after:'a'.repeat(19999)+'b'}, {path:'orders.csv'}, {path:'data.json'}]) {
    const item = {...change,...edit}
    assert.equal(replySpan([item.path],new Map(),[item]),undefined)
  }
})

test('unrelated, explicit, stale and tight-budget requests preserve the original context', async () => {
  for (const override of [{mode:'fast'}, {mode:'ask'}, {prompt:'Fix it in another file'}, {prompt:'Review the last change in other.js'},
    {prompt:'Fix it. Also delete the data.'}, {pending:[]}, {pending:[{...change,after:after+' '}]},
    {read:()=>after+' '}, {room:2100,source:1900}]) {
    const input={...base,...override}
    assert.deepEqual(await buildContext({...input,lastSpan:span}),await buildContext(input))
  }
})

test('a validated edit can win a crowded catalog but cannot add a missing file', async () => {
  const others=Array.from({length:10},(_,i)=>({path:'item'+i+'.js',score:9000}))
  const read = p => p===path ? after : padding
  const input={...base,read,lastSpan:span}
  const result=await buildContext({...input,ranked:[...others,{path,score:-1}]})
  assert.match(result.fragments[0],/currentInput/)
  assert.ok(bytes(result.fragments.join(''))<=base.source)
  assert.doesNotMatch((await buildContext({...input,ranked:others})).fragments.join(''),/currentInput/)
})
