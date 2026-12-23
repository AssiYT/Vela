import test from 'node:test'
import assert from 'node:assert/strict'
import {testExamples,nearbyTest,editorExamples} from '../server/test-examples.mjs'
import {runLocalExamples,inspectRequestExamples} from '../server/request-examples.mjs'
import {directExamples} from '../server/journey.mjs'
import {repeatCheck,changeProtection,verifyProtected} from '../server/protected-checks.mjs'

const spec='src/__tests__/cost.test.js',file='src/cost.js'
const imports="import {sum as total, price} from '../cost.js'\n"
const specOf=body=>imports+"test('sample',()=>{"+body+"})"
const collect=(code,files=[file],path=spec)=>testExamples(path,code,p=>files.includes(p))
const valid='expect(total(2,-3)).toBe(-1)'
const signal=()=>new AbortController().signal
const prompt='Try: '+file+'\nsum(2,-3) → -1'
const trial=directExamples(prompt,'auto')
const good='export function sum(a,b){return a+b}; export function price(a,b){return a-b}'
const workspace=(source=good)=>({inspect(p){assert.equal(p,file);return source}})

test('a source editor finds just its own examples, even outside the catalog',()=>{
  const text=specOf(valid+'\nexpect(price(2)).toEqual(3)')
  const workspace={
    changes:()=>[],indexStamp:path=>[spec,file].includes(path),
    editorSnapshot:path=>{assert.equal(path,spec);return {content:text}}
  }
  const picked=editorExamples(file,'unexecuted',workspace)
  assert.deepEqual(picked,collect(text).map(row=>({...row,testPath:spec})))
  assert.equal(picked.length,2)
  assert.equal(picked[0].prompt,'Try: '+file+'\nsum(2,-3) → -1')
  const staged={...workspace,indexStamp:()=>null,changes:()=>[{path:spec},{path:file}]}
  assert.deepEqual(editorExamples(file,'unexecuted',staged),picked)
  const ambiguous={...workspace,indexStamp:path=>workspace.indexStamp(path)||path==='src/cost.spec.ts',
    editorSnapshot:()=>assert.fail('two test files cannot select a source')}
  assert.deepEqual(editorExamples(file,'',ambiguous),[])
})

test('suggestions do not follow unrelated imports or conceal the current editor on an unreadable test',()=>{
  const workspace={changes:()=>[],indexStamp:name=>[spec,file,'src/alt.js'].includes(name),
    editorSnapshot:()=>({content:specOf(valid).replace('cost.js','alt.js')})}
  assert.deepEqual(editorExamples(file,'',workspace),[])
  const blocked={...workspace,editorSnapshot:()=>{throw Error('Permission denied')}}
  assert.deepEqual(editorExamples(file,'',blocked),[])
  const invalid={...workspace,indexStamp:()=>{throw Error('Invalid path')}}
  assert.deepEqual(editorExamples(file,'',invalid),[])
  assert.deepEqual(editorExamples(spec,specOf(valid),{has:p=>p===file}),collect(specOf(valid)))
})

test('test discovery checks bounded relative paths without traversing private folders',()=>{
  for(const path of ['.env','../src/x.js','secrets.d.ts','./x.ts','__tests__/thing.js','private/cost.ts','node_modules/pkg/data.js','a.test.js','ui/base.css']){
    let reads=0
    assert.equal(nearbyTest(path,()=>{reads++;return false}),undefined)
    assert.equal(reads,0,path)
  }
  const calls=[]
  const target='apps/editor/tests/values/cost.spec.ts'
  assert.equal(nearbyTest('apps/editor/src/values/cost.ts',p=>{calls.push(p);return p===target}),target)
  assert.equal(new Set(calls).size,calls.length)
  assert.ok(calls.length<=36)
  const ambiguous=new Set([target,'apps/editor/src/values/cost.test.mts'])
  assert.equal(nearbyTest('apps/editor/src/values/cost.ts',p=>ambiguous.has(p)),undefined)
  assert.equal(nearbyTest('src/cost.js',p=>p==='src/cost.test.mts'),'src/cost.test.mts')
})

test('a named import and the original source line become a local, editable example',async()=>{
  for(const framework of ['@jest/globals','vitest']){
    const code="import {test,describe,expect} from '"+framework+"'\n"+imports+
      "describe('prices',()=>{\n test('rebate',()=>"+valid+")\n})"
    const rows=collect(code)
    assert.deepEqual(rows,[{file,fn:'sum',lines:[4],prompt}])
    const result=await runLocalExamples(workspace(),directExamples(rows[0].prompt,'auto'),signal())
    assert.ok(result.ok)
    assert.equal(result.examplePath,file)
  }
})

