import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {appRuntime,makeApp,makeWindowsApp} from '../desktop/bundle-app.mjs'

const html='<!doctype html><main>🪴 Keep</main>'
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'vela-build-app-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const root=join(dir,'project'),parent=join(dir,'saved'),runtime=join(dir,'build','app-host')
  for(const path of [root,parent,runtime])mkdirSync(path,{recursive:true})
  const manifest={}
  for(const file of ['App.exe','Notices.txt']){
    const data=(file==='App.exe'?'MZ':'Native host terms\nreact (when bundled)\n')+'inert test file'.repeat(12)
    writeFileSync(join(runtime,file),data)
    manifest[file]=createHash('sha256').update(data).digest('hex')
  }
  writeFileSync(join(dir,'build','app-host.json'),JSON.stringify(manifest))
  const calls=[]
  let stale=false
  const input={name:'Local app',root,validate:()=>{if(stale)throw Error('stale')}}
  const settings={signal:new AbortController().signal,input,
    runtime:()=>appRuntime(dir),
    tryPage:async(_files,steps,_signal,options)=>{
      assert.deepEqual(steps,[])
      assert.ok(options.startup&&options.standalone)
      calls.push(options.width)
      return {count:0,html}
    },
    choose:async()=>{calls.push('choose');return parent}
  }
  return {settings,calls,root,parent,dir,mark:()=>{stale=true},run:options=>makeWindowsApp({...settings,...options})}
}

test('Windows export opens both layouts before the chooser and keeps files outside the project',async t=>{
  const f=fixture(t)
  const {folder}=await f.run()
  assert.deepEqual(f.calls,[390,1040,'choose'])
  assert.deepEqual(readdirSync(f.root),[])
  assert.deepEqual(readdirSync(folder).sort(),['App.exe','Notices.txt','app.vela'])
  assert.equal(readFileSync(join(folder,'app.vela'),'utf8'),html)
})

test('inconclusive startup, runtime errors, blank or divergent screens do not offer a save',async t=>{
  for(const result of [null,{count:0,reason:'uncaught'},{count:0,reason:'blank'},{count:0,html:html+'x'}]){
    const f=fixture(t)
    await assert.rejects(f.run({tryPage:async(...a)=>a[3].width===390?f.settings.tryPage(...a):result}))
    assert.deepEqual(f.calls,[390])
    assert.deepEqual(readdirSync(f.parent),[])
  }
})

test('cancel, stale project, nested destination and altered runtime never create a copy',async t=>{
  const f=fixture(t)
  assert.equal(await f.run({choose:async()=>''}),null)
  await assert.rejects(f.run({choose:async()=>f.root}),/outside/)
  writeFileSync(join(f.dir,'build','app-host','App.exe'),'MZ'+'Changed'.repeat(40))
  await assert.rejects(f.run(),/damaged/)
  assert.deepEqual(readdirSync(f.parent),[])
  const g=fixture(t)
  await assert.rejects(g.run({choose:async()=>{g.mark();return g.parent}}),/stale/)
  assert.deepEqual(readdirSync(g.parent),[])
})

function web(f,options={}){
  return makeApp({...f.settings,format:'browser',runtime:format=>appRuntime(f.dir,null,format),...options})
}

test('standalone browser export verifies both widths, keeps notices and never copies a binary',async t=>{
  const f=fixture(t)
  const {folder,document}=await web(f)
  assert.deepEqual(f.calls,[390,1040,'choose'])
  assert.deepEqual(readdirSync(folder),['index.html'])
  const contents=readFileSync(document,'utf8')
  assert.ok(contents.startsWith(html))
  assert.match(contents,/react \(when bundled\)/)
  assert.doesNotMatch(contents,/Native host terms/)
  const again=await web(f)
  assert.notEqual(again.folder,folder)
  assert.equal(readFileSync(document,'utf8'),contents)
  assert.deepEqual(readdirSync(f.root),[])
})

test('browser export rejects changed notices, a stale draft, redirected destinations and unknown formats',async t=>{
  const f=fixture(t)
  await assert.rejects(web(f,{format:'file'}),/format/)
  assert.equal(await web(f,{choose:async()=>null}),null)
  await assert.rejects(web(f,{choose:async()=>f.root}),/outside/)
  writeFileSync(join(f.dir,'build','app-host','Notices.txt'),'altered'.repeat(60))
  await assert.rejects(web(f),/damaged/)
  assert.deepEqual(readdirSync(f.parent),[])
  const g=fixture(t)
  await assert.rejects(web(g,{choose:async()=>{g.mark();return g.parent}}),/stale/)
  assert.deepEqual(readdirSync(g.parent),[])
})

test('browser export never prompts on mismatched output and rolls back a late validation failure',async t=>{
  const f=fixture(t)
  await assert.rejects(web(f,{tryPage:async(...a)=>({count:0,html:html+a[3].width})}),/changed/)
  assert.deepEqual(f.calls,[])
  const input={...f.settings.input,validate(){
    const [folder]=readdirSync(f.parent)
    if(folder&&readdirSync(join(f.parent,folder)).length)throw Error('intervening edit')
  }}
  await assert.rejects(web(f,{input}),/intervening edit/)
  assert.deepEqual(readdirSync(f.parent),[])
})

