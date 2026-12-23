'use strict'
// node bench/related-checks/replay.cjs [path-to-installed-Electron]
// This compares saved interaction checks against two hand-written edits.
// No model is involved. The additional walks are retrospective diagnostics.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../..')
const temp=fs.realpathSync.native(os.tmpdir())
function safe(dir){
  assert.equal(path.dirname(dir),temp)
  assert.match(path.basename(dir),/^vela-related-[a-zA-Z0-9]{6}$/)
  assert.equal(fs.realpathSync.native(dir),dir)
  assert.ok(fs.lstatSync(dir).isDirectory())
}

function installed(){
  // Avoid Electron's auto-installer on offline machines.
  const pkg=path.join(root,'node_modules','electron')
  const marker=path.join(pkg,'path.txt')
  if(fs.existsSync(marker)){
    const exe=path.join(pkg,'dist',fs.readFileSync(marker,'utf8').trim())
    if(fs.existsSync(exe))return exe
  }
  throw Error('Install Vela dependencies or pass the path to an installed Electron executable.')
}

if(!process.versions.electron){
  const electron=process.argv[2]?path.resolve(process.argv[2]):installed()
  const dir=fs.mkdtempSync(path.join(temp,'vela-related-'))
  try{
    safe(dir)
    const env={...process.env,VELA_RELATED_TEMP:dir}
    for(const k of Object.keys(env))if(k==='ELECTRON_RUN_AS_NODE'||k.startsWith('VELA_')&&k!=='VELA_RELATED_TEMP')delete env[k]
    const proc=require('node:child_process').spawnSync(electron,[
      '--disable-gpu','--disable-background-networking','--disable-component-update',__filename
    ],{env,windowsHide:true,timeout:480000,encoding:'utf8'})
    if(proc.error)throw proc.error
    const result=path.join(dir,'report.json')
    if(!fs.existsSync(result))throw Error('Missing replay report. '+proc.stderr.slice(-800))
    const report=JSON.parse(fs.readFileSync(result,'utf8'))
    if(report.error)throw Error(report.error)
    assert.equal(proc.status,0,proc.stderr)
    console.log(JSON.stringify(report,null,2))
  }finally{
    safe(dir)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150})
  }
}else{
  const {app,protocol,session}=require('electron')
  const dir=process.env.VELA_RELATED_TEMP
  safe(dir)
  assert.equal(fs.readdirSync(dir).length,0)
  app.disableHardwareAcceleration()
  app.setPath('userData',dir)
  app.setPath('sessionData',dir)
  app.on('window-all-closed',()=>{})
  protocol.registerSchemesAsPrivileged([{scheme:'vela',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
  const finish=report=>{
    fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report),{flag:'wx'})
    app.exit(report.error?1:0)
  }
  app.whenReady().then(()=>{
    session.defaultSession.webRequest.onBeforeRequest((_,done)=>done({cancel:true}))
    return evaluate(dir)
  }).then(finish,e=>finish({error:e.stack||String(e)}))
}

function walk(text,...buttons){
  return [...buttons.map(name=>({op:'click',name})),{op:'visible',text}]
}
// If the original extra expectation already failed on disk it cannot be a
// successful history entry. These alternative behaviors are also tested on
// disk first. Some expose additional regressions, some deliberately do not.
function alternatives(){
  return {
    tabs:walk('Two attachments','Files'),
    undo:walk('Layout: Photo (1)','Add photo','Add photo','Undo'),
    pagination:walk('Page: 1','Next','Next','Next','Previous','Previous'),
    weekday:walk('Ships: Friday','Next business day'),
    bookmarks:walk('Saved: Elm','Toggle Birch','Toggle Elm','Toggle Elm','Toggle Birch','Toggle Elm'),
    laps:walk('Score: 6','Finish lap','Toggle relay'),
    inbox:walk('Showing: 2','Unread')
  }
}
function promptFor(steps){
  return 'Try: '+steps.map(s=>s.op==='click'?'click '+JSON.stringify(s.name):'see '+JSON.stringify(s.text)).join(' → ')
}
function encoded(labels,steps){
  return steps.filter(s=>s.op==='click').map(s=>{
    const i=labels.indexOf(s.name)
    assert.ok(i>=0)
    return i
  }).join('')
}

async function evaluate(folder){
  const load=p=>import(pathToFileURL(path.join(root,p+'.mjs')).href)
  const {Workspace}=await load('server/workspace')
  const {directJourney}=await load('server/journey')
  const {checkRequestedPage}=await load('server/page-qa')
  const {relatedChecks}=await load('server/related-checks')
  const {compareRelated}=await load('server/compare-related')
  const {tryPage}=await load('desktop/try-page')
  assert.ok(fs.existsSync(path.join(root,'public/try-page.js')))
  const records=require('./walks.json')
  const fixtures=require('./mutants.cjs')()
  assert.equal(fixtures.length,10)
  assert.deepEqual(records.map(r=>r.name).sort(),fixtures.map(f=>f.name).sort())
  const rows=[]
  for(const [i,t] of fixtures.entries()){
    const archive=records.find(r=>r.name===t.name)
    assert.equal(encoded(archive.labels,t.steps),archive.request)
    assert.equal(encoded(archive.labels,t.guardSteps),archive.known)
    // Historical fingerprints establish case identity, never a new pass.
    assert.equal(archive.reference,archive.wrong)
    assert.equal(t.extraSteps.length,1)
    assert.equal(t.mutants.length,1)
    const project=path.join(folder,'fixture-'+i)
    fs.mkdirSync(project)
    for(const [p,src] of Object.entries(t.files)){
      const dest=path.resolve(project,p)
      assert.ok(dest.startsWith(project+path.sep))
      fs.mkdirSync(path.dirname(dest),{recursive:true})
      fs.writeFileSync(dest,src,{flag:'wx'})
    }
    const original=new Workspace(project)
    const history={threads:[],revision:1,memory:true}
    const extra=t.extraSteps[0], alternative=alternatives()[t.name]
    async function run(w,steps,expected,tag){
      const prompt=promptFor(steps)
      assert.deepEqual(directJourney(prompt,'auto'),steps,t.name+' invalid walkthrough '+tag)
      const r=await checkRequestedPage(w,steps,tryPage,AbortSignal.timeout(20000))
      const context=t.name+' '+tag+' '+r.detail
      if(expected!==undefined)assert.equal(r.ok,expected,context)
      if(!r.ok)assert.equal(r.fixable,true,context)
      else assert.ok(r.trial.paths.includes(t.brokenPath),context)
      return r
    }
    async function remember(tag,steps,required){
      const r=await run(original,steps,required?true:undefined,'disk '+tag)
      if(!r.ok)return false
      const time=1700000000000+history.threads.length
      history.threads.push({id:t.name+'-thread-'+tag,turns:[{
        time,localCheck:true,mode:'auto',prompt:promptFor(steps),
        tools:[{id:t.name+'-'+tag,name:'Try app',status:'done',trial:r.trial,detail:r.detail}]
      }]})
      return true
    }
    await run(original,t.steps,false,'disk issue')
    await remember('guard',t.guardSteps,true)
    const prior=await remember('extra',extra,false)
    if(alternative)await remember('supplement',alternative,true)
    assert.ok(history.threads.length>=2)
    const states={}
    for(const [kind,edit] of [
      ['good',{path:t.brokenPath,find:t.find,replace:t.replace}],['bad',t.mutants[0]]
    ]){
      const w=new Workspace(project)
      const src=w.read(edit.path)
      assert.equal(src.split(edit.find).length,2)
      w.stage(edit.path,src.replace(edit.find,()=>edit.replace))
      const pending=w.exportPending()
      assert.equal(pending.length,1)
      // Both edits fix the immediate issue. The original held-out check
      // distinguishes them independently, even when it can't enter history.
      await run(w,t.steps,true,kind+' immediate')
      await run(w,extra,kind==='good',kind+' original holdout')
      const selected=relatedChecks(history,w.changes(),w.list())
      assert.deepEqual(selected.map(x=>x.tool).sort(),history.threads.map(x=>x.turns[0].tools[0].id).sort(),t.name)
      const results=await compareRelated(w,selected,tryPage,AbortSignal.timeout(60000),()=>history.revision===1)
      assert.equal(results.length,selected.length)
      const observed={}
      for(const [j,row] of results.entries()){
        assert.equal(row.tool,selected[j].tool)
        assert.equal(row.thread,selected[j].thread)
        const key=row.tool.slice(t.name.length+1)
        const steps=key==='guard'?t.guardSteps:key==='extra'?extra:alternative
        // Cross-check each classification using independent direct walks.
        const current=await run(w,steps,kind==='good'||key==='guard'?true:undefined,kind+' '+key)
        assert.equal(row.state,current.ok?'passed':'regression',t.name+' '+kind+' '+key)
        observed[key]=row.state
      }
      assert.deepEqual(w.exportPending(),pending)
      states[kind]=observed
    }
    for(const [p,src] of Object.entries(t.files))assert.equal(fs.readFileSync(path.join(project,p),'utf8'),src)
    rows.push({name:t.name,mutant:t.mutants[0].kind,originalExtraEligible:prior,history:history.threads.map(t=>t.turns[0].prompt),...states})
  }
  const detected=r=>Object.values(r.bad).includes('regression')
  return {
    scope:'Hand-written edits. Both corrections and mutants pass the immediate request. Supplemental walks are retrospective.',
    projects:rows.length, goodFlagged:rows.filter(r=>Object.values(r.good).includes('regression')).length,
    originalExtrasEligible:rows.filter(r=>r.originalExtraEligible).length,
    detectedWithOriginalHistory:rows.filter(r=>r.bad.extra==='regression'||r.bad.guard==='regression').length,
    detectedWithSupplements:rows.filter(detected).length,
    missedWithSupplements:rows.filter(r=>!detected(r)).map(r=>r.name),rows
  }
}