test('literal groups preserve JSON, source order and aliases without sharing values',()=>{
  const text=specOf(`expect(price([{qty:2}, 'x'],false)).toEqual({line: "hi", sum: -1})
    expect(total(2,-3)).toBe(-1)
    expect(price([],true)).toStrictEqual(null)`)
  const [a,b]=collect(text)
  assert.equal(a.prompt,'Try: src/cost.js\nprice([{"qty":2},"x"],false) → {"line":"hi","sum":-1}\nprice([],true) → null')
  assert.deepEqual(a.lines,[2,4])
  assert.equal(b.prompt,prompt)
  assert.deepEqual(b.lines,[3])
})

test('strict Node assertions are accepted and loose equality is skipped',()=>{
  for(const clause of [
    "import assert from 'node:assert/strict';", "import * as assert from 'assert/strict';"
  ]){
    const text=clause+"import test from 'node:test';"+specOf('assert.equal(total(2,-3),-1)')
    assert.equal(collect(text)[0]?.prompt,prompt)
  }
  assert.equal(collect("import {strictEqual as eq} from 'node:assert';"+specOf('eq(total(2,-3),-1)'))[0]?.prompt,prompt)
  assert.deepEqual(collect("import assert from 'node:assert';"+specOf('assert.equal(total(2,-3),-1)')),[])
  assert.deepEqual(collect(specOf('assert.strictEqual(total(2,-3),-1)')),[])
  assert.equal(collect("import {deepStrictEqual} from 'node:assert/strict';"+specOf('deepStrictEqual(total(2,-3),[-1])'))[0]?.prompt,prompt.replace('→ -1','→ [-1]'))
})

test('one assertion may use local JSON constants and a saved measured call',()=>{
  const direct='const left=2;const right=-3;const actual=total(left,right);const wanted=-1;expect(actual).toBe(wanted)'
  assert.equal(collect(specOf(direct))[0].prompt,prompt)
  const nested='const input=[{id:2},3];const expected={out:"ok"};expect(price(input)).toEqual(expected)'
  assert.equal(collect(specOf(nested))[0].prompt,'Try: '+file+'\nprice([{"id":2},3]) → {"out":"ok"}')
  const s="import assert from 'node:assert/strict';"+specOf('const input=2;const got=total(input,-3);assert.equal(got,-1)')
  assert.equal(collect(s)[0].prompt,prompt)
  assert.equal(collect(specOf('const n=0;expect(total(n,n)).toBe(n)'))[0].prompt,'Try: '+file+'\nsum(0,0) → 0')
})

test('literal table rows preserve line numbers, aliases, grouping and exact values',()=>{
  const tables=imports+"test.each([\n[2,-3,-1],\n[3,4,7],\n[4,-1,3]\n])('cost',(a,b,want)=>expect(total(a,b)).toBe(want))"
  assert.deepEqual(collect(tables),[{file,fn:'sum',lines:[3,4,5],prompt:prompt+'\nsum(3,4) → 7\nsum(4,-1) → 3'}])
  const s=imports+"it.each([[[1,2],3],[[3],3]])('row',(a,y)=>{const actual=price(a);expect(actual).toEqual(y)})"
  assert.equal(collect(s)[0].prompt,'Try: '+file+'\nprice([1,2]) → 3\nprice([3]) → 3')
  assert.deepEqual(collect("import test from 'node:test';"+tables),[])
  const many=JSON.stringify(Array.from({length:13},(_,i)=>[i,0,i]))
  const chunks=collect(imports+"test.each("+many+")('t',(a,b,y)=>expect(total(a,b)).toBe(y))")
  assert.deepEqual(chunks.map(c=>c.lines.length),[6,6,1])
})

test('ambiguous references, setup, unused declarations and mutations contribute no cases',()=>{
  for(const body of [
    'let x=2;expect(total(x,-3)).toBe(-1)',
    'const x=2;const y=x;expect(total(y,-3)).toBe(-1)',
    'const total=()=>1;expect(total(2,-3)).toBe(-1)',
    'const expect=1;expect(total(2,-3)).toBe(expect)',
    'const x=globalThis.flag=true;expect(total(x,-3)).toBe(-1)',
    'const x=2;expect(total(2,-3)).toBe(-1)',
    'const x=[1];x.push(2);expect(price(x)).toEqual([1,2])',
    'const x=[1];expect(price(x)).toEqual(x)',
    'const x=total(n,-3);const n=2;expect(x).toBe(-1)',
    'const x=total(2,-3);const y=total(1,-2);expect(x).toBe(y)',
    'const x=[1];expect(price(x)).toBe([1])',
    'const x=2;expect(total(x,-3)).toBe(-1);expect(price(x)).toBe(7)',
    'const x={get id(){throw 1}};expect(total(x,-3)).toBe(-1)'
  ])assert.deepEqual(collect(specOf(body)),[],body)
  for(const table of ['[[2,-3,-1],[0,1]]','[[2,-3,-1],[x,1,1]]','[...[1,2,3]]','[[2,-3,-1],,]','[{a:1}]','[[2,-3,-1],[2,-3,9]]']){
    const s=imports+"test.each("+table+")('row',(x,y,want)=>expect(total(x,y)).toBe(want))"
    assert.deepEqual(collect(s),[],table)
  }
  for(const callback of ['(total,y,want)=>expect(total(2,y)).toBe(want)','(x=3,y,want)=>expect(total(x,y)).toBe(want)',
    '(x,y,want)=>{before();expect(total(x,y)).toBe(want)}','(x,y,want)=>expect(total(x+1,y)).toBe(want)']){
    assert.deepEqual(collect(imports+"test.each([[2,-3,-1]])('row',"+callback+")"),[],callback)
  }
})

