// Offline CPU renderer check. Run with Node, optionally passing an Electron executable.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../..')
const tmp=fs.realpathSync.native(os.tmpdir())
const validate=dir=>{
  assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
  assert.match(path.basename(dir),/^vela-no-code-[a-zA-Z0-9]{6}$/)
  assert.equal(fs.realpathSync.native(dir),dir)
}

if(!process.versions.electron){
  const pkg=path.join(root,'node_modules/electron')
  const electron=process.argv[2]||path.join(pkg,'dist',fs.readFileSync(path.join(pkg,'path.txt'),'utf8').trim())
  assert.ok(fs.existsSync(electron),'Pass a local Electron executable.')
  const dir=fs.mkdtempSync(path.join(tmp,'vela-no-code-'))
  try{
    const env={...process.env,VELA_BENCH_DATA:dir,VELA_VRAM_RESERVE:'0'}
    for(const key of ['ELECTRON_RUN_AS_NODE','VELA_TUNED_BINARY','VELA_FLYX_BINARY','VELA_MODEL','VELA_MODELS','VELA_LLAMA','VELA_BASE_URL','VELA_API_KEY'])delete env[key]
    const child=require('node:child_process').spawnSync(electron,['--disable-gpu','--disable-background-networking',__filename],{
      env,windowsHide:true,timeout:240000,encoding:'utf8'
    })
    if(child.error)throw child.error
    const file=path.join(dir,'report.json')
    assert.ok(fs.existsSync(file),'Missing report. '+child.stderr.slice(-1200))
    const report=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const row of report.results)console.log(JSON.stringify(row))
    if(report.error)throw Error(report.error)
    assert.equal(child.status,0,child.stderr)
    assert.equal(report.results.length,4)
    for(const row of report.results)assert.equal(row.unexpected,0)
    const caught=report.results.reduce((n,r)=>n+r.count,0)
    console.log('Changed game rules detected',caught,'/ 32')
    assert.ok(caught>=30)
  }finally{
    validate(dir)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
  }
}else{
  const {app,protocol}=require('electron')
  const dir=process.env.VELA_BENCH_DATA
  validate(dir)
  app.disableHardwareAcceleration()
  app.setPath('userData',dir)
  app.setPath('sessionData',dir)
  app.on('window-all-closed',()=>{})
  protocol.registerSchemesAsPrivileged([{scheme:'vela',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
  const results=[]
  function finish(error){
    fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify({results,error:error?.stack}),{flag:'wx'})
    app.exit(error?1:0)
  }
  app.whenReady().then(async()=>{
    assert.ok(fs.existsSync(path.join(root,'public/try-page.js')),'Missing offline preview bundle')
    const {tryPage}=await import('../../desktop/try-page.mjs')
    const {appSnapshot}=await import('../../server/app-snapshot.mjs')
    const {Workspace}=await import('../../server/workspace.mjs')
    const {makeWindowsApp,appRuntime}=await import('../../desktop/bundle-app.mjs')
    const {gameFiles}=await import('../../server/games/project.js')
    const {normalize}=await import('../../server/games/spec.js')
    const {playtest}=await import('../../server/games/playtest.js')
    const {auditControls}=await import('../../server/games/audit.js')
    const signal=AbortSignal.timeout(150000)
    const project=path.join(dir,'source')
    fs.mkdirSync(project)
    for(const mode of ['race','quest','arena','platform']){
      const m=await import('../../server/games/runtime/'+mode+'.js')
      const spec=normalize({mode,seed:23233,doubleJump:mode==='platform'})
      const proof=playtest(m,spec)
      assert.ok(proof.ok)
      const normal=gameFiles(spec)
      let count=0,unexpected=0,start=Date.now(),miss=[]
      for(let i=-2;i<8;i++){
        const w=new Workspace(project)
        const files={...normal}
        if(i>=0){
          files['normal.js']=normal[mode+'.js']
          files['issues.js']=fs.readFileSync(path.join(__dirname,'unseen-'+mode+'.mjs'),'utf8')
          files[mode+'.js']="import * as actual from './normal.js'\nimport examples from './issues.js'\nexport * from './normal.js'\nexport const step=examples["+i+"].wrap(actual).step\n"
        }else if(i===-2){
          files[mode+'.js']+='\n// Changed presentation.\n'
          files['game.css']+='\nbutton{border-radius:8px}\n'
        }
        for(const [p,c] of Object.entries(files))w.stage(p,c,true)
        const input=await appSnapshot(w,'index.html',signal)
        const answer=await auditControls(input,spec,m,proof,tryPage,signal)
        if(!answer)throw Error('Missing audit for '+mode+' '+i)
        if(i<0){if(!answer.match)unexpected++}
        else if(!answer.match)count++
        else miss.push(i)
      }
      results.push({mode,count,unexpected,miss,ms:Date.now()-start})
    }
  }).then(()=>finish(),finish)
}

