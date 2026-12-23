import test from 'node:test'
import assert from 'node:assert/strict'
import {checkRequestExamples,inspectRequestExamples} from '../server/request-examples.mjs'

const file=(code,path='calc.js')=>new Map([[path,code]])
const staged=file('export function sum(a,b){return a-b}')
const mismatch={ok:false,detail:'User example mismatch.\ncalc.js sum(2,3) expected 5, got -1'}

test('only explicit mismatches produce a diagnostic',async()=>{
  for(const prompt of [
    'sum(2,3) -> 5',
    'Fix sum. Example: sum(2, 3) → 5.',
    'Fix the addition helper so sum(2,3) must return 5.',
    'Fix calc.js. sum(2,3) should return 5.',
    'Expected result: sum(2,3) returns 5',
    'Update addition.\nExamples:\n- `sum(2, 3) => 5`\n- sum(2,0) -> 2'
  ]) assert.deepEqual(await checkRequestExamples(prompt,staged),mismatch,prompt)
  assert.equal(await checkRequestExamples('sum(2,3) -> 5',file('export const sum=(a,b)=>a+b')),null)
  assert.equal(await checkRequestExamples('Build a calculator.',staged),null)
})

test('strict JSON arguments and results support nested data, quotes, Unicode and zero arguments',async()=>{
  const module=file('export const pick=(a,b)=>({out:a[0], detail:b})','src/pick.mjs')
  const args=JSON.stringify([[{note:'x) -> "not" × 🌎'}],{ok:false,count:0,child:null}])
  const call='pick('+args.slice(1,-1)+')'
  const expected={detail:{ok:false,count:0,child:null},out:{note:'x) -> "not" × 🌎'}}
  assert.equal(await checkRequestExamples(call+' -> '+JSON.stringify(expected),module),null)
  assert.match((await checkRequestExamples(call+' -> []',module)).detail,/src\/pick\.mjs pick\(.*expected \[\], got \{"out"/)
  assert.match((await checkRequestExamples('isReady() -> false',file('export function isReady(){return null}'))).detail,/expected false, got null/)
})

test('rejects negative, qualified, contradicted, malformed, tentative or embedded examples',async()=>{
  const example='sum(2,3) -> 5'
  for(const prompt of [
    'Do not use this example: '+example,'Counterexample:\n'+example,
    'This is wrong:\n'+example,'Never produce\n'+example,'It currently returns this:\n'+example,'Bug: '+example,
    'Actual:\n'+example,'Don’t expect '+example,'Maybe:\n'+example,'Not '+example,
    'sum(2,3) should not return 5','sum(2,3) -> 5 or 6','sum(2,3) -> 5?',
    'calc.'+example,'// '+example,'> '+example,'```js\n'+example+'\n```',
    '<fit-check>\n'+example+'\n</fit-check>','Selected preview element:\n'+example,
    example+'\nsum(2,3) -> 6',example+'\nsum(3,2) -> ?',
    example+'\nother(2,3) -> 5',example+'\nsum(a, b) -> 8',
    'sum({"x":2,"x":1},3) -> 0','sum(1,2) -> {"x":1,"\\u0078":2}',
    'sum(1e800,3) -> 3','sum(2,3) -> -0','sum(9007199254740992,3) -> 2',
    'sum(2,3) -> 5 // note','sum(2,3) -> "5" + "0"', 'sum(2,3) -> null;',
    'sum(1+1,3) -> 5','sum(2,3) -> undefined','sum(2,3) -> {"__proto__":{}}',
    'sum('+'['.repeat(15)+'1'+']'.repeat(15)+',3) -> 5',Array(7).fill(example).join('\n'),
    'x'.repeat(8193)+'\n'+example
  ]) assert.equal(await checkRequestExamples(prompt,staged),null,prompt.slice(0,100))
})

test('a sole named default export must match the requested function',async()=>{
  const prompt='sum(2,3) -> 5'
  const fn='export default function sum(a,b){return a-b}'
  assert.deepEqual(await inspectRequestExamples(prompt,file(fn)),mismatch)
  assert.equal((await inspectRequestExamples(prompt,file(fn.replace('a-b','a+b'),'math.mjs')))?.ok,true)
  for (const other of [fn.replace('sum','difference'),fn.replace('sum',''),fn+';export const version=1',
    'export default (a,b)=>a-b','export default async function sum(){return 1}'])
    assert.equal(await inspectRequestExamples(prompt,file(other)),null,other)
})

test('isolated typed functions use the same examples and preserve original filenames',async()=>{
  for (const [path,source] of [
    ['lib/calc.ts','export default function sum(a:number,b:number):number{return a-b}'],
    ['lib/calc.mts','type Count = number;export const sum=(a:Count,b:Count)=>a-b'],
    ['lib/math.ts','export function sum<T extends number>(a:T,b:T){return a-b}']
  ]) {
    const prompt='sum(2,3) -> 5\nsum(0,0) -> 0'
    assert.deepEqual(await inspectRequestExamples(prompt,file(source,path)),{ok:false,detail:mismatch.detail.replace('calc.js',path)})
    assert.equal((await inspectRequestExamples(prompt,file(source.replace('a-b','a+b'),path)))?.ok,true)
  }
})

test('type stripping does not widen support to project-dependent or platform code',async()=>{
  const source='export const sum=(a:number,b:number)=>a-b'
  for(const body of ['import type {N} from "./numbers";'+source,'declare const n:number;'+source,
    'enum Mode {Add,Sub};'+source,'class Test {constructor(public n:number){}};'+source,
    'namespace Options {export const k=1};'+source,'export const sum=(a:number,b:number)=>',
    'export function sum(){return this.value}',source+';export const count=0',
    'export const sum=()=>Date.now()','export const sum=(a:number)=>a.toLocaleString("it-IT")'])
    assert.equal(await inspectRequestExamples('sum(2,3) -> 5',file(body,'calc.ts')),null,body)
  for(const path of ['calc.d.ts','calc.d.mts','calc.cts','calc.tsx'])
    assert.equal(await inspectRequestExamples('sum(2,3) -> 5',file(source,path)),null,path)
})

test('a unique script can be checked without executing or resolving its staged siblings',async()=>{
  const prompt='sum(2,3) -> 5'
  const sibling=code=>new Map([...staged,['util.js',code]])
  const unrelated='throw Error("must not run"); export const summary=1'
  assert.deepEqual(await inspectRequestExamples(prompt,sibling(unrelated)),mismatch)
  assert.deepEqual(await inspectRequestExamples(prompt,new Map([['util.js',unrelated]]),[...staged][0]),mismatch)
  const imported=new Map([['calc.js',"import {add} from './util.js'; export const sum=add"],
    ['util.js','export const add=(a,b)=>a+b']])
  assert.equal(await inspectRequestExamples(prompt,imported),null)
  for(const src of [
    'export const sum=()=>5','export const \\u0073um=()=>5','export * from "./somewhere.js"',
    'export default function total(){}','export {add as sum} from "./a.js"','// sum is implemented elsewhere'
  ])assert.equal(await inspectRequestExamples(prompt,sibling(src)),null,src)
})

test('a named file constrains scope while quoted example data does not',async()=>{
  const prompt='Fix calc.js. sum(2,3) -> 5'
  const unrelated=file('export const sum=(a,b)=>a+b','other.js')
  assert.equal(await inspectRequestExamples(prompt,unrelated),null)
  assert.deepEqual(await inspectRequestExamples(prompt,unrelated,[...staged][0]),mismatch)
  assert.equal(await inspectRequestExamples('sum(2,3) -> 5',unrelated,[...staged][0]),null)
  for(const targets of ['calc.js and other.js','other.js,calc.js']){
    assert.equal(await inspectRequestExamples('Fix '+targets+'. sum(2,3) -> 5',new Map([...staged,...unrelated])),null)
  }
  const nested=file('export const sum=(a,b)=>a+b','lib/calc.js')
  assert.equal((await inspectRequestExamples(prompt,nested))?.ok,true)
  assert.equal(await inspectRequestExamples('Fix src/calc.js. sum(2,3) -> 5',nested),null)
  assert.deepEqual(await inspectRequestExamples('Use Node.js. sum(2,3) -> 5',staged),mismatch)
  assert.equal((await inspectRequestExamples('echo("calc.js") -> "calc.js"',file('export const echo=x=>x','util.js')))?.ok,true)
})

test('no file lookup and no guess about ambiguous names, multiple modules or platform code',async()=>{
  const prompt='sum(2,3) -> 5'
  const same='export const sum=(a,b)=>0'
  for(const map of [
    null,new Map(),file(same,'calc.tsx'),file(same,'app.cjs'),
    file('export default function(){return 0}'),file('export function SUM(){return 1}'),
    file(same+';export const another=1'),new Map([...staged,['b.js',same]]),
    file("import {sum} from './missing.js';export {sum}"),
    file('export function sum(){return document.title}'),file('export async function sum(){return 0}'),
    file('export const sum=()=>Math.random()'),file('export const sum=()=>Date.now()'),
    file('export const sum=()=>{throw Error("unsupported")}'),file('export const sum=(}'),
    file(same+' '.repeat(65537)),file(same+'//'+ '友'.repeat(22000)),file('export const sum=()=>x;let x=0;export {x}')
  ]) assert.equal(await checkRequestExamples(prompt,map),null)
  assert.deepEqual(await checkRequestExamples(prompt,new Map([...staged,['notes.md','unrelated']])),mismatch)
})

test('skips observed failures and mixed conflicting assertions without claiming a pass',async()=>{
  const identity=file('export const f=x=>x')
  for (const prompt of [
    'I get:\nf(2) -> 4\nMake it return its input.',
    'It gives me:\nf(2) -> 4\nPlease fix this.',
    'Repro:\nf(2) -> 4\nPlease fix it.',
    'Input logs:\nf(2) -> 4\nMake it return its input.',
    'Console output:\nf(2) -> 4\nPlease fix it.',
    'Here is the output:\nf(2) -> 4\nPlease fix it.',
    'I am seeing this:\nf(2) -> 4\nPlease fix it.',
    'f(2) -> 2\nf(2) should equal 5',
    'f(2) -> 2\nf(3) should be 5',
    'f(2) -> null\nf(2) = 2',
    'f(2) -> 2\nf(2) === null'
  ]) assert.equal(await inspectRequestExamples(prompt,identity),null,prompt)
  const quoted='f("I get:") -> "I get:"\nf("Repro:") -> "Repro:"'
  assert.equal((await inspectRequestExamples(quoted,identity))?.ok,true)
  assert.equal((await inspectRequestExamples('Fix log parsing. Expected output:\nf(2) -> 4',identity))?.ok,false)
})

test('only a clear trailing example block can direct a repair',async()=>{
  const direct='sum(2, 3) -> 5'
  assert.deepEqual(await inspectRequestExamples(direct,staged),mismatch)
  assert.deepEqual(await inspectRequestExamples('Fix addition.\nExpected:\n'+direct,staged),mismatch)
  for (const prompt of [
    'The terminal shows:\n'+direct+'\nPlease fix it.',
    'The terminal shows: '+direct,
    'Reported output:\n'+direct,
    'Rejected example:\n'+direct,
    'Can you explain why this happens?\n'+direct,
    direct+'\nsum(2,3) gives 7',
    direct+'\nThat is what appeared when I ran the script.'
  ]) assert.equal(await inspectRequestExamples(prompt,staged),null,prompt)
})

test('rejected results cannot trigger repairs, but negative numbers and quoted labels remain valid',async()=>{
  for(const label of [
    'Forbidden result','Negative example','Unexpected output','This result is outdated',
    'Rejected example','Reject this output','Output to discard','Remove the following example'
  ]) for(const separator of ['. ','.\n','\n']){
    const prompt=label+separator+'sum(2,3) -> 5'
    assert.equal(await inspectRequestExamples(prompt,staged),null,prompt)
  }
  for(const request of ['Support negative numbers','Strip unwanted whitespace','Reject duplicate keys']){
    assert.deepEqual(await inspectRequestExamples(request+'. sum(2,3) -> 5',staged),mismatch)
  }
  const echo=file('export const echo=x=>x')
  assert.equal((await inspectRequestExamples('echo("Forbidden result") -> "Forbidden result"',echo))?.ok,true)
})

test('locale-sensitive results vary across engines and cannot be verified in QuickJS',async()=>{
  for (const [body,prompt] of [
    ['n=>n.toLocaleString("de-DE")','f(1234.5) -> "1.234,5"'],
    ['s=>s.toLocaleUpperCase("tr")','f("i") -> "İ"'],
    ['s=>s.toLocaleUpperCase("tr")','f("i") -> "I"'],
    ['s=>s.toLocaleLowerCase("tr")','f("I") -> "ı"'],
    ['s=>s.localeCompare("z","de")<0','f("ä") -> true']
  ]) assert.equal(await inspectRequestExamples(prompt,file('export const f='+body)),null,prompt)
})

test('a stable missing return differs from null and from the string "undefined"',async()=>{
  const body=file('export const lookup = id => id===0 ? null : id===1 ? "undefined" : undefined')
  const good='lookup(0) -> null\nlookup(1) -> "undefined"'
  assert.equal((await inspectRequestExamples(good,body))?.ok,true)
  const result=await inspectRequestExamples(good+'\nlookup(2) -> null\nlookup(3) -> "undefined"',body)
  assert.equal(result?.ok,false)
  assert.match(result.detail,/lookup\(2\) expected null, got undefined/)
  assert.match(result.detail,/lookup\(3\) expected "undefined", got undefined/)
  assert.equal(await inspectRequestExamples('lookup(2) -> undefined',body),null)
  assert.equal(await inspectRequestExamples('lookup(0) -> null',file('let i=0;export const lookup=()=>i++ ? null : undefined')),null)
})

test('rejects output that would silently change meaning during JSON conversion',async()=>{
  for(const out of ['[undefined]','{x:undefined}','NaN','Infinity','1n','new Set([1])',
    'Array(3)','Symbol("id")','{get x(){return 1}}','{toJSON(){return 0}}','"x".repeat(2400)',
    'Object.assign([1],{extra:true})','(()=>{const a={};a.a=a;return a})()'])
    assert.equal(await checkRequestExamples('sum(2,3) -> 0',file('export const sum=()=>('+out+')')),null,out)
  assert.equal(await checkRequestExamples('sum(2,3) -> 0',file('let i=0; export const sum=()=>++i')),null)
  assert.equal(await checkRequestExamples('sum([2],3) -> 0',file('export const sum=a=>a.pop()')),null)
})

test('JSON cannot hide a lossy input mutation or signed zero in a new draft',async()=>{
  const prompt='f([null]) -> 0'
  for(const path of ['calc.js','calc.ts']){
    assert.equal((await inspectRequestExamples(prompt,file('export const f=a=>1',path))).ok,false)
    for(const body of ['a[0]=undefined','delete a[0]','a.extra=undefined','a[0]=NaN']){
      const changed=file('export function f(a){'+body+';return 0}',path)
      assert.equal(await inspectRequestExamples(prompt,changed),null,body)
    }
    assert.equal(await inspectRequestExamples(prompt,file('export const f=a=>-0',path)),null)
    assert.equal((await inspectRequestExamples(prompt,file('export const f=a=>0',path))).ok,true)
  }
})
test('checking argument integrity does not consume the result budget',async()=>{
  const array=JSON.stringify(Array(180).fill(0))
  const prompt=Array(6).fill('id('+array+') -> '+array).join('\n')
  assert.equal((await inspectRequestExamples(prompt,file('export const id=x=>x')))?.ok,true)
})

test('host is isolated, arguments stay data and a runaway guest cannot block later checks',async()=>{
  const flag='__velaExampleHostFlag'
  const code='export function test(s){ Object.prototype.'+flag+'=true;return s }'
  const input='");throw Error("oops")//'
  const issue=await checkRequestExamples('test('+JSON.stringify(input)+') -> false',file(code))
  assert.match(issue.detail,/expected false, got "/)
  assert.equal(Object.prototype[flag],undefined)
  assert.equal(await checkRequestExamples('sum(2,3) -> 5',file('export function sum(){while(true){}}')),null)
  assert.deepEqual(await checkRequestExamples('sum(2,3) -> 5',staged),mismatch)
})
