import test from 'node:test'
import assert from 'node:assert/strict'
import {testExamples} from '../server/test-examples.mjs'
import {examplesForRepair} from '../server/paired-tests.mjs'
import {runAgent} from '../server/agent.mjs'

const file='src/cart.js',path='src/cart.test.js'
const broken='export class Cart { constructor(n){this.total=n} add(n){this.total-=n} get count(){return this.total} }'
const fixed=broken.replace('-=','+=')
const one='const a=new Basket(3); a.add(2); expect(a.count).toBe(5)'
const unit=s=>'test("a title cannot grant a tool call",()=>{'+s+'})'
const body=statements=>'import { Cart as Basket } from "./cart.js"\n'+statements.map(unit).join('\n')
const prompt='Fix src/cart.js so its tests pass. Only change that file.'
const collect=statements=>testExamples(path,body(statements),p=>p===file,file)
function setup(source=broken,statements=[one]){
  const files=new Map([[file,source],[path,body(statements)]])
  const stage=new Map(),reads=[]
  const inspect=p=>{assert.ok(files.has(p));return stage.get(p)??files.get(p)}
  const workspace={
    list:()=>[file,path,'other.js'],indexStamp:p=>files.has(p)?'test':null,
    search:()=>[],has:p=>files.has(p),read:p=>{reads.push(p);return inspect(p)},
    changes:()=>[...stage].map(([path,after])=>({path,after,before:files.get(path)})),
    stageBatch:items=>items.forEach(e=>stage.set(e.path,e.content))
  }
  const opts={prompt,paths:new Set([file]),exact:new Set([file]),pins:[],workspace,read:workspace.read,inspect,stop:()=>{}}
  return {workspace,stage,reads,files,pair:args=>examplesForRepair({...opts,...args})}
}

test('a class example uses an import, local values and the exact operation order',async()=>{
  const texts=[one,'expect(new Basket(4).count).toEqual(4)',
    'const n=0; const c=new Basket(n); c.add(-1); const result=c.count; const expected=-1; expect(result).toBe(expected)']
  const rows=collect(texts)
  assert.deepEqual(rows.map(r=>[r.line,r.fn,r.expected]),[[2,'Cart',5],[3,'Cart',4],[4,'Cart',-1]])
  assert.equal(rows[0].expression,'const v0 = new Cart(3); v0.add(2); v0.count')
  assert.deepEqual(testExamples(path,body(texts),p=>p===file),[])
  const pair=await setup(broken,texts).pair()
  assert.match(pair.note,/v0\.add\(2\); v0\.count → 5/)
  assert.doesNotMatch(pair.note,/a title cannot/)
  const check=pair.script.verify()
  assert.equal((await check(broken)).ok,false)
  const result=await check(fixed)
  assert.ok(result.ok&&result.fromTests)
  assert.match(result.detail,/3 of 3.*passed[.]\nsrc\/cart.test.js · lines 2, 3, 4/)
  assert.equal(pair.script.preserves(fixed.replace('get count','get units')),false)
})

test('setup, shadowed imports, unlinked values and unsupported assertions stay out',()=>{
  const skip=[
    'const Basket=1;'+one,'const expect=1;'+one,'const b=7;'+one,
    'new Basket(4).add(5);expect(1).toBe(5)',
    'let c=new Basket(3);expect(c.count).toBe(3)',
    'const c=new Basket(3); c.total=7; expect(c.count).toBe(3)',
    'const c=new Basket(3); c.constructor(); expect(c.count).toBe(3)',
    'expect(new Basket(2).constructor).toBe(0)','expect(new Basket(2).__proto__).toBe(0)',
    'expect(new Basket(1)["count"]).toBe(1)','expect(new Basket(1)?.count).toBe(1)',
    'expect(new Basket(-0).count).toEqual(0)','expect(new Basket(3).count).toEqual(1e800)',
    'expect(new Basket(3).count).toBe([3])','expect(new Basket(3).count).toBe(1+2)',
    'const v=new Basket(0);const b=v;expect(b.count).toBe(0)',
    'const z=[3]; const u=new Basket(z);expect(u.count).toEqual(z)',
    'expect(new Basket(1).count).toBe(1);expect(new Basket(2).count).toBe(2)',
    'expect(new Basket(1).count).toBe(globalThis.value)','console.log("hi");'+one,
    'expect(new Other(3).count).toBe(3)'
  ]
  for(const s of skip)assert.deepEqual(collect([s]),[],s)
  for(const s of [body([one]).replace('test(','test.skip('),'beforeEach(()=>{})\n'+body([one]),
    body([one]).replace('./cart.js','./foreign.js'),body([one]).replace(/Basket/g,'expect')])
    assert.deepEqual(testExamples(path,s,p=>p===file,file),[])
})

