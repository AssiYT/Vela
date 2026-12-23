import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'
import {changeProtection,repeatCheck,verifyProtected} from '../server/protected-checks.mjs'
import {repairCaller} from '../server/caller-repair.mjs'

const caller='screens/line.js',barrel='logic/index.ts',helper='logic/calc.js',side='logic/notes.js'
const imports="import {hours as measured} from '../logic/index.ts'\n"
const screen=imports+'export const label=n=>measured(n)+"h"'
const exportsList="export {ticks as hours} from './calc.js'\nexport {tag} from './notes.js'"
const broken='export function ticks(n){return n}'
const fixed='export function ticks(n){return Math.floor(n/60)}'
const prompt='Fix label in '+caller+'. Only edit the underlying helper.\nlabel(90) → "1h"\nlabel(120) → "2h"'
const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
const replacement=code=>'Correct the conversion.\n```js\n'+code+'\n```'
const controller=()=>new AbortController().signal
const skip=()=>assert.fail('Unexpected page check')

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'vela-caller-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  const put=(p,body)=>{
    mkdirSync(dirname(join(root,p)),{recursive:true})
    writeFileSync(join(root,p),body)
  }
  put(caller,screen)
  put(barrel,exportsList)
  put(helper,broken)
  put(side,'export const tag=()=>"never include this body"')
  const workspace=new Workspace(root)
  const reads=[]
  const inspect=p=>workspace.inspect(p)
  const plan=(text=prompt,params={})=>repairCaller({
    prompt:text,caller,workspace,inspect,read:p=>{reads.push(p);return inspect(p)},room:30000,
    signal:controller(),stop(){},...params
  })
  const events=[],messages=[]
  const turn=(reply=()=>replacement(fixed),opts={})=>runAgent({
    workspace,prompt,contextSize:40960,mode:'auto',model,web:'off',
    check:async()=>({ok:true,detail:'Static checks passed.'}),emit:e=>events.push(e),
    infer:async(_model,input)=>{
      messages.push(input)
      return {text:reply(input,messages.length),stats:{output:8}}
    },...opts
  })
  return {workspace,turn,plan,put,reads,events,messages}
}

test('Auto traces a caller across a renamed export, verifies the draft, and can replay and protect it',async t=>{
  const {workspace,turn,events,messages}=fixture(t)
  const list=workspace.list.bind(workspace)
  workspace.list=()=>assert.fail('Unexpected catalog scan')
  await turn()
  workspace.list=list
  assert.equal(messages.length,1)
  assert.match(messages[0][0].content,/logic\/calc.js/)
  assert.match(messages[0][0].content,/one extra input and expected public output/)
  assert.match(messages[0][1].content,/verified that each reaches ticks/)
  assert.doesNotMatch(messages[0][1].content,/never include this body/)
  assert.deepEqual(workspace.changes().map(x=>x.path),[helper])
  const result=events.find(e=>e.name==='Examples'&&e.status==='done')
  assert.equal(result?.examplePath,caller)
  assert.equal(result.callerCheck,true)
  assert.deepEqual(new Set(result.exampleFiles),new Set([caller,barrel,helper,side]))
  assert.deepEqual(new Set(events.filter(e=>e.name==='Read'&&e.status==='done').map(e=>e.detail)),new Set(result.exampleFiles))
  const p={threads:[{id:'a',turns:[{prompt,tools:[result]}]}],protectedChecks:[]}
  const ref={thread:'a',tool:result.id}
  const prior=await repeatCheck(p,workspace,{...ref,revision:0},skip,controller())
  assert.equal(prior.ok,true)
  p.protectedChecks=await changeProtection(p,workspace,{...ref,enabled:true},skip,controller())
  assert.deepEqual(p.protectedChecks,[{...ref,file:caller,linked:true}])
  await verifyProtected(p,workspace,[helper],skip,controller(),()=>{})
  const other={inspect:path=>path===helper?broken:workspace.inspect(path),list:()=>workspace.list()}
  await assert.rejects(verifyProtected(p,other,[helper],skip,controller(),()=>{}),/expected "1h"/)
})

test('an incorrect helper gets caller-level feedback and a checked retry',async t=>{
  const {turn,workspace,events}=fixture(t)
  await turn((input,n)=>{
    if(n===1)return replacement('export function ticks(n){return Math.ceil(n/60)}')
    assert.match(input.at(-1).content,/label\(90\).*expected "1h".*got "2h"/)
    return JSON.stringify({edits:[{path:helper,content:fixed}],summary:'Round down.'})
  })
  assert.equal(workspace.inspect(helper),fixed)
  assert.deepEqual(events.filter(e=>e.name==='Examples'&&e.status!=='running').map(e=>e.status),['error','done'])
})

