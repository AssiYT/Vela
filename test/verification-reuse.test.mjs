import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {check} from '../server/checks.mjs'
import {exampleGraph} from '../server/example-graph.mjs'

const signal=new AbortController().signal
const change=(path,after,before=null)=>({path,after,before})

test('warm syntax still checks import changes, loader changes and previous warnings',async()=>{
  let provider='export const fee=3'
  const w={
    changes:()=>[change('bill.ts','import {fee} from "./fee.ts"; export const total = fee+2')],
    read(p){assert.equal(p,'fee.ts');return provider}
  }
  assert.equal((await check(w)).ok,true)
  provider='export const amount=3'
  assert.match((await check(w)).detail,/No matching export/)
  const single=(file,text,prior)=>check({changes:()=>[change(file,text,prior)]})
  const ts='const n:number=3'
  assert.equal((await single('sample.ts',ts)).ok,true)
  assert.equal((await single('sample.js',ts)).ok,false)
  const bad='const n=1;n=2'
  assert.equal((await single('bill.js',bad,bad)).ok,true)
  assert.equal((await single('bill.js',bad)).ok,false)
  assert.equal((await single('bill.js','const n=1')).ok,true)
  assert.equal((await single('bill.js','const n=')).ok,false)
})

test('batched checks preserve file order across syntax, data and markup diagnostics',async()=>{
  const changes=[
    change('a.css','h2{'),
    change('b.json','{'),
    change('c.ts','const c ='),
    change('d.txt','hello'),
    change('e.html','<script>let n = ;</script>'),
    change('f.js','let x=2')
  ]
  const run=()=>check({changes:()=>changes})
  const first=await run()
  assert.equal(first.checked,5)
  assert.equal(first.unchecked,1)
  assert.deepEqual(first.detail.split('\n').slice(1,5).map(line=>line.split(/[ :]/)[0]),['a.css','b.json','c.ts','e.html'])
  assert.deepEqual(await run(),first)
})

test('graph reuse still reads each dependency and respects the importer directory',async()=>{
  const root='export {fee} from "./fee.js"'
  const reads=[]
  let source='export const fee=4'
  const graph=dir=>exampleGraph({inspect(p){reads.push(p);return source}},dir+'/main.js',root,signal)
  const first=await graph('a')
  source='export const fee=7'
  const second=await graph('a')
  assert.notEqual(first.texts.get('a/fee.js'),second.texts.get('a/fee.js'))
  assert.equal((await graph('b')).texts.get('b/fee.js'),source)
  source='export const fee=Math.random()'
  assert.equal(await graph('a'),undefined)
  assert.deepEqual(reads,['a/fee.js','a/fee.js','b/fee.js','a/fee.js'])
})

test('compiler calls are bounded, reusable and evicted without relying on timings',async()=>{
  const stub='data:text/javascript,'+encodeURIComponent(
    'export let transforms=0,builds=0,active=0,peak=0;'+
    'export async function transform(){transforms++;active++;peak=Math.max(active,peak);await Promise.resolve();active--;return {warnings:[]}}'+
    'export async function build(){builds++;return {warnings:[],outputFiles:[{}],metafile:{outputs:{out:{imports:[]}}}}}'
  )
  const counts=await import(stub)
  const hooks=registerHooks({resolve(spec,ctx,next){
    if(spec==='esbuild'&&ctx.parentURL.endsWith('?count-compiler'))return {url:stub,shortCircuit:true}
    return next(spec,ctx)
  }})
  let verify,graph
  try{
    verify=(await import('../server/checks.mjs?count-compiler')).check
    graph=(await import('../server/example-graph.mjs?count-compiler')).exampleGraph
  }finally{hooks.deregister()}
  const syntax=i=>change('test.ts','const i='+i)
  const run=()=>verify({changes:()=>[syntax(0)]})
  await run();await run()
  assert.equal(counts.transforms,1)
  await verify({changes:()=>Array.from({length:256},(_,i)=>syntax(i+1))})
  assert.equal(counts.peak,4)
  await run()
  assert.equal(counts.transforms,258)
  const read=i=>graph({},'prices.js','export const fee='+i,signal)
  await read(0);await read(0)
  assert.equal(counts.builds,1)
  for(let i=1;i<=64;i++)await read(i)
  await read(0)
  assert.equal(counts.builds,66)
})
