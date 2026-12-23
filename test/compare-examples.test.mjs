import test from 'node:test'
import assert from 'node:assert/strict'
import {compareExamples} from '../server/compare-examples.mjs'
import {runLocalExamples} from '../server/request-examples.mjs'
import {directExamples} from '../server/journey.mjs'

const before='export function minutes(n){return n}'
const after='export function minutes(n){return Math.floor(n/60)}'
const file='src/clock.js'
const report='Fix '+file+'.\nminutes(90)\nExpected: 1\nActual: 90'
function fixture(first=before,next=after,path=file){
  const c={before:first,after:next,path}
  const ctl=new AbortController()
  const w={
    changes:()=>[{...c}],
    readOriginal:p=>{assert.equal(p,path);return first},
    inspect:p=>{assert.equal(p,path);return c.after},
    indexStamp:()=>null
  }
  const compare=(call,extra)=>compareExamples(w,{path,call,...extra},ctl.signal)
  return {c,ctl,w,compare}
}

test('Review suggests a call without running project code or disclosing its answer',async()=>{
  const {w,compare}=fixture()
  assert.deepEqual(await compare(undefined,{report}),{call:'minutes(90)'})
  assert.deepEqual(await compare(),{call:''})
  for(const other of ['src/other.js','src/clock.js and src/other.js','']){
    assert.deepEqual(await compare(undefined,{report:report.replace(file,other)}),{call:''})
  }
  const suite='src/clock.test.js'
  w.indexStamp=p=>[file,suite].includes(p)?1:null
  w.editorSnapshot=p=>{
    assert.equal(p,suite)
    return {content:'import {minutes} from "./clock.js"\nit("example",()=>{expect(minutes(120)).toBe(2)})'}
  }
  assert.deepEqual(await compare(),{call:'minutes(120)',testPath:suite})
})

test('Review suggests one function across grouped examples, never guesses between exports',async()=>{
  const {w,compare}=fixture()
  const suite='src/clock.test.js'
  const table='test.each([[60,1],[90,1],[120,2],[180,3],[240,4],[300,5],[360,6]])("convert", (n,want)=>{expect(minutes(n)).toBe(want)})'
  let content='import {minutes} from "./clock.js"\n'+table
  w.indexStamp=p=>[file,suite].includes(p)?1:null
  w.editorSnapshot=p=>{assert.equal(p,suite);return {content}}
  assert.deepEqual(await compare(),{call:'minutes(60)',testPath:suite})
  content='import {minutes,seconds} from "./clock.js"\n'+table+'\nit("seconds",()=>{expect(seconds(1)).toBe(60)})'
  assert.deepEqual(await compare(),{call:''})
  assert.deepEqual(await compare(undefined,{report}),{call:'minutes(90)'})
})

test('old and new results draft effective local checks, with the supplied call first',async()=>{
  const {w,compare,ctl}=fixture()
  const {rows}=await compare('minutes(90)')
  assert.ok(rows.length>1&&rows.length<=8)
  const [main]=rows
  assert.deepEqual([main.call,main.before.text,main.after.text,main.changed],['minutes(90)','90','1',true])
  assert.equal(rows.find(r=>r.call==='minutes(0)').changed,false)
  assert.equal(rows.find(r=>r.call==='minutes(-1)').after.text,'-1')
  for(const key of ['before','after']){
    const trial=directExamples(main[key].prompt,'auto')
    assert.equal(trial.file,file)
    const result=await runLocalExamples(w,trial,ctl.signal)
    assert.equal(result.ok,key==='after')
    if(!result.ok)assert.ok(result.fixable)
  }
  assert.equal(new Set(rows.map(r=>r.call)).size,rows.length)
})

test('object comparison agrees with Try, including nested objects and array ordering',async()=>{
  const {compare}=fixture('export const f=n=>[{a:n,b:1},2]','export const f=n=>n?[{b:1,a:n},2]:[2,{b:1,a:n}]')
  const {rows}=await compare('f(1)')
  assert.equal(rows[0].changed,false)
  assert.equal(rows.find(r=>r.call==='f(0)').changed,true)
})

test('oversized auxiliary results are omitted without invalidating the requested input',async()=>{
  const {compare}=fixture(before,'export const minutes=n=>n?n:"a".repeat(900)')
  const {rows,skipped}=await compare('minutes(2)')
  assert.equal(skipped,1)
  assert.equal(rows[0].call,'minutes(2)')
  assert.ok(!rows.some(r=>r.call==='minutes(0)'))
  await assert.rejects(compare('minutes(0)'),/Could not compare/)
})

