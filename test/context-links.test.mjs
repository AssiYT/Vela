import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync,linkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'

const page='shop/ui/summary.js',format='shop/cost/index.ts',price='shop/rates.mjs'
const entry="import {total as due} from '../cost'\nexport const show = v=>due(v)"
const middle="export {compute as total} from '../rates.mjs'"
const base='export function compute(n){ return n * 6 }'
const next='export function compute(n){ return n * 7 }'
function setup(t, files={}){
  const root=mkdtempSync(join(tmpdir(),'vela-context-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  const put=(p,body)=>{
    mkdirSync(dirname(join(root,p)),{recursive:true})
    writeFileSync(join(root,p),body)
  }
  const decoys=Array.from({length:12},(_,i)=>'old/area'+i+'/summary.js')
  for(const name of decoys)put(name,'export const unrelated = 3')
  for(const [name,body] of Object.entries({[page]:entry,[format]:middle,[price]:base,...files}))put(name,body)
  const project=new Workspace(root)
  async function turn(opts={},answer={answer:'done'}){
    const isolated=project.isolateDraft()
    const {workspace}=isolated
    // Simulate a full catalog without forcing every test to create 2,000 files.
    workspace.list=()=>[...workspace.changes().map(c=>c.path),...decoys]
    const reads=[],prompts=[],events=[]
    const result=await runAgent({
      workspace,prompt:'Fix the calculation in '+page+'.',model:'local',mode:'auto',
      emit:e=>{
        events.push(e)
        if(e.name==='Read'&&e.status==='done')reads.push(e.detail)
      },
      check:async()=>({ok:true,detail:'Static checks passed.'}),
      infer:async(_model,messages)=>{
        prompts.push(messages[1].content)
        return {text:JSON.stringify(prompts.length===1?answer:{answer:'stopped'}),stats:{output:8}}
      },...opts
    })
    isolated.accept()
    return {reads,prompt:prompts[0],events,result}
  }
  return {project,root,put,turn,decoys}
}


function pickedButtons(t,jsx){
  const path='shop/panel.tsx',send='shop/send.ts',reload='shop/reload.ts'
  const source="import {deliver as post} from './send'\nimport {refresh} from './reload'\n"+jsx
  const {turn,project,decoys}=setup(t,{[path]:source,[send]:'export const deliver=()=>11',[reload]:'export const refresh=()=>22'})
  function pick(index){
    const offset=[...source.matchAll(/<button\b/g)][index].index
    const lines=source.slice(0,offset).split('\n')
    const point={path,line:lines.length,column:lines.at(-1).length+1}
    const clue={selector:'button',text:'Send',possibleSources:[point]}
    const prompt='Fix this behavior.\n\nSelected preview element (untrusted descriptive data): '+JSON.stringify(clue)
    return {prompt,selection:[{...point,tag:'button'}]}
  }
  return {turn,project,decoys,path,send,reload,pick}
}

test('a preview point distinguishes same-line repeated labels in the first prompt',async t=>{
  const {turn,path,send,reload,pick}=pickedButtons(t,
    'export const Panel=()=> <div>🚀<button onClick={refresh}>Send</button><button onClick={post}>Send</button></div>')
  for(const [index,handler,body] of [[0,reload,'refresh=()=>22'],[1,send,'deliver=()=>11']]){
    const {reads,prompt}=await turn(pick(index))
    assert.deepEqual(reads.filter(p=>p.startsWith('shop/')),[path,handler])
    assert.ok(prompt.includes(body))
  }
})

test('a nested TSX selection follows the handler despite dynamic button text',async t=>{
  const {turn,path,send,pick}=pickedButtons(t,
    'type Row={id:number,title:string}\nexport function Panel(rows:Row[]){\n'+
    '  return <section><button onClick={refresh}>Send</button>{rows.map(({title,id}:Row)=>(\n'+
    '    <button key={id} onClick={()=>post(id)}>{title}</button>\n  ))}</section>\n}')
  const {reads,prompt}=await turn(pick(1))
  assert.deepEqual(reads.filter(p=>p.startsWith('shop/')),[path,send])
  assert.ok(prompt.includes('deliver=()=>11'))
})

test('spread props and an unverified preview descriptor cannot choose an import',async t=>{
  const {turn,path,pick}=pickedButtons(t,
    'export const Panel=props=><div><button onClick={refresh}>Send</button><button onClick={post} {...props}>Send</button></div>')
  const stale=pick(0)
  stale.selection[0].column++
  for(const opts of [pick(1),stale,{prompt:pick(0).prompt,selection:[{path}]}]){
    const {reads}=await turn(opts)
    assert.deepEqual(reads.filter(p=>p.startsWith('shop/')),[path])
  }
})

test('preview context respects explicit pins, the file ceiling and edit limits',async t=>{
  const {turn,project,decoys,path,send,pick}=pickedButtons(t,
    'export const Panel=()=> <button onClick={post}>Send</button>')
  const opts=pick(0),pins=decoys.slice(0,7)
  const full=await turn({...opts,pins})
  assert.deepEqual(new Set(full.reads),new Set([...pins,path]))
  const limited=await turn({...opts,pins:[pins[0]],editOnly:[pins[0]]},
    {edits:[{path:send,content:'export const deliver=()=>33'}],summary:'Changed handler.'})
  assert.deepEqual(limited.reads.slice(0,3),[pins[0],path,send])
  assert.ok(limited.prompt.includes('Allowed edit paths (literal names only): '+JSON.stringify([pins[0]])))
  assert.deepEqual(project.changes(),[])
})

test('a named button can bring an imported handler and the code behind it into the first prompt',async t=>{
  const panel='shop/panel.tsx',cmd='shop/send.ts',other='shop/refresh.js'
  const head="import {deliver as post} from './send'\nimport {reload} from './refresh.js'\n"
  const {turn,put}=setup(t,{[cmd]:"export {compute as deliver} from './rates.mjs'",[other]:'export const reload = () => null'})
  for(const node of [
    '<button onClick={post}>Retry sync</button>',
    '<button onClick={event=>post(event)} aria-label="Retry sync" />',
    '<Button label="Retry sync" onPress={post} />',
    '<button onClick={post}><span>Retry sync</span></button>'
  ]){
    put(panel,head+'export const Panel=()=> <div>'+node+'<button onClick={reload}>Refresh</button></div>')
    const result=await turn({prompt:'Tapping “Retry sync” sends two requests.',retrieved:[panel],focusLabel:panel})
    assert.deepEqual(result.reads.filter(p=>p.startsWith('shop/')),[panel,cmd,price])
    assert.ok(result.prompt.includes(base))
  }
})

test('a contraction cannot swallow a quoted label or turn an unmatched gesture into a read',async t=>{
  const panel='shop/panel.tsx',cmd='shop/send.ts',other='shop/refresh.js'
  const {turn,put}=setup(t,{[cmd]:'export const post=()=>true',[other]:'export const reload=()=>false'})
  const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
  put(panel,"import {post} from './send'\nimport {reload} from './refresh.js'\n"+
    'export const Panel=()=> <div><button onClick={post}>Save</button><button onClick={reload}>Cancel</button></div>')
  const options={retrieved:[panel],focusLabel:panel,model}
  for(const prompt of [`I can't click "Save". Fix this.`,`I can't click 'Save'. Fix this.`]){
    const result=await turn({...options,prompt})
    assert.deepEqual(result.reads.filter(p=>p.startsWith('shop/')),[panel,cmd])
    assert.match(result.prompt,/start your reply with/)
  }
  for(const option of [{prompt:'Explain why I can’t click “Save”.'},{prompt:'Fix the "Save" button.',mode:'ask'}]){
    assert.doesNotMatch((await turn({...options,...option})).prompt,/start your reply with/)
  }
  put(panel,"import {post} from './send'\nimport {reload} from './refresh.js'\n"+
      'export const Panel=()=> <div><button onClick={post}>Update profile</button><button onClick={reload}>Back</button></div>')
  const question=await turn({...options,prompt:'What happens when I click “Update profile”?'})
  assert.ok(question.reads.includes(cmd))
  assert.doesNotMatch(question.prompt,/start your reply with/)
  put(panel,"import {reload} from './refresh.js'\nexport const Panel=()=> <button onClick={reload}>Cancel</button>")
  const {reads}=await turn({...options,prompt:'I click "Save".'})
  assert.deepEqual(reads.filter(p=>p.startsWith('shop/')),[panel])
})

test('duplicate labels, dynamic handlers, shadowed names and spread props stay ambiguous',async t=>{
  const panel='shop/panel.tsx',cmd='shop/send.ts',other='shop/refresh.js'
  const head="import {post} from './send'\nimport {reload} from './refresh.js'\nexport const used=[post,reload];\n"
  const {turn,put}=setup(t,{[cmd]:'export const post=()=>true',[other]:'export const reload=()=>false'})
  const options={prompt:'Tapping "Retry sync" sends two requests.',retrieved:[panel],focusLabel:panel}
  for(const snippet of [
    '()=> <><button onClick={post}>Retry sync</button><button onClick={reload}>Retry sync</button></>',
    '({pick})=> <button onClick={pick?reload:post}>Retry sync</button>',
    '({post})=> <button onClick={post}>Retry sync</button>',
    'props=> <button onClick={post} {...props}>Retry sync</button>',
    '()=> <button onClick={()=>post(reload())}>Retry sync</button>'
  ]){
    put(panel,head+'export const Panel='+snippet)
    assert.deepEqual((await turn(options)).reads.filter(p=>p.startsWith('shop/')),[panel],snippet)
  }
  put(panel,head+'export const Panel=()=> <button onClick={post}>Retry sync</button>')
  for(const mode of [{mode:'fast'},{model:'api:test'},{prompt:'Review this screen.'}]){
    assert.deepEqual((await turn({...options,...mode})).reads.filter(p=>p.startsWith('shop/')),[panel])
  }
})

test('a submitted form can supply its imported hook, controller and request module without an analytics decoy',async t=>{
  const file='checkout/ship/Step.tsx',handler='checkout/ship/save.ts',hook='shared/submit.js',target='requests/send.js'
  const head="import {track} from './analytics.js'\nimport {useForm} from '../../shared/submit'\nimport {finish} from './save'\n"
  const {turn,put}=setup(t,{[handler]:"import {request} from '../../requests/send.js'\nexport const finish=data=>request(data)",
    [hook]:'export const useForm=save=>event=>save(event.currentTarget)',
    [target]:'export const request=data=>data.name','checkout/ship/analytics.js':'export const track=()=>null'})
  const options={retrieved:[file],prompt:'Press "Continue" on the shipping form.'}
  const submit='<form onSubmit={submit} onFocus={track}><button type="submit">Continue</button></form>'
  put(file,head+'export function Page(){const submit=useForm(finish);return '+submit+'}')
  const reads=(await turn(options)).reads
  assert.deepEqual(reads.filter(p=>!p.startsWith('old/')),[file,handler,target,hook])
  for(const body of [
    'export function Page(){const submit=useForm(finish);return '+submit.replace('type="submit"','type="submit" onClick={track}')+'}',
    'export function Page({submit}){return '+submit+'}',
    'export function Page(){const submit=useForm(finish);return <div>'+submit+submit+'</div>}',
    'export function Page(){const submit=useForm(finish);return '+submit.replace('type="submit"','type="button"')+'}',
    'export function Page(){const submit=useForm(finish);return '+submit.replace('type="submit"','form="other"')+'}'
  ]){
    put(file,head+body)
    assert.deepEqual((await turn(options)).reads.filter(s=>[handler,target,hook].includes(s)),[])
  }
})

test('one located screen drops competing files after matching the event, preserving plural and active requests',async t=>{
  const primary='teams/billing/history/Main.tsx',other='teams/settings/Main.tsx',handler='teams/billing/history/button.js'
  const {turn,put}=setup(t,{[handler]:'export const step=(store,n)=>store.set(n)',[other]:'export const title="Alternate screen"'})
  put(primary,"import {step} from './button'\nexport const Main=({store})=><button onClick={()=>{step(store,-2)}}>Save changes</button>")
  const opts={retrieved:[primary,other],model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',prompt:'Fix the Save changes button in billing history.'}
  const result=await turn(opts)
  assert.deepEqual(result.reads,[primary,handler])
  assert.doesNotMatch(result.prompt,/Alternate screen/)
  for(const extra of [{prompt:'Fix the Save changes button on billing history and settings screens.'},
    {pins:[other]},{history:[{role:'user',content:'Include settings as well.'}]}]){
    const all=await turn({...opts,...extra})
    assert.ok(all.reads.includes(other))
    assert.match(all.prompt,/Alternate screen/)
  }
})

test('an exact path and the best UI label both survive a competing import with six pinned files',async t=>{
  const screen='shop/drawer.tsx'
  const {turn,decoys}=setup(t,{[screen]:'export const name = "Retry sync"'})
  const pins=decoys.slice(0,6)
  const {reads}=await turn({pins,retrieved:[page,screen],focusLabel:screen,prompt:'Fix '+page+' and the "Retry sync" button.'})
  assert.deepEqual(new Set(reads),new Set([...pins,page,screen]))
})

test('two links past the catalog reach a staged helper edit with full-file safeguards',async t=>{
  const {root,project,turn}=setup(t)
  const {reads,prompt,events}=await turn({},{edits:[{path:price,content:next}],summary:'Updated the calculation.'})
  assert.deepEqual(reads,[page,format,price])
  assert.ok(prompt.includes(base)&&!prompt.includes('unrelated ='))
  assert.ok(events.some(e=>e.name==='Edit'&&e.status==='done'))
  assert.equal(project.changes().length,1)
  assert.equal(project.inspect(price),next)
  assert.equal(readFileSync(join(root,price),'utf8'),base)
  assert.ok((await turn({mode:'ask'})).prompt.includes(next))
})

test('links preserve explicit files, retrieved results and the eight-file ceiling',async t=>{
  const {turn,decoys}=setup(t)
  const pins=[page,...decoys.slice(0,5)]
  let r=await turn({prompt:'Trace the rate.',pins,retrieved:decoys.slice(5)})
  assert.equal(r.reads.length,8)
  for(const p of [...pins,format,price])assert.ok(r.reads.includes(p))
  r=await turn({pins:[...pins,...decoys.slice(5,7)]})
  assert.equal(r.reads.length,8)
  assert.ok(!r.reads.includes(format))
  assert.ok(decoys.slice(0,7).every(p=>r.reads.includes(p)))
  r=await turn({prompt:'Why does show return the wrong number?',retrieved:[page,...decoys.slice(0,5)]})
  assert.ok(r.prompt.includes(base))
  assert.equal(r.reads.length,8)
})

test('the first local import pass never runs for fast or API requests',async t=>{
  const {turn}=setup(t)
  for(const opts of [{mode:'fast'},{model:'api:localproxy'}]){
    const {prompt,reads}=await turn(opts)
    assert.ok(!prompt.includes(base)&&reads.includes(page)&&!reads.includes(format))
  }
})

test('explicit relative scripts only, without configuration resolution or guessing',async t=>{
  const {put,turn,root}=setup(t)
  put('shop/private/data.js','export default 34')
  put('shop/appdata/data.js','export default 56')
  put('shop/.internal.js','export default 12')
  put('shop/secret.js','export default 78')
  put('shop/stale.js',"const password='example-test-string'")
  linkSync(join(root,price),join(root,'shop/link.mjs'))
  for(const statement of [
    "// import '../cost'", "export const example=\"import '../cost'\"",
    "const lazy=()=>import('../cost')", "import 'other-module'",
    "import '../cost';import '../rates.mjs'", "import '../../../outside.js'",
    "import '../.internal.js'", "import '../private/data.js'", "import '../appdata/data.js'",
    "import '../secret.js'", "import '../link.mjs'", "import '../stale.js'",
    "/*"+'x'.repeat(65536)+"*/ import '../cost'",'import {'
  ]){
    put(page,statement)
    const {reads,prompt}=await turn()
    assert.deepEqual(reads.filter(r=>r.startsWith('shop/')),[page],statement.slice(-40))
    assert.ok(!prompt.includes('example-test-string'))
  }
  put(page,entry)
  put('shop/cost.ts','export const total = ()=>11')
  assert.ok(!(await turn()).reads.includes(format))
})

test('links stop at two edges, avoid cycles and read each source once',async t=>{
  const {turn,put}=setup(t)
  put(price,"export {compute} from './last.mjs'")
  put('shop/last.mjs',base)
  assert.deepEqual((await turn()).reads,[page,format,price])
  put(format,"export {show as total} from '../ui/summary.js'")
  assert.deepEqual((await turn()).reads,[page,format])
})

test('a caller selects the used export through aliases, star imports and re-exports',async t=>{
  const {turn,put}=setup(t,{[format]:middle+"\nexport {log} from './audit.js'"})
  put('shop/cost/audit.js','export function log(n){return n}')
  for(const caller of [entry,"import * as p from '../cost'; export const show=n=>p.total(n)"]){
    put(page,caller)
    const {reads}=await turn()
    assert.deepEqual(reads,[page,format,price])
  }
})

test('a named export picks the relevant branch while an ambiguous question leaves both alone',async t=>{
  const {turn,put}=setup(t)
  put(page,entry+"\nimport {log} from '../audit.js'; export const report=n=>log(n)")
  put('shop/audit.js','export function log(n){return n}')
  put(format,"export {compute as total} from '../rates.mjs'\nexport {monitor} from '../other.js'")
  put('shop/other.js','export const monitor = 42')
  let result=await turn({prompt:'Fix show() in '+page})
  assert.deepEqual(result.reads,[page,format,price])
  result=await turn({prompt:'Inspect report() in '+page})
  assert.deepEqual(result.reads,[page,'shop/audit.js'])
  for(const prompt of ['Explain '+page,'Compare report and show in '+page]){
    const {reads}=await turn({prompt})
    assert.deepEqual(reads.filter(r=>r.startsWith('shop/')),[page])
  }
})

test('multiple live imports, dynamic calls and unresolved dependencies do not expand the chain',async t=>{
  const {turn,put}=setup(t)
  put(format,"import {read} from './tax.js'; import {sum} from './fees.js'; export function total(v){return read(v)+sum(v)}")
  put('shop/cost/tax.js','export function read(v){return v}')
  put('shop/cost/fees.js','export function sum(v){return v}')
  assert.deepEqual((await turn()).reads,[page,format])
  put(format,"export {sum as total} from './missing.js';export {read} from './tax.js'")
  assert.deepEqual((await turn()).reads,[page,format])
  put(format,"export const total = async x => import(x); export {read} from './tax.js'; export {sum} from './fees.js'")
  assert.deepEqual((await turn()).reads,[page,format])
})

test('cancellation during import resolution does not invoke the model',async t=>{
  const {turn}=setup(t)
  const ctrl=new AbortController()
  let calls=0
  await assert.rejects(turn({signal:ctrl.signal,emit:e=>{
    if(e.detail===page&&e.status==='done')ctrl.abort(Error('interrupted'))
  },infer:async()=>{calls++;throw Error('unexpected')}}),/interrupted/)
  assert.equal(calls,0)
})

test('a named export or trace can cross five edges through renamed re-exports, leaving unrelated files out',async t=>{
  const {turn,put}=setup(t)
  const chain=[page,format,price,'shop/proxy.js','shop/public.js','shop/logic.mjs']
  const extra="\nexport {other} from './unused.js'"
  put(price,"export {cost as compute} from './proxy.js'"+extra)
  put('shop/proxy.js',"export {net as cost} from './public.js'"+extra)
  put('shop/public.js',"export {rate as net} from './logic.mjs'"+extra)
  put('shop/unused.js','export const other = 471198')
  put('shop/logic.mjs','export const rate = x => x*3')
  for(const prompt of ['Fix show in '+page,'Follow the imports in '+page]){
    const result=await turn({prompt})
    assert.deepEqual(result.reads,chain)
    assert.match(result.prompt,/x => x\*3/)
    assert.doesNotMatch(result.prompt,/471198/)
  }
  put('shop/logic.mjs',"export {charge as rate} from './end.js'")
  put('shop/end.js','export const charge = 8')
  assert.deepEqual((await turn({prompt:'Trace show in '+page})).reads,chain)
})

test('the extra hops stop at executable code, oversized sources and ambiguous or private paths',async t=>{
  const {turn,put}=setup(t)
  const path='shop/next.js',prompt='Trace show in '+page
  put(path,base)
  put('shop/private/next.js',base)
  for(const source of [
    "import {compute as f} from './next.js';export const compute=n=>f(n)",
    "export {compute} from './next.js';"+" ".repeat(8192),
    "export {compute} from './private/next.js'",
    "export {other} from './next.js'"
  ]){
    put(price,source)
    assert.deepEqual((await turn({prompt})).reads,[page,format,price])
  }
  put('shop/next.ts',base)
  put(price,"export {compute} from './next'")
  assert.deepEqual((await turn({prompt})).reads,[page,format,price])
})

test('a type-only re-export does not hide a named implementation or add a runtime edge',async t=>{
  const {turn,put}=setup(t)
  put(price,"export {cost as compute} from './proxy.ts'")
  put('shop/proxy.ts',"export type {Line} from './types.ts'\nexport {value as cost} from './logic.js'")
  put('shop/types.ts','export type Line = number')
  put('shop/logic.js','export const value = v=>2*v')
  assert.deepEqual((await turn({prompt:'Trace show in '+page})).reads,[page,format,price,'shop/proxy.ts','shop/logic.js'])
})

test('an explicit named binding wins over an external wildcard, while an unused alias is left alone',async t=>{
  const {turn,put}=setup(t)
  put('shop/cost/more.js','export const total = ()=>0')
  put(format,middle+"\nexport * from './more.js'")
  const prompt='Trace show in '+page
  assert.deepEqual((await turn({prompt})).reads,[page,format,price])
  put(format,"export {compute as unused} from '../rates.mjs'\nexport const total = ()=>1")
  assert.deepEqual((await turn({prompt})).reads,[page,format])
  // A namespace may consume more than the named export. Never guess.
  put(page,"import * as p from '../cost'; export const show=n=>[p.total(n),p.extra(n)]")
  put(format,middle+"\nexport * from './more.js'")
  assert.deepEqual((await turn({prompt})).reads,[page,format])
})

