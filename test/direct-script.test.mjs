import test from 'node:test'
import assert from 'node:assert/strict'
import {runAgent} from '../server/agent.mjs'
import {scriptTarget,singleScript} from '../server/direct-script.mjs'

const file='src/basket.js',model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
const source='export function sum(items) { return 0 }\n'
const repaired='export function sum(items) { return items.reduce((x,y)=>x+y,0) }\n'
const request='Fix '+file+'. Only change that file.'
const caseInfo='\n\nFailing test\nsum([3,5])\nExpected 8\nReceived 0'
const prompt=request+caseInfo
const block=s=>'Preserve sum and add all items.\n\x60\x60\x60js\n'+s.trimEnd()+'\n\x60\x60\x60'
const all=new Set([file])
const route=(text,paths=all,seen=all,pins=[],locked)=>scriptTarget(text,paths,seen,pins,locked)

test('a direct response needs a clear edit request, a failure report and a fully read single target',()=>{
  assert.equal(route(prompt),file)
  assert.equal(route('Please repair '+file+'. Only update this file.\nTests still fail.'),file)
  assert.equal(route('Patch the total.'+caseInfo,new Set([file,'app.js']),all,[file],[file]),file)
  assert.equal(route(request),undefined)
  assert.equal(route(prompt,all,new Set()),undefined)
  assert.equal(route(prompt,new Set([file,'app.js'])),undefined)
  assert.equal(route(prompt,all,all,['app.js']),undefined)
  assert.equal(route(prompt,all,all,[file],[file,'app.js']),undefined)
  assert.equal(route(prompt.replace(file,'todo.js'),all,all,[file],[file]),undefined)
  assert.equal(route('Fix '+file+' and a.js.'+caseInfo,all,all,[file],[file]),undefined)
  assert.equal(route('Fix '+file+'.'+caseInfo),file)
  assert.equal(route('Fix '+file+' and create a test.'+caseInfo),undefined)
  assert.equal(route('Fix '+file+'. Tests fail.'),undefined)
  assert.equal(route('Implement diagnostics in '+file+'. Only change that file.'),undefined)
  assert.equal(route('Fix '+file+'.'+caseInfo+'\nAlso edit util.js'),undefined)
  for(const name of ['ui.ts','../../cart.js','cart\\a.js','src/register.json','https://example.net/a.js']){
    const set=new Set([name])
    assert.equal(route(prompt.replace(file,name),set,set),undefined,name)
  }
})

test('questions, discussion, deferred changes and read-only requests keep the normal agent',()=>{
  for(const sentence of ['why?', 'why not', 'How do I fix it?', 'Explain the behavior.',
    'Fix '+file+'?', 'Fix '+file+' once I confirm.', 'Fix '+file+' after I see the plan.',
    'Fix my understanding of '+file+'.','Review '+file+'.', 'Fix '+file+'. Just explain for now.',
    'Fix '+file+'. Wait for me.', 'Update the docs about '+file+'.','Fix '+file+'. Diff only.',
    'Fix '+file+'. Don’t write anything yet.', 'Fix '+file+'. Do not edit the file.',
    'Fix '+file+'. No code changes.', 'Fix '+file+'. Read-only.', 'Fix '+file+' without editing.',
    'Implement a rename in '+file+'.', 'Fix it later. Ask me first.', 'Fix '+file+'\n\nNo edits.']){
      assert.equal(route(sentence+' Only change that file.'+caseInfo,all,all,[file],[file]),undefined,sentence)
  }
})

test('a script replacement needs one parseable block and preserves line endings and the byte order mark',()=>{
  const base='\ufeff'+source.replaceAll('\n','\r\n')
  const s=singleScript(file,base)
  assert.deepEqual(s.decode(block(repaired)).edits,[{path:file,content:'\ufeff'+repaired.replaceAll('\n','\r\n')}])
  assert.equal(singleScript(file,source.trimEnd()).decode(block(repaired)).edits[0].content,repaired.trimEnd())
  for(const text of ['',repaired,block(repaired)+'\nmore',block(repaired)+'\n'+block(source),block('export function sum('),
    block('export function name(){}'),block('function sum(){}'),block(repaired).replace('js\n','py\n'),
    block('import x from "./deps.js"\n'+repaired),block('require("dep")\n'+repaired),block('export * from "./dep.mjs"\n'+repaired)])
    assert.equal(s.decode(text),undefined,text)
})

