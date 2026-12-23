import test from 'node:test'
import assert from 'node:assert/strict'
import {runLocalExamples,inspectRequestExamples} from '../server/request-examples.mjs'
import {protectedChecks,verifyProtected,repeatCheck,changeProtection} from '../server/protected-checks.mjs'

const file='src/public/price.ts'
const src=new Map([
 [file,"import {format} from '../labels.mjs'\nexport function price(n:number){return format(n)}"],
 ['src/labels.mjs',"import {double} from './math.js';export const format=x=>String(double(x))+' coins'"],
 ['src/math.js','export const double=x=>x*2; export const one=1']
])
const request='price(3) -> "6 coins"\nprice(0) -> "0 coins"'
const view=map=>({inspect(path){assert.ok(map.has(path),'Missing '+path);return map.get(path)}})
const signal=()=>new AbortController().signal
const run=(w,entry=file)=>runLocalExamples(w,{file:entry,request},signal())
const ref={thread:'t',tool:'local'}
const project=()=>({threads:[{id:'t',turns:[{localCheck:true,mode:'auto',prompt:'Try: '+file+'\n'+request,
 tools:[{id:'local',name:'Examples',status:'done',examplePath:file,exampleFiles:[...src.keys()]}]}]}]})
const guard=(p,w,paths)=>verifyProtected(p,w,paths,undefined,signal(),()=>{})

test('explicit checks run a bounded graph of local JS, TS and module re-exports',async()=>{
  for(const [name,map] of [[file,src],['public.mts',new Map([...src,['public.mts',"export {price} from './src/public/price.ts'"]])]]){
    const checked=await run(view(map),name)
    assert.ok(checked.ok,checked.detail)
    assert.equal(checked.examplePath,name)
    assert.deepEqual(new Set(checked.exampleFiles),new Set(map.keys()))
  }
  const bad=new Map(src).set('src/math.js','export const double=x=>x+1')
  const result=await run(view(bad))
  assert.equal(result.ok,false)
  assert.match(result.detail,/expected "6 coins", got "4 coins"/)
  assert.equal(result.examplePath,undefined)
  // Automatic checks of staged edits never look up additional files.
  assert.equal(await inspectRequestExamples(request,new Map([[file,src.get(file)]])),null)
})

test('unsupported imports never open a guessed file or execute project configuration',async()=>{
  for(const target of ['../../../../other.js','../.settings.js','/file.js','C:/file.js','node:fs',
    'http://example.org/a.js','..//secret.js','./node_modules/home/index.js','./math','./math.ts?x','./math.json','./thing.d.ts','./math.js#foo']){
    const reads=[]
    const result=await run({inspect(p){
      reads.push(p)
      return "import {format} from '"+target+"';export function price(n){return format(n)}"
    }})
    assert.equal(result.ok,false,target)
    assert.deepEqual(reads,[file])
  }
  for(const text of [
    "export const double=x=>{import('./other.js');return x*2}",
    "export const double=x=>{require('x');return x*2}",
    "export const double=x=>{Date.now();return x*2}",
    "export const double=x=>{Math.random();return x*2}",
    'export const double=x=>{return Intl.NumberFormat().format(x*2)}',
    'export const double=x=>x*2+'.padEnd(65540,' ')+'0'
  ]){
    const result=await run(view(new Map(src).set('src/math.js',text)))
    assert.equal(result.ok,false,text.slice(0,40))
  }
})

test('repeated imports use one snapshot, oversized graphs and mid-run changes cannot pass',async()=>{
  const counts={}
  const shared=new Map(src).set(file,"import {format} from '../labels.mjs';import {one} from '../math.js';export const price=(n:number)=>format(n*one)")
  const w={inspect(p){counts[p]=(counts[p]??0)+1;return shared.get(p)}}
  const result=await run(w)
  assert.ok(result.ok)
  assert.equal(counts['src/math.js'],2)
  const moving={inspect(p){return p==='src/math.js'&&++counts[p]>3?'export const double=()=>-1':shared.get(p)}}
  assert.match((await run(moving)).detail,/file changed/)
  let reads=0
  const huge=await run({inspect(){
    reads++
    return "export {price} from './f"+reads+".js'"
  }})
  assert.equal(huge.ok,false)
  assert.equal(reads,8)
  const stop=new AbortController()
  const pending=runLocalExamples(w,{file,request},stop.signal)
  stop.abort()
  await assert.rejects(pending,/abort/i)
})

test('protection follows a replaced dependency chain and never reads paths supplied by the renderer',async()=>{
  const p=project(),enabled={...ref,enabled:true,file:'outside.js',exampleFiles:['private.js']}
  p.protectedChecks=await changeProtection(p,view(src),enabled,undefined,signal())
  assert.deepEqual(p.protectedChecks,[{...ref,file,linked:true}])
  assert.equal(protectedChecks(p)[0].linked,true)
  const replacement=new Map(src)
  replacement.set('src/labels.mjs',"import {mul} from './new.js';export const format=x=>String(mul(x))+' coins'")
  replacement.set('src/new.js','export const mul=x=>2*x')
  await guard(p,view(replacement),['src/labels.mjs'])
  replacement.set('src/new.js','export const mul=x=>x')
  await assert.rejects(guard(p,view(replacement),['src/new.js']),/expected "6 coins"/)
  assert.equal((await repeatCheck(p,view(replacement),{...ref,revision:0},undefined,signal())).ok,false)
  await guard(p,{inspect:assert.fail},['notes.md'])
  replacement.delete('src/new.js')
  await assert.rejects(guard(p,view(replacement),['src/new.js']),/did not pass/)
  p.threads=[]
  await assert.rejects(guard(p,view(src),['src/math.js']),/unavailable/)
})