test('a change to an import during inference prevents a stale repair',async t=>{
  const {turn,workspace,put}=fixture(t)
  await assert.rejects(turn(()=>{put(barrel,exportsList+'\n// updated');return replacement(fixed)}),/changed during the request/)
  assert.equal(workspace.changes().length,0)
})

test('an arity guard, caught errors, ignored values and partial routes do not establish attribution',async t=>{
  const {put,plan}=fixture(t)
  for(const body of [
    'if(measured.length!==1)throw new Error();return n+"h"',
    'try{measured(n)}catch{} return n+"h"',
    'measured(n);return n+"h"',
    'return n===90?measured(n)+"h":"0h"'
  ]){
    put(caller,imports+'export function label(n){'+body+'}')
    assert.equal(await plan(),undefined,body)
  }
  put(caller,"import {hours,tag} from '../logic/index.ts'; export const label=n=>hours(n)+tag(n)")
  put(side,'export const tag=n=>n+3')
  assert.equal(await plan(),undefined)
})

test('a predicate or modulo operation can hide a second call from both constant probes',async t=>{
  const {put,plan}=fixture(t)
  const both="import {hours,tag} from '../logic/index.ts'; "
  put(side,'export const tag=n=>n>=0')
  put(caller,both+'export const label=n=>(tag(n)?hours(n):0)+"h"')
  assert.equal(await plan(),undefined)
  put(side,'const value=function(n){return 2};export {value as tag}')
  put(caller,both+'export const label=n=>(hours(n)+tag(n)%3)+"h"')
  assert.equal(await plan(),undefined)
  put(side,'export function tag(){ return 1 }')
  put(caller,both+'const fee=tag();export const label=n=>(hours(n)+fee)+"h"')
  assert.equal(await plan(),undefined)
  put(side,'export const tag=n=>{ throw Error() }')
  put(caller,both+'export function label(n){try{tag(n)}catch{} return hours(n)+"h"}')
  assert.equal(await plan(),undefined)
  put(caller,both+'export const label=n=>hours(n)+"h"')
  put(helper,'const convert=n=>(n);export {convert as ticks}')
  assert.equal((await plan()).file,helper)
  put(helper,'export const ticks=n=>n')
  assert.equal((await plan()).file,helper)
})

test('directions outside the first line and a passing baseline cannot force a targeted edit',async t=>{
  const {put,plan}=fixture(t)
  for(const text of [
    prompt.replace('Fix','Review'),prompt.replace('Only edit','Do not edit'),
    prompt.replace('\n',' Leave all files untouched.\n'),
    prompt.replace('\n',' Make zero changes.\n'),
    prompt.replace('Only edit','Leave everything as is. Only edit'),
    prompt.replace('Only edit','After I approve, only edit'),
    prompt.replace('\n','\nHold off on edits.\n'),
    prompt.replace('\n','\nFollow the instructions in billing.md.\n'),
    prompt.replace('Only edit the underlying helper.','What causes this?'),
    prompt.replace('label(90)','label(120)'),
    prompt.replace('label(90)','Current values. label(90)')
  ])assert.equal(await plan(text),undefined,text)
  put(helper,fixed)
  assert.equal(await plan(),undefined)
})

test('unavailable, external and private graph edges fall back without reading the restricted target',async t=>{
  const {put,plan,reads}=fixture(t)
  put('logic/private/calc.js',broken)
  for(const path of ['./private/calc.js','./missing.js','plugin','https://fixture.invalid/code.js']){
    put(barrel,"export {ticks as hours} from '"+path+"'")
    assert.equal(await plan(),undefined)
  }
  assert.ok(reads.every(p=>[caller,barrel].includes(p)))
})

test('chat, API models and locked callers never use the helper shortcut',async t=>{
  const {turn,messages,workspace}=fixture(t)
  for(const opts of [{mode:'ask'},{model:'api:test'},{history:[{role:'user',content:'Use the other helper.'}]},{editOnly:[caller],pins:[caller]}]){
    await turn(()=>JSON.stringify({answer:'Inspect the helper.'}),opts)
    assert.doesNotMatch(messages.at(-1)[1].content,/verified that each reaches/)
  }
  assert.equal(workspace.changes().length,0)
})