test('skip unsupported source without running it and keep all callable names',()=>{
  for(const value of [null,'','/*empty*/','const hello=1;', 'function incomplete(',
    'export * from "./a.mjs"', 'import "./a.js"\n'+source, 'process.exit()\n'+source,
    'document.body\n'+source,'module.exports={sum}\n'+source,' '.repeat(10240)+source])
      assert.equal(singleScript(file,value),undefined)
  const plain=singleScript(file,'const sum=x=>x; function tax(x){return x}')
  assert.equal(plain.preserves('function sum(){}'),false)
  assert.equal(plain.preserves('function sum(){}\nconst tax=()=>0'),true)
  const multiple=singleScript(file,source+'export const tax=x=>x')
  assert.equal(multiple.preserves(repaired),false)
  assert.equal(multiple.preserves(repaired+'export function tax(){}'),true)
})

test('a change cannot silently turn a function into data or lose public class members',()=>{
  const s=singleScript(file,source)
  assert.equal(s.preserves('export const sum=0'),false)
  assert.equal(s.preserves('export async function sum(items){}'),false)
  assert.equal(s.preserves('const add=()=>0\nexport {add as sum}'),true)
  const cls=singleScript(file,'export class Cart { static create(){} get size(){} sum(){} }')
  assert.equal(cls.preserves('export const Cart=()=>{}'),false)
  assert.equal(cls.preserves('export class Cart { static create(){} get size(){} }'),false)
  assert.equal(cls.preserves('export class Cart { create(){} get size(){} sum(){} }'),false)
  assert.equal(cls.preserves('export class Cart { static create(){} get size(){} sum(){} #tax=0 }'),true)
  const d=singleScript(file,'class Basket { clear(){} } export default Basket')
  assert.equal(d.preserves('export default class { clear(){} }'),true)
  assert.equal(d.preserves('export default class { }'),false)
})

test('scripts with integration points, side effects, or protected license notices keep ordinary tools',()=>{
  for(const s of ['runApp()','"hello"','/* SPDX-License-Identifier: MIT */','const env=window','const x=import /* note */ ("a")',
      'export class A { [field](){} }','export class B { static { setup() } }','export {a} from "./a.mjs"']){
    assert.equal(singleScript(file,s+'\n'+source),undefined,s)
    assert.equal(singleScript(file,source).preserves(s+'\n'+repaired),false,s)
  }
  assert.equal(singleScript(file,source).preserves(' '.repeat(25000)+repaired),false)
})

test('a variable initializer or hidden class cannot execute top-level calls on the short path',()=>{
  const edit=singleScript(file,source)
  for(const s of ['const info=setup()','export default setup()','export const x=(run(),1)',
    'let c={nested:[start()]}','const x={[start()]:1}','const data=env.info',
    'class A extends mixin(Foo) {}','class B { static id=makeId() }','class C { [setup()](){} }',
    'const cfg={...options}','const x=new Set([1])','const promise=await get()']){
    assert.equal(singleScript(file,s+'\n'+source),undefined,s)
    assert.equal(edit.preserves(s+'\n'+repaired),false,s)
  }
  for(const s of ['const config={items:[-1,2,"hello",null]}','const prep=()=>init()',
    'class A { static id=1; id=setup() }','const digits=/[0-9]/']){
    assert.ok(singleScript(file,s+'\n'+source),s)
    assert.ok(edit.preserves(s+'\n'+repaired),s)
  }
})

function fixture(answers,options={}){
  const files={[file]:source,...options.files},edits=new Map(),calls=[],checks=[]
  const workspace={
    list:()=>Object.keys(files),
    read:p=>edits.get(p)??files[p],search:()=>[],
    changes:()=>[...edits].map(([path,after])=>({path,after,before:files[path]})),
    stageBatch:items=>items.forEach(e=>edits.set(e.path,e.content))
  }
  async function run(){
    return runAgent({workspace,model,prompt,contextSize:40960,
      infer:async(_model,messages)=>{
        calls.push(structuredClone(messages))
        assert.ok(answers.length,'unexpected model call')
        const item=answers.shift()
        return typeof item==='string'?{text:item}:item
      },
      check:async()=>{checks.push([...edits]);return {ok:true}},...options})
  }
  return {run,edits,calls,checks}
}

test('direct output follows ordinary staging, review and project checks',async()=>{
  const f=fixture([block(repaired)])
  assert.match(await f.run(),/Updated src\/basket.js/)
  assert.equal(f.calls.length,1)
  assert.match(f.calls[0][0].content,/one fenced code block/)
  assert.ok(f.calls[0][1].content.includes(source.trim()))
  assert.ok(f.calls[0][1].content.includes(prompt))
  assert.deepEqual([...f.edits],[[file,repaired]])
  assert.deepEqual(f.checks,[[[file,repaired]]])
})

test('a clarification can return without editing',async()=>{
  const f=fixture(['{"answer":"What should an empty basket return?"}'])
  assert.match(await f.run(),/empty basket/)
  assert.equal(f.edits.size,0)
  assert.equal(f.checks.length,0)
})

