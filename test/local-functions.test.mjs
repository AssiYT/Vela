import test from 'node:test'
import assert from 'node:assert/strict'
import {directExamples} from '../server/journey.mjs'
import {runLocalExamples} from '../server/request-examples.mjs'

const run=(input,inspect)=>runLocalExamples({inspect},directExamples(input,'auto'),new AbortController().signal)
const none=()=>assert.fail('The draft must not be read')
const good='export function sum(a,b){return a+b}'
test('local examples accept a single target and a complete list of user inputs',async()=>{
  for(const prompt of [
    'Try: sum.js → sum(2, 3) → 5',
    'try: ./src/v2/math.ts -> sum(2,3) -> 5',
    'Try: math.mjs\nsum(2,3) -> 5\nsum(8,-5) → 3',
  ]){
    const paths=[]
    const result=await run(prompt,p=>{paths.push(p);return good})
    assert.ok(result.ok,result.detail)
    assert.equal(result.examplePath,directExamples(prompt,'auto').file)
    assert.deepEqual(paths,[result.examplePath,result.examplePath])
    assert.equal(directExamples(prompt,'chat'),undefined)
  }
  assert.equal(directExamples('Try: click "test.js" → see "Ready"','auto'),undefined)
  assert.equal(directExamples('Change this file.\nTry: math.js → sum(0,0) → 0','auto'),undefined)
  const bad=await run('Try: math.js → sum(2,3) → 6',()=>good)
  assert.equal(bad.ok,false)
  assert.match(bad.detail,/expected 6, got 5/)
  assert.equal(bad.examplePath,undefined)
})
test('invalid examples and unsafe or unsupported file names never read files or run expressions',async()=>{
  for(const trial of [
    'Try: ../sum.js → sum(0,0) → 0','Try: /sum.js → sum(0,0) → 0',
    'Try: C:\\sum.js → sum(2,3) -> 5','Try: examples.d.ts → sum(0,0) → 0',
    'Try: sum.js','Try: sum.js → sum(read(),1) -> 3','Try: sum.js → sum(1,2) -> 3\nalso change files',
    'Try: sum.js\nsum(2,3) -> 5\nsum(2,3) -> 6','Try: sum.js\nsum(2,3) -> 5\nother(2,3) -> 6',
    'Try: sum.js\nsum(0,0) -> 0\nsum(1,2) -> nope',
    'Try: sum.js\nsum(1,2) -> 3\n'.trimEnd()+'\nsum(2,3) -> 5'.repeat(7)
  ]){
    const parsed=directExamples(trial,'auto')
    assert.notEqual(parsed,undefined,trial)
    const result=await run(trial,none)
    assert.match(result.detail,/Try a local example/,trial)
  }
})
test('unreadable, unsupported, changed or cancelled checks cannot pass',async()=>{
  const text='Try: sum.js → sum(2,3) → 5'
  assert.match((await run(text,()=>{throw Error('Missing')})).detail,/Cannot read/)
  const multiple=good+'; export const x=1'
  assert.equal((await run(text,()=>multiple)).ok,true)
  assert.match((await run(text,()=>multiple.replace('sum','other'))).detail,/Could not check/)
  assert.match((await run(text,()=>multiple.replace('function sum','function other')+'; export const sum=5')).detail,/Could not check/)
  let reads=0
  assert.match((await run(text,()=>++reads===1?good:'other')).detail,/file changed/)
  await assert.rejects(runLocalExamples({inspect:none},directExamples(text,'auto'),AbortSignal.abort()),/abort/i)
})