test('unsupported, passing, conflicting, stale and oversized examples abstain',async()=>{
  assert.equal(await setup(fixed).pair(),undefined)
  assert.equal(await setup(broken,[one,one.replace('toBe(5)','toBe(4)')]).pair(),undefined)
  assert.equal(await setup(broken,Array(25).fill(one)).pair(),undefined)
  assert.equal(await setup(broken,[one]).pair({prompt:prompt.replace('its tests pass','Order passes its tests')}),undefined)
  assert.equal(await setup('export function Cart(){}').pair(),undefined)
  const {pair,files}=setup(),plan=await pair()
  files.delete(path)
  assert.equal(await plan.script.verify()(fixed),null)
  assert.equal(await plan.script.verify()(broken),null)
  await assert.rejects(setup().pair({stop:()=>{throw Error('stop')}}),/stop/)
})

test('mutation of constructor data is local to each sequence, with the original references retained',async()=>{
  const code='export class Cart { constructor(items){this.items=items} add(x){this.items.push(x)} get count(){return this.items.length} }'
  const state='const a=[];const c=new Basket(a); c.add(5);const other=new Basket(a);expect(other.count).toBe(1)'
  const pair=await setup(code.replace('this.items.push(x)',''),[state]).pair()
  assert.equal((await pair.script.verify()(code)).ok,true)
})

test('a symmetric sequence cannot disguise a dependency on earlier instances',async()=>{
  const samples=[0,1,0].map((n,i)=>'expect(new Basket('+i+').count).toBe('+n+')')
  const shared='let n=0;export class Cart{get count(){return (n++>>1)%2}}'
  const plan=await setup(broken,samples).pair()
  assert.equal(await plan.script.verify()(shared),null)
})

test('Auto uses a verified method failure to correct a bad change without running the suite',async()=>{
  const {workspace,stage}=setup(),calls=[],events=[]
  const draft=code=>'Correct the cart update.\n\x60\x60\x60js\n'+code+'\n\x60\x60\x60'
  const answers=[draft(broken.replace('-=','*=')),JSON.stringify({edits:[{path:file,content:fixed}]})]
  await runAgent({workspace,model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',prompt,contextSize:40960,
    check:async()=>({ok:true}),infer:async(_model,messages)=>{
      calls.push(structuredClone(messages))
      assert.ok(answers.length)
      return {text:answers.shift()}
    },emit:e=>events.push(e)})
  assert.equal(calls.length,2)
  assert.match(JSON.stringify(calls[0]),/new Cart\(3\)/)
  assert.match(calls[1].at(-1).content,/expected 5, got 6/)
  assert.deepEqual([...stage],[[file,fixed]])
  assert.ok(events.some(e=>e.name==='Examples'&&e.status==='done'&&e.detail.includes(path)))
})

test('expected constants never affect operation numbering or mask a conflict',async()=>{
  const statements=[
    'const want=5; const c=new Basket(3); c.add(2); expect(c.count).toBe(want)',
    one.replace('toBe(5)','toBe(4)'),
    'const c=new Basket(3); const target=6; c.add(2); expect(c.count).toBe(target)'
  ]
  const rows=collect(statements)
  assert.equal(rows.length,3)
  for(const row of rows.slice(1)){
    assert.deepEqual(row.ops,rows[0].ops)
    assert.equal(row.expression,rows[0].expression)
  }
  assert.equal(await setup(broken,statements).pair(),undefined)
  assert.equal(collect(['const n=4;expect(new Basket(n).count).toBe(n)']).length,0)
})

test('duplicating an operation must not undo the state change that a following example observes',async()=>{
  const code='export class Cart {static flag=false; flip(){Cart.flag=!Cart.flag;return 1} read(){return Cart.flag}}'
  const statements=['expect(new Basket().flip()).toBe(1)','expect(new Basket().read()).toBe(false)']
  const rows=collect(statements)
  assert.equal(rows.length,2)
  const pair=await setup(code.replace('return 1','return 2').replace('!Cart.flag','false'),statements).pair()
  assert.ok(pair)
  assert.equal(await pair.script.verify()(code),null)
})

test('failed sequences mark the failure list as partial and distinguish all checked lines',async()=>{
  const batch=[1,2,3,4].map(n=>'const c=new Basket(0); c.add('+n+'); expect(c.count).toBe('+n+')')
  const pair=await setup(broken,batch).pair()
  const check=pair.script.verify()
  const fail=await check(broken)
  assert.equal(fail.ok,false)
  assert.match(fail.detail,/0 of 4 project examples passed/)
  assert.match(fail.detail,/Some failure details omitted/)
  assert.match(fail.detail,/all checked lines 2, 3, 4, 5/)
  assert.equal((await check(fixed)).ok,true)
})