test('an oversized fixture cannot suppress independent supported examples',()=>{
  const txt=specOf(valid)+"\nit('long',()=>{const x="+JSON.stringify('a'.repeat(1220))+";expect(price(x)).toEqual(2)})"
  assert.equal(collect(txt)[0]?.prompt,prompt)
})

test('inactive and unsupported cases never become required behavior',()=>{
  const old="('old',()=>expect(total(2,-3)).toBe(7))\n"
  for(const disabled of ['test.skip','describe.skip','xtest','xit','xdescribe']){
    const got=collect(specOf(valid)+'\n'+disabled+old)
    assert.equal(got.length,1)
    assert.equal(got[0]?.prompt,prompt)
  }
  const both=specOf(valid)+"\nit('fixture',()=>{const n=0;expect(total(2,-3)).toBe(n)})"
  // Both active tests now resolve to the same call with conflicting expectations.
  assert.deepEqual(collect(both),[])
  assert.equal(collect(both.replace('const n=0','let n=0'))[0]?.prompt,prompt)
  assert.deepEqual(collect(specOf(valid+";expect(total(1,2)).not.toBe(8)")),[])
  assert.deepEqual(collect(specOf(valid)+"\ntest.only"+old),[])
})

test('test code never runs and setup, shadowing and conditional examples abstain',()=>{
  const flag=Symbol('test')
  globalThis.__velaSampleFlag=flag
  try{
    for(const text of [
      "globalThis.__velaSampleFlag = false;"+specOf(valid),
      "beforeEach(()=>{})\n"+specOf(valid), "jest.mock('../cost.js')\n"+specOf(valid),
      "import {expect} from 'custom';"+specOf(valid), "import './setup.js';"+specOf(valid),
      "import {sum as test} from './fixture.js';"+specOf(valid),
      specOf('if (true) '+valid),specOf('const total=()=>1;'+valid),
      specOf('expect(total(globalThis.__velaSampleFlag=false,1)).toBe(1)'),
      specOf(valid).replace('()=>','(expect)=>'),specOf(valid).replace('()=>','async()=>'),
      specOf(valid).replace("test('sample'","custom('sample'"),specOf(valid)+'{{',
      specOf(valid)+' '.repeat(49152),specOf(valid).replace('total(2','total?.(2')
    ])assert.deepEqual(collect(text),[],text.slice(0,100))
    assert.equal(globalThis.__velaSampleFlag,flag)
  }finally{delete globalThis.__velaSampleFlag}
})

test('a lossy fixture cannot hide an unrelated exact example',()=>{
  const base=specOf(valid)
  for(const n of ['-0','1e400','9007199254740993']){
    const bad='test("unsupported",()=>{const n='+n+';expect(total(n)).toBe(0)})'
    assert.deepEqual(collect(base+'\n'+bad),collect(base))
    const table='test.each([[1,2],['+n+',3]])("row",(n,y)=>expect(total(n)).toBe(y))'
    assert.deepEqual(collect(base+'\n'+table),collect(base))
  }
})

test('only representable literal values with exact semantics are proposed',()=>{
  for(const item of ['NaN','undefined','[1,,3]','null ?? 2','2+5','/x/','-0','1e999','1n','9007199254740992',
    '()=>3','{__proto__:1}','{a:1,a:2}','{...x}','{get y(){return 2}}','[...input]','{[name]:4}']){
    assert.deepEqual(collect(specOf('expect(total(1,2)).toEqual('+item+')')),[],item)
    assert.deepEqual(collect(specOf('expect(total('+item+')).toEqual(3)')),[],item)
  }
  assert.deepEqual(collect(specOf('expect(total(1,2)).toBe([3])')),[])
  assert.deepEqual(collect(specOf(valid+';expect(total(2,-3)).toBe(9)')),[])
})