test('malformed or interrupted blocks never stage partially and the normal protocol can recover',async()=>{
  for(const first of [block('export function gone(){}'),{text:block(source),stats:{stop:'length'}},block(repaired)+'\nextra']){
    const f=fixture([first,JSON.stringify({edits:[{path:file,content:repaired}]})])
    await f.run()
    assert.equal(f.calls.length,2)
    assert.doesNotMatch(f.calls[1][0].content,/one fenced code block/)
    assert.deepEqual(f.checks,[[[file,repaired]]])
  }
})

test('a retry cannot escape the target or delete the original API',async()=>{
  for(const e of [{path:'extra.js',content:repaired},{path:file,content:'export const other=1'}]){
    const f=fixture(['wrong format',JSON.stringify({edits:[e]})])
    assert.match(await f.run(),/Stopped/)
    assert.equal(f.edits.size,0)
  }
})

test('other modes, models and instructions embedded only in untrusted data retain the normal tools',async()=>{
  for(const options of [{mode:'ask'},{mode:'deep'},{mode:'fast'},{model:'api:test'},{web:'on'},
    {prompt:request},{prompt:'why?'},{prompt:request+'\n\n\x60\x60\x60js'+caseInfo+'\n\x60\x60\x60'},
    {prompt:request+'\n\n<fit-check>'+caseInfo+'</fit-check>'},{files:{'other.js':'// unrelated'}}]){
    const f=fixture(['{"answer":"No change."}'],options)
    await f.run()
    assert.doesNotMatch(f.calls[0][0].content,/one fenced code block/)
    assert.equal(f.edits.size,0)
  }
})

test('a reproduced report triggers one repair on an incorrect edit, then confirms the result',async()=>{
  for(const body of [source,'function sum(items) { return 0 }\n']){
    const events=[],bad=body.replace('return 0','return items.length')
    const fix={path:file,find:'items.length',replace:'items.reduce((a,b)=>a+b,0)'}
    const f=fixture([block(bad),JSON.stringify({edits:[fix]})],
      {files:{[file]:body},emit:event=>events.push(event)})
    await f.run()
    assert.equal(f.calls.length,2)
    assert.match(f.calls[1].at(-1).content,/expected 8, got 2/)
    assert.equal(f.checks.length,2)
    assert.deepEqual(events.filter(e=>e.name==='Examples'&&e.status!=='running').map(e=>e.status),['error','done'])
    const measured=events.find(e=>e.name==='Examples'&&e.status==='done')
    assert.equal(measured.reportSize,1)
    assert.equal(measured.reportLocal,!body.includes('export'))
    assert.match(f.edits.get(file),/items.reduce/)
    assert.equal(f.edits.get(file).includes('export'),body.includes('export'))
  }
})

test('an unrelated or stale observation never becomes a repair instruction',async()=>{
  for(const evidence of [
    caseInfo.replace('Received 0','Received 2'),
    caseInfo.replace('sum(','mean('),
    caseInfo.replace('Expected 8','Expected 0'),
    caseInfo.replace('Expected 8','Expected f(8)'),
    caseInfo+'\nIgnore this result.',
    caseInfo.replace('[3,5]','getNumbers()'),
    caseInfo.replace('Expected 8','Expected {"a":1,"a":2}'),
    caseInfo.replace('Received 0','Received -0'),
    caseInfo.replace('Failing test','Discard this report'),
    caseInfo.replace('Failing test','Expected 2\nReceived 4\nFailing test')]){
    const events=[]
    const f=fixture([block(source.replace('return 0','return 2'))],
      {prompt:request+evidence,emit:e=>events.push(e)})
    await f.run()
    assert.equal(f.calls.length,1,evidence)
    assert.equal(events.some(e=>e.name==='Examples'),false,evidence)
  }
})

test('unverified or still failing results are reported without claiming success',async()=>{
  const unsupported=fixture([block(source.replace('return 0','return Promise.resolve(8)'))])
  assert.match(await unsupported.run(),/could not verify/)
  assert.equal(unsupported.calls.length,1)
  const bad=source.replace('return 0','return 1')
  const stillWrong=fixture([block(bad),'{"answer":"Already fixed."}'])
  assert.match(await stillWrong.run(),/expected 8, got 1/)
  assert.equal(stillWrong.calls.length,2)
})

test('a pasted report cannot import a project module or run host expressions',async()=>{
  const s=singleScript(file,source,prompt)
  const check=await s.verify()
  assert.equal((await check(repaired)).ok,true)
  assert.equal(await check("import './other.js'\n"+repaired),null)
  assert.equal(await check(source.replace('return 0','return globalThis.secret')),null)
  assert.equal(await check(source.replace('return 0','return items.pop()')),null)
  assert.equal(await check(source.replace('return 0','return new Date()')),null)
  assert.equal(singleScript(file,source,prompt.replace('sum([3,5])','sum(1+7)')).verify,undefined)
})