test('inputs are literal, bounded, and vary one argument per nearby example',async()=>{
  const fn='export function same(a,b,c,d){return [a,b,c,d]}'
  const {compare}=fixture(fn,fn+' ')
  const args=['ab',true,[2,3],{a:1,b:2}]
  const {rows}=await compare('same("ab",true,[2,3],{"a":1,"b":2})')
  assert.equal(rows.length,8)
  for(const [i,r] of rows.entries()){
    assert.equal(r.changed,false)
    const values=JSON.parse(r.before.text)
    assert.equal(values.filter((v,j)=>JSON.stringify(v)!==JSON.stringify(args[j])).length,i?1:0)
  }
  for(const text of ['','minutes(1+2)','minutes(alert())','minutes(1);foo()','minutes(2)\nminutes(3)',
    'minutes(2) → 1','minutes({"k":2,"k":1})','minutes({"__proto__":{}})','minutes(1e800)',
    'minutes(-0)','minutes(9007199254740992)','minutes("'+ 'x'.repeat(540)+'")',{},null]){
    await assert.rejects(compare(text),/Enter one/)
  }
})

test('a thrown Error, undefined, and JSON null remain different',async()=>{
  const {compare}=fixture('export function act(){throw new Error("private message")}', 'export const act=()=>null')
  const {rows}=await compare('act()')
  assert.equal(rows.length,1)
  assert.deepEqual(rows[0].before,{note:'threw'})
  assert.equal(rows[0].after.text,'null')
  assert.ok(rows[0].after.prompt)
  const {rows:other}=await fixture('export function act(){}','export const act=()=>null').compare('act()')
  assert.deepEqual(other[0].before,{note:'undefined'})
})

test('an unsupported neighbor is counted separately and cannot hide an invalid primary call',async()=>{
  const {compare}=fixture('export const frac=n=>n%1+1','export const frac=n=>n%1')
  const result=await compare('frac(3.5)')
  assert.equal(result.rows[0].after.text,'0.5')
  assert.ok(result.skipped>0)
  assert.ok(!result.rows.some(t=>t.call==='frac(-1)'))
  await assert.rejects(compare('frac(-1)'),/Could not compare/)
})

test('TypeScript works for erasable declarations and calls a named export only',async()=>{
  const {compare}=fixture('export const one=1\nexport function count(n:number){return n}',
    'export const one=2\nexport function count(n:number){return n+1}','src/num.ts')
  const {rows}=await compare('count(2)')
  assert.equal(rows[0].before.text,'2')
  assert.equal(rows[0].after.text,'3')
})

test('check both revisions and disk identity, including cancellation during comparison',async()=>{
  for(const path of ['test.d.ts','x.test.js','x.spec.mts','../math.js','main.py']){
    await assert.rejects(fixture(before,after,path).compare('minutes(1)'),/Choose a changed/)
  }
  for(const [first,last] of [[null,after],[before,null],[before,before]]){
    await assert.rejects(fixture(first,last).compare('minutes(1)'),/two versions/)
  }
  const a=fixture()
  a.w.readOriginal=()=>before+' '
  await assert.rejects(a.compare('minutes(90)'),/changed/)
  const b=fixture()
  const job=b.compare('minutes(90)')
  b.c.after=before
  await assert.rejects(job,/changed/)
  const c=fixture()
  const pending=c.compare('minutes(90)')
  c.ctl.abort(Error('Cancelled'))
  await assert.rejects(pending,/Cancelled/)
})

test('a symmetric call counter cannot suggest a result that changes in isolation',async()=>{
  const {compare}=fixture(before,'let n=0;export function minutes(x){return (n++>>1)%2}')
  await assert.rejects(compare('minutes(false,false)'),/Could not compare/)
})

test('stateful or unsupported code cannot produce apparent equivalence',async()=>{
  for(const source of [
    'let n=0;export const minutes=()=>n++',
    'let x;export const minutes=n=>x??=n',
    'export const minutes=n=>Date.now()',
    'export function minutes(n){n.push(2);return n}',
    'import {n} from "./other.js"\nexport const minutes=()=>n',
    'export const minutes=n=>fetch(n)',
    'export const minutes=n=>Number.NaN',
    'export const minutes=n=>1n',
    'export const minutes=n=>"a".repeat(900)',
    'export const minutes=n=>"\\u202e"',
    'export const minutes=n=>{while(true){}}'
  ]){
    const {compare}=fixture(before,source)
    await assert.rejects(compare(source.includes('n.push')?'minutes([2])':'minutes(60)'),/Could not compare/)
  }
})
