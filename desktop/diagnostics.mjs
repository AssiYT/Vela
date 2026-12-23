// Runs in the packaged main process using a new, isolated profile. No GUI,
// project discovery outside that profile, network access or model loading.
import {strict as assert} from 'node:assert'
import {EventEmitter} from 'node:events'
import {existsSync,lstatSync,readdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,relative,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'

export async function inspectPreviewCheck(tryPage){
  const {Workspace}=await import('../server/workspace.mjs')
  const {runAgent}=await import('../server/agent.mjs')
  const {repeatPageCheck,checkRequestedPage}=await import('../server/page-qa.mjs')
  const {directJourney}=await import('../server/journey.mjs')
  const {check}=await import('../server/checks.mjs')
  const dir=join(process.env.VELA_DATA,'preview-check')
  const {mkdirSync}=await import('node:fs')
  mkdirSync(dir)
  const workspace=new Workspace(dir)
  const prompt='Make a counter with an "Add" button. Start at "Total 0" and add one on each click.'
  const activation=[{op:'check',name:'Include tax'},{op:'visible',text:'Total 110'}]
  const boot=html=>tryPage({'index.html':html},[],new AbortController().signal,{startup:true})
  assert.deepEqual(await boot('<script>Promise.reject("private error")</script>'),{count:0,reason:'uncaught'})
  assert.deepEqual(await boot('<script>try {throw Error("handled")} catch {}</script>'),{count:0})
  assert.equal(await boot('<script src="missing.js"></script>'),null)
  assert.equal(await boot('<link rel="stylesheet" href="missing.css"><script></script>'),null)
  assert.equal(await boot('<style>@import "missing.css";</style><script></script>'),null)
  const toggle='<label><input type="checkbox" style="position:absolute;opacity:0;pointer-events:none">Include tax</label>'+
    '<output>Total 100</output><script>document.querySelector("input").onchange=()=>document.querySelector("output").textContent="Total 110"</script>'
  assert.deepEqual(await tryPage({'index.html':toggle},activation,new AbortController().signal),{count:2})
  const cover='<div style="position:fixed;inset:0;background:white;z-index:2"></div>'
  assert.equal(await tryPage({'index.html':toggle+cover},activation,new AbortController().signal),null)
  const drawer='<div style="height:0;overflow:hidden">Saved</div>'
  assert.deepEqual(await tryPage({'index.html':drawer},[{op:'absent',text:'Saved'}],new AbortController().signal),{count:1})
  const bad='<button>Add</button><output>Total 0</output><script src="logic.js"></script>'
  const script="let value=0;document.querySelector('button').onclick=()=>document.querySelector('output').textContent='Total '+value"
  const answers=[
    {edits:[{path:'index.html',content:bad},{path:'logic.js',content:script}]},
    {try:[['visible','Total 0'],['click','Add'],['visible','Total 1'],['click','Add'],['visible','Total 2']]},
    {edits:[{path:'logic.js',find:"'Total '+value",replace:"'Total '+(++value)"}],summary:'Repaired.'}
  ]
  const events=[]
  const result=await runAgent({workspace,check,tryPage,prompt,model:'fixture.gguf',web:'off',
    emit:e=>{if(e.name==='Try app')events.push(e)},
    infer:async()=>({text:JSON.stringify(answers.shift()),stats:{stop:'stop'}})})
  assert.equal(result,'Repaired.')
  assert.deepEqual(events.map(e=>e.status),['running','error','running','done'])
  const final=events.at(-1)
  const project={threads:[{id:'thread',turns:[{prompt,tools:[final]}]}]}
  const rerun=()=>repeatPageCheck(project,workspace,{thread:'thread',tool:final.id,revision:0},tryPage,new AbortController().signal)
  assert.equal((await rerun()).ok,true)
  // An app can paint the requested text just before an uncaught exception.
  const working=workspace.read('logic.js')
  const steps=directJourney('Try: click “Add” → see “Total 1” → click “Add” → see “Total 2”','auto')
  const explicit=()=>checkRequestedPage(workspace,steps,tryPage,new AbortController().signal)
  const verified=await explicit()
  assert.ok(verified.ok,verified.detail)
  assert.deepEqual(verified.trial.steps.at(-1),['visible','Total 2'])
  workspace.stage('logic.js',working+';if(innerWidth>600)document.querySelector("button").onclick=null')
  const wide=await explicit()
  assert.equal(wide.ok,false)
  assert.match(wide.detail,/Step 2 at 1040 px failed/)
  assert.equal(wide.trial,undefined)
  for(const injection of [
    "throw Error('private crash message')",
    "document.querySelector('button').addEventListener('click',()=>Promise.reject('private rejection'))"
  ]){
    workspace.stage('logic.js',working+';'+injection)
    const crashed=await rerun()
    assert.equal(crashed.ok,false,'An uncaught exception invalidates the apparent pass')
    assert.match(crashed.detail,/script threw an error/)
    assert.doesNotMatch(crashed.detail,/private/)
  }
  workspace.stage('logic.js',working+";try {throw Error('handled')} catch {}")
  assert.equal((await rerun()).ok,true)
  workspace.stage('logic.js',script)
  const broken=await rerun()
  assert.equal(broken.ok,false)
  assert.match(broken.detail,/Step 3/)
  assert.equal(workspace.read('logic.js'),script)
  const fixPrompt='Fix this check on the current page.\nTry: click "Add" → see "Total 1"'
  const repair=replace=>runAgent({workspace,check,tryPage,prompt:fixPrompt,model:'fixture.gguf',web:'off',
    signal:AbortSignal.timeout(8500),infer:async()=>({text:JSON.stringify({edits:[
      {path:'logic.js',find:"'Total '+value",replace}]})})})
  assert.match(await repair("'Total '+(value+2)"),/unchanged/)
  assert.equal(workspace.read('logic.js'),script)
  assert.match(await repair("'Total '+(++value)"),/Staged a repair/)
  assert.equal(workspace.read('logic.js'),working)
  assert.equal((await rerun()).ok,true)
  // Use a separate in-memory draft. The failed click must reach the imported
  // helper, not the adjacent function behind a different control.
  const {traceInteraction}=await import('../server/trace-interaction.mjs')
  const counter=new Workspace(dir)
  counter.stage('counts.ts',[
    'export function subtract(n:number){return n-1}',
    'export function increment(n:number){return n+2}'
  ].join('\n'))
  counter.stage('App.tsx',`import React,{useState} from 'react'
import {subtract,increment} from './counts'
export default function App(){
  const [total,setTotal]=useState(0)
  return <main><button onClick={()=>setTotal(increment(total))}>Add</button>
    <button onClick={()=>setTotal(subtract(total))}>Remove</button>
    <output>Total {total}</output></main>
}`)
  const walk=directJourney('Try: click "Add" → see "Total 1"','auto')
  const signal=AbortSignal.timeout(15000)
  let captured
  const mismatch=await checkRequestedPage(counter,walk,tryPage,signal,{
    capture:(_files,compiled)=>{captured=compiled}
  })
  assert.equal(mismatch.ok,false)
  assert.equal(mismatch.fixable,true,mismatch.detail)
  assert.equal(captured?.failure?.count,1,mismatch.detail)
  assert.equal(captured.failure.reason,'not-visible')
  const trace=await traceInteraction(captured,walk,tryPage,signal)
  const helper=trace.find(hit=>hit.path==='counts.ts')
  assert.deepEqual(helper?.lines,[2],'Expected only increment() in counts.ts')
  const {appSnapshot}=await import('../server/app-snapshot.mjs')
  const {makeWindowsApp,appRuntime}=await import('./bundle-app.mjs')
  const {app}=await import('electron')
  const runtime=()=>appRuntime(join(import.meta.dirname,'..'),app.isPackaged?process.resourcesPath:undefined)
  const exported=[]
  const simple=new Workspace(dir)
  simple.stage('index.html','<!doctype html><meta charset="utf-8"><title>My list</title><link rel="stylesheet" href="style.css"><main><button>Keep</button><output></output></main><script defer src="app.js"></script>')
  simple.stage('app.js',`document.querySelector("output").textContent=localStorage.getItem("item")||"Start"
document.querySelector("button").onclick=()=>localStorage.setItem("item","Saved")`)
  simple.stage('style.css','button{color:rebeccapurple}')
  simple.stage('unrelated.js','throw Error("unrelated")')
  const fresh=AbortSignal.timeout(20000)
  for(const [w,entry] of [[simple,'index.html'],[counter,'App.tsx']]){
    const source=await appSnapshot(w,entry,fresh)
    const result=await makeWindowsApp({input:{...source,root:dir,name:'Offline'},signal:fresh,
      choose:async()=>process.env.VELA_DATA,runtime,tryPage})
    const html=readFileSync(join(result.folder,'app.vela'),'utf8')
    assert.doesNotMatch(html,/__velaUncaught|setupFrameStorage|setupPicker|throw Error\("unrelated"\)/)
    assert.match(html,entry==='index.html'?/localStorage\.getItem/:/Remove/)
    assert.equal(lstatSync(result.executable).size,lstatSync(runtime().launcher).size)
    exported.push(entry)
  }
  assert.deepEqual(readdirSync(dir),[])
  const firstScreen=body=>tryPage({'index.html':'<!doctype html>'+body},[],AbortSignal.timeout(8500),{
    startup:true,standalone:true,preview:{entry:'index.html',bundles:{}}
  })
  for(const body of [
    '<body style="opacity:0"><p>Invisible score</p></body>',
    '<main style="opacity:0"><button>Play</button><canvas></canvas></main>',
    '<div style="overflow:hidden;height:0">Hidden score</div>',
    '<div style="text-indent:-5000px">Offscreen label</div><input style="position:fixed;left:150vw">'
  ])assert.deepEqual(await firstScreen(body),{count:0,reason:'blank'},body)
  const game=await firstScreen('<body style="margin:0;overflow:hidden"><canvas style="position:fixed;inset:0;background:teal"></canvas></body>')
  assert.ok(game?.html&&!game.reason,'A visible canvas game needs no text or buttons')
  assert.ok((await firstScreen('<main style="display:contents">Visible score</main>'))?.html)
  const reopen=directJourney('Try: click "Keep" → reopen → see "Saved item"','auto')
  assert.equal(reopen?.[1].op,'reopen')
  const persist=name=>({'index.html':`<!doctype html><button>Keep</button><output></output><script>
    const key='item'+String.fromCharCode(60)+'/script>'
    const out=document.querySelector('output')
    out.textContent=sessionStorage.stale?'Leaked':localStorage.getItem(key)||'Start'
    document.querySelector('button').onclick=()=>{
      sessionStorage.stale='true'
      ${name}.setItem(key,'Saved item')
      out.textContent='Saved item'
    }
  </script>`})
  assert.deepEqual(await tryPage(persist('localStorage'),reopen,fresh),{count:3})
  assert.deepEqual(await tryPage(persist('sessionStorage'),reopen,fresh),{count:2,reason:'not-visible'})
  assert.deepEqual(await tryPage(persist('localStorage'),[{op:'visible',text:'Start'}],fresh),{count:1})
  const freshApp=where=>({'index.html':`<form><label>Title <input id="book"></label>
    <button>Add book</button></form><ul></ul>
    <script>
      const view=document.querySelector('ul')
      view.textContent=localStorage.getItem('saved')||'Empty'
      document.querySelector('form').onsubmit=e=>{
        e.preventDefault()
        view.textContent=document.querySelector('input').value
        ${where}.setItem('saved',view.textContent)
      }
    </script>`})
  const probe=where=>tryPage(freshApp(where),[],fresh,{startup:true,probe:'persist'})
  assert.deepEqual(await probe('localStorage'),{count:0,tested:'restored'})
  assert.deepEqual(await probe('sessionStorage'),{count:0,tested:'missing'})
  return {repaired:true,helper,exported,reopened:true,sample:true}
}

// Check the profile before Electron or the server creates anything. A direct
// invocation must have the same isolation as scripts/verify-windows.mjs.
export function prepareDiagnostics(env=process.env){
  const dir=env.VELA_DATA&&resolve(env.VELA_DATA)
  if(!dir||relative(resolve(tmpdir()),dirname(dir))!==''||!/^vela-verify-[a-zA-Z0-9]{6}$/.test(basename(dir))||
      !lstatSync(dir,{throwIfNoEntry:false})?.isDirectory()||readdirSync(dir).length){
    throw Error('Vela diagnostics require a fresh temporary profile. Run scripts/verify-windows.mjs.')
  }
  const root=realpathSync.native(dir)
  if(relative(realpathSync.native(tmpdir()),dirname(root))!=='')throw Error('Invalid diagnostic profile.')
  env.VELA_DATA=root
  env.VELA_PROJECTS=join(root,'projects')
  env.VELA_MODELS=join(root,'models')
  for(const name of ['VELA_BASE_URL','VELA_MODEL','VELA_API_KEY','VELA_LLAMA'])delete env[name]
}

export function verifyEngine(engine){
  assert.ok(engine&&basename(engine)==='llama-server.exe','Missing packaged llama-server')
  const {openSync,readSync,closeSync}=process.getBuiltinModule('node:fs')
  const root=dirname(engine)
  // Check only the DOS header and the first 26 bytes of the x64 PE header.
  // A nonempty download can be an error page or the wrong type of binary.
  const header=Buffer.alloc(64)
  for(const file of ['llama-server.exe','llama-server-impl.dll','llama-common.dll','llama.dll',
    'mtmd.dll','ggml.dll','ggml-base.dll','ggml-cpu-x64.dll','ggml-cuda.dll','libomp.dll',
    ...(existsSync(join(root,'blackwell/llama-server.exe'))?['blackwell/llama-server.exe']:[]),'blackwell/flyx-standalone.exe',
    'blackwell/FLYX-notices/LICENSE','blackwell/FLYX-notices/NOTICE']){
    const path=join(root,file)
    const info=lstatSync(path,{throwIfNoEntry:false})
    assert.ok(info?.isFile()&&info.size>0,'Missing or empty engine file '+file)
    if(file.startsWith('blackwell/FLYX-notices/'))continue
    const message='Invalid Windows x64 engine binary '+file
    const fd=openSync(path,'r')
    try{
      assert.ok(readSync(fd,header,0,64,0)===64&&header.readUInt16LE(0)===0x5a4d,message)
      const offset=header.readUInt32LE(60)
      assert.ok(offset>=64&&offset+26<=info.size&&readSync(fd,header,0,26,offset)===26,message)
      const flags=header.readUInt16LE(22),sections=header.readUInt16LE(6),optional=header.readUInt16LE(20)
      assert.ok(header.readUInt32LE(0)===0x4550&&header.readUInt16LE(4)===0x8664&&
        header.readUInt16LE(24)===0x20b&&(flags&2)&&!!(flags&0x2000)===file.endsWith('.dll')&&
        sections>0&&optional>=112&&offset+24+optional+40*sections<=info.size,message)
    }finally{closeSync(fd)}
  }
}

export async function inspect({action,serve,engine,packaged}){
  const checks=[]
  const api=(op,b={})=>action(op,b)
  for(const name of ['','main.js','main.css','vela.svg']){
    const response=serve(new Request('vela://app/'+name))
    assert.equal(response.status,200)
    assert.ok((await response.arrayBuffer()).byteLength>250)
  }
  checks.push('resources')
  if(packaged){verifyEngine(engine);checks.push('engine')}
  const s=await api('state')
  assert.equal(s.root,join(process.env.VELA_PROJECTS,'Still'))
  assert.equal(s.models.length,0)
  assert.equal(s.name,'Still')
  assert.ok(s.files.includes('index.html'))
  assert.ok(s.changes.length>0)
  const id=s.id
  await api('memory',{id,command:'note',pinned:true,text:'Keep the focus timer accessible.'})
  let saved
  for(let i=0;i<200;i++){
    saved=await api('memories',{id,query:'focus timer'})
    if(!saved.index.busy)break
    await wait(50)
  }
  assert.equal(saved.count,1)
  assert.ok(saved.items[0].pinned)
  assert.equal(saved.index.files,4,JSON.stringify(saved))
  checks.push('sqlite','worker','memory')
  const blank=await api('new',{name:'Build check'})
  const identity=({id,revision})=>({id,revision})
  const file=join(blank.root,'App.tsx')
  const src="export default function App(){ const value: number = 42; return <div>{value}</div> }"
  const staged=await api('stage',{...identity(blank),path:'App.tsx',content:src})
  assert.equal(existsSync(file),false)
  const check=await api('check',identity(staged))
  assert.equal(check.ok,true,check.detail)
  assert.equal(check.checked,1)
  const compiled=await api('compile',{id:blank.id,entry:'App.tsx',mount:true})
  assert.ok(compiled.code.length>2000)
  checks.push('staging','checks','tsx')
  const applied=await api('apply',identity(staged))
  assert.equal(readFileSync(file,'utf8'),src)
  const undone=await api('undo',identity(applied))
  assert.equal(existsSync(file),false)
  assert.equal(undone.changes.length,0)
  checks.push('apply','undo')
  const setup="export function queue(limit) { return { entries:[], limit, cursor:0, tag:'queue' } }\n"
  const basis=setup+"export function append(q, x) { return {...q, entries:[...q.entries, x]} }\nexport const version = 1"
  const revised=setup+"export function append(q, x) { if(q.entries.length>=q.limit)return q; return {entries:[...q.entries,x], cursor:q.cursor+1, tag:q.tag} }"
  writeFileSync(join(blank.root,'queue.js'),basis)
  writeFileSync(join(blank.root,'caller.js'),"import {version} from './queue.js';console.log(version)")
  const edit=await api('stage',{...identity(undone),path:'queue.js',content:revised})
  const proof=await api('check',identity(edit))
  assert.ok(proof.shapes?.some(s=>s.includes('q.limit')),proof.detail)
  const reportRisk=await api('impact',{...identity(edit),review:true})
  assert.ok(reportRisk.risks.items.some(i=>i.path==='caller.js' && i.message.includes('version')))
  const original=await api('compile',{...identity(edit),entry:'caller.js',original:true})
  assert.match(original.code,/console\.log/)
  checks.push('state-fields','callers','original')
  // Exercise the real dispatcher and packaged QuickJS without a listener,
  // model, or any extra privileges for the renderer.
  const originalFetch=globalThis.fetch
  let count=0
  const events=[]
  const res=Object.assign(new EventEmitter(),{writeHead(){},write(body){events.push(JSON.parse(body))},
    end(){this.writableEnded=true;this.emit('close')}})
  try{
    process.env.VELA_MODEL='diagnostic'
    process.env.VELA_BASE_URL='http://127.0.0.1:99/v1'
    globalThis.fetch=async url=>{
      assert.equal(url,'http://127.0.0.1:99/v1/chat/completions')
      const content=JSON.stringify({edits:[{path:'sum.js',content:'export const sum = (a,b) => a'+(++count===1?'-':'+')+'b'}],summary:'Updated sum.'})
      const packet={choices:[{delta:{content},finish_reason:'stop'}]}
      return new Response('data: '+JSON.stringify(packet)+'\n\ndata: [DONE]\n\n')
    }
    writeFileSync(join(blank.root,'sum.js'),'export const sum = (a,b) => a*b')
    const spec=await api('stage',{...identity(edit),path:'sum.test.js',
      content:"import {sum} from './sum.js'\ntest('adds',()=>{expect(sum(6,7)).toBe(13)})\ntest('subtracts',()=>expect(sum(2,-1)).toEqual(1))"})
    const linked=await api('stage',{...identity(spec),path:'cart/total.ts',
      content:"import {sum} from '../sum.js'; export function total(a:number,b:number){return sum(a,b)}"})
    await action('run',{...identity(linked),mode:'auto',web:'off',model:'api:diagnostic',prompt:'Fix sum.js.\nsum(2, 3) -> 5'},res)
  }finally{
    globalThis.fetch=originalFetch
    delete process.env.VELA_MODEL
    delete process.env.VELA_BASE_URL
  }
  const reply=events.at(-1)?.state
  assert.equal(count,2,reply?.threads[0]?.turns[0]?.answer)
  assert.deepEqual(events.filter(e=>e.name==='Examples').map(e=>e.status),['running','error','running','done'])
  assert.ok(reply.replyEdit&&!reply.replyEdit.redo)
  assert.ok(reply.changes.some(c=>c.path==='sum.js'&&c.after.endsWith('a+b')))
  const target={...identity(reply),path:'sum.js'}
  const hint=await api('compareExamples',target)
  assert.equal(hint.call,'sum(6, 7)')
  const behavior=await api('compareExamples',{...target,call:hint.call})
  assert.equal(behavior.rows[0].before.text,'42')
  assert.equal(behavior.rows[0].after.text,'13')
  await assert.rejects(api('compareExamples',{...target,revision:-1,call:hint.call}),/changed/)
  checks.push('user-examples','repair')
  if(process.argv.includes('--renderer-check')){
    writeFileSync(file,[
      "import {useState} from 'react'; export default function App(){ const label: string = 'Confirm'; const [n,setN]=useState(0); return <main>",
      "  <button>{label}</button>",
      "  <button><span>{label}</span></button>",
      "  <button onClick={()=>setN(n+1)}>Add one</button><output>Total {n}</output>",
      "</main> }"
    ].join('\n'))
  }
  const report={ok:true,checks,files:saved.index.files,compilerBytes:compiled.code.length}
  writeFileSync(join(process.env.VELA_DATA,'diagnostics.json'),JSON.stringify(report))
  return report
}