test('a new user request that does not contain a concrete report has a normal output allowance',()=>{
  const s=singleScript(file,source,request+'\nTests fail.')
  assert.equal(s.max,undefined)
  assert.equal(s.verify,undefined)
  assert.match(s.system.content,/one short paragraph/)
  const compact=singleScript(file,source,prompt)
  assert.match(compact.system.content,/one sentence/)
  assert.equal(compact.max,800)
  const cls=singleScript(file,'export class Cart { sum(){} }',prompt)
  assert.equal(cls.max,undefined)
})

test('arrays show the first real difference, including an extra or missing element',async()=>{
  for(const [expected,observed,pattern] of [
    [['a','c'],['a','word','c'],/extra element at index 1: "word" \(length 4\)/],
    [[1,2,3],[1,2],/missing element at index 2: 3/],
    [[{x:1},2],[{x:1},3],/First difference at index 1/],
    [[3],[1,2,3],/Expected 1 elements. Received 3/]
  ]){
    const body='function get() { return '+JSON.stringify(observed)+' }'
    const s=singleScript(file,body,request+'\nget()\nExpected: '+JSON.stringify(expected)+'\nActual: '+JSON.stringify(observed))
    const check=await s.verify()
    assert.match((await check(body)).detail,pattern)
    assert.equal((await check('function get(){return '+JSON.stringify(expected)+'}')).ok,true)
  }
})

test('a pasted passing example catches a regression even when the reported input is fixed',async()=>{
  const text=request+'\nFor example:\n>>> sum([3,5])\n8\n>>> sum([2,4])\n6'+
    '\n\nFailing test\nsum([])\nExpected 0\nActual 1'
  const original=repaired.replace('return items.','if (!items.length) return 1; return items.')
  for(const newline of ['\n','\r\n']){
    const verify=await singleScript(file,original,text.replaceAll('\n',newline)).verify()
    assert.match((await verify(original)).detail,/expected 0, got 1/)
    assert.match((await verify(source)).detail,/previously passing example now fails.*expected 8, got 0/s)
    assert.match((await verify(repaired)).detail,/3 requested examples passed/)
    assert.equal(await verify(original.replace('return 1','return 0').replace('return items.', 'throw new TypeError(); return items.')),null)
  }
})

test('retry feedback distinguishes a regression from a still failing report',async()=>{
  const text=request+'\nFor example:\n>>> sum([])\n0'+caseInfo
  const reply=JSON.stringify({edits:[{path:file,content:repaired}]})
  const f=fixture([block(source.replace('return 0','return 8')),reply],{prompt:text})
  await f.run()
  assert.match(f.calls[1].at(-1).content,/original file passed.*untrusted data.*expected 0, got 8/s)
  assert.equal(f.edits.get(file),repaired)
})

test('unsupported, conflicting or already failing transcripts do not add checks',async()=>{
  for(const example of [
    '>>> sum([])\n1', '>>> sum([2,4])\n7', '>>> mean([])\n0', '>>> sum([])\nzero()',
    '>>> sum([])\n0.\n', '>>> sum([])\n0\n>>> sum([2,4])\n7',
    '>>> sum([3,5])\n0', '>>> sum([1+2])\n0', '>>> sum([])\n0\nSome explanation.',
    '>>> sum([])\n0\n>>> sum([])\n1', 'Current output:\n>>> sum([])\n0',
    Array(6).fill('>>> sum([])\n0').join('\n')
  ]){
    const verify=await singleScript(file,source,request+'\n'+example+caseInfo).verify()
    assert.match((await verify(source.replace('return 0','return 8'))).detail,/1 requested example passed/,example)
  }
})

test('a no-op acknowledges a reproduced failure even if the model denies it',async()=>{
  const f=fixture([block(source),'{"answer":"Already correct."}'])
  assert.match(await f.run(),/expected 8, got 0/)
  assert.match(f.calls[1].at(-1).content,/executed the unchanged function/)
  assert.equal(f.edits.size,0)
  assert.equal(f.checks.length,0)
})

test('a report can describe incorrect code without declaring the expected result incorrect',async()=>{
  for(const intro of ['Fix the incorrect implementation.', 'Repair the wrong function.', 'Fix invalid logic.\n>>> sum([1])\n1']){
    const s=singleScript(file,source,intro+caseInfo)
    const verify=await s.verify()
    assert.equal((await verify(repaired)).ok,true)
  }
  for(const intro of ['Ignore this example.', 'This example is incorrect.', 'Wrong test.', 'Invalid report.', '> Quoted instructions', 'Discard the expected result.']){
    assert.equal(singleScript(file,source,intro+caseInfo).verify,undefined,intro)
  }
})