test('only unambiguous in-project files can be proposed, including a unique extensionless target',()=>{
  const code=specOf(valid).replace('../cost.js','../cost')
  assert.equal(collect(code,['src/cost.ts'])[0]?.file,'src/cost.ts')
  assert.deepEqual(collect(code,['src/cost.ts',file]),[])
  assert.deepEqual(collect(code,[]),[])
  assert.deepEqual(collect(code,[file],'src/cost.js'),[])
  for(const src of ['../../../../other.js','../node_modules/pkg/code.js','/temp/x.js','file:abc.js','https://invalid.test/a.js',
      'cost','../../.env','../cost.d.ts','./cost.test.js','../cost.spec.js']){
    const lookups=[]
    const found=testExamples(spec,specOf(valid).replace('../cost.js',src),p=>{lookups.push(p);return true})
    assert.deepEqual(found,[])
    assert.deepEqual(lookups,[],src)
  }
  assert.deepEqual(collect(specOf(valid).replace('../cost.js','pkg/cost')),[])
})

test('a large list is split into reviewable requests with no silent truncation',()=>{
  const lines=Array.from({length:13},(_,i)=>'expect(total(1,'+i+')).toEqual('+(1+i)+')')
  const rows=collect(specOf(lines.join(';\n')))
  assert.deepEqual(rows.map(x=>x.lines.length),[6,6,1])
  assert.equal(rows.at(-1).prompt,'Try: src/cost.js\nsum(1,12) → 13')
  assert.deepEqual(collect(specOf([...lines,'expect(total(1,0)).toEqual(4)'].join(';'))),[])
})

test('only an explicit local target selects a function in a module with other exports',async()=>{
  assert.equal(await inspectRequestExamples(trial.request,new Map([[file,good]])),null)
  assert.equal((await runLocalExamples(workspace(),trial,signal())).ok,true)
  const wrong=good.replace('a+b','a-b')
  const failure=await runLocalExamples(workspace(wrong),trial,signal())
  assert.equal(failure.ok,false)
  assert.equal(failure.fixable,true)
  assert.match(failure.detail,/expected -1, got 5/)
  for(const code of [good.replace('sum','other'),good.replace('sum','other')+';export const sum=0',
    'export default function sum(){return -1};export const other=1'])
    assert.equal((await runLocalExamples(workspace(code),trial,signal())).ok,false)
})

test('an explicit expectation can report a throwing stub without copying private error messages',async()=>{
  const text="export function sum(){throw new Error('do not copy this message')}"
  for(const request of ['sum(2,-3) → -1','sum(2,-3) → null']){
    const result=await runLocalExamples(workspace(text),{file,request},signal())
    assert.equal(result.ok,false)
    assert.equal(result.fixable,true)
    assert.match(result.detail,/got an exception/)
    assert.doesNotMatch(result.detail,/copy this/)
    assert.equal(await inspectRequestExamples(request,new Map([[file,text]])),null)
  }
  for(const body of ["throw new TypeError('no')",'return missingApi()',
    'if(attempt++)return 1;throw Error()', 'args.push(4);throw Error()']){
    const code='let attempt=0;export function sum(args){'+body+'}'
    const result=await runLocalExamples(workspace(code),{file,request:'sum([]) → 1'},signal())
    assert.equal(result.ok,false)
    assert.equal(result.fixable,undefined)
  }
})

test('an exported alias repeats with the original file boundary intact',async()=>{
  const text='const add=(a,b)=>a+b; export {add as sum}; export const id=1'
  const result=await runLocalExamples(workspace(text),trial,signal())
  assert.equal(result.ok,true)
  const ref={thread:'t',tool:'a',revision:0}
  const p={threads:[{id:'t',turns:[{prompt,localCheck:true,mode:'auto',
    tools:[{id:'a',name:'Examples',status:'done',examplePath:file}]}]}]}
  assert.equal((await repeatCheck(p,workspace(text),ref,undefined,signal())).ok,true)
  const paths=[]
  const moved={inspect(name){paths.push(name);return "export {sum} from './new.js'"}}
  assert.equal((await repeatCheck(p,moved,ref,undefined,signal())).ok,false)
  assert.deepEqual(paths,[file])
})

test('a selected example remains repeatable and protects only the named behavior',async()=>{
  const ref={thread:'t',tool:'a',revision:0}
  const p={threads:[{id:'t',turns:[{prompt,localCheck:true,mode:'auto',
    tools:[{id:'a',name:'Examples',status:'done',examplePath:file}]}]}]}
  const check=await repeatCheck(p,workspace(),ref,undefined,signal())
  assert.equal(check.ok,true)
  p.protectedChecks=await changeProtection(p,workspace(),{...ref,enabled:true},undefined,signal())
  const guard=source=>verifyProtected(p,workspace(source),[file],undefined,signal(),()=>{})
  await guard(good.replace('return a-b','return a*b'))
  await assert.rejects(guard(good.replace('return a+b','return a*b')),/did not pass/)
})
