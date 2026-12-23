// Offline CPU renderer check. Run with Node, optionally passing an Electron executable.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../..')
const modes=['race','quest','platform','arena']
const tmp=fs.realpathSync.native(os.tmpdir())
const validate=dir=>{
  assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
  assert.match(path.basename(dir),/^vela-no-code-[a-zA-Z0-9]{6}$/)
  assert.equal(fs.realpathSync.native(dir),dir)
}

if(!process.versions.electron){
  assert.equal(process.platform,'win32','This runner needs Windows and WebView2.')
  const pkg=path.join(root,'node_modules/electron')
  const electron=process.argv[2]?path.resolve(process.argv[2]):path.join(pkg,'dist',fs.readFileSync(path.join(pkg,'path.txt'),'utf8').trim())
  assert.ok(fs.existsSync(electron),'Pass a path to an installed Electron executable.')
  const dir=fs.mkdtempSync(path.join(tmp,'vela-no-code-'))
  try{
    const env={...process.env}
    for(const key of Object.keys(env))if(key==='ELECTRON_RUN_AS_NODE'||key.startsWith('VELA_'))delete env[key]
    env.VELA_BENCH_DATA=dir
    const child=require('node:child_process').spawnSync(electron,['--disable-gpu','--disable-background-networking',__filename],{
      env,windowsHide:true,timeout:600000,encoding:'utf8'
    })
    if(child.error)throw child.error
    const file=path.join(dir,'report.json')
    assert.ok(fs.existsSync(file),'Missing report. '+child.stderr.slice(-1200))
    const report=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const row of report.results)console.log(JSON.stringify(row))
    if(report.error)throw Error(report.error)
    assert.equal(child.status,0,child.stderr)
    assert.deepEqual(report.results.map(r=>r.mode),modes)
    for(const row of report.results)assert.equal(row.pass,true,row.mode+' failed: '+row.error)
    console.log('All four Windows game copies passed.')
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
    const {execFile}=require('node:child_process')
    const call=require('node:util').promisify(execFile)
    const {gameBuild,makeGame}=await import('../../server/games/project.js')
    const {playtest}=await import('../../server/games/playtest.js')
    const jobs=[
      'Make a 3D neon racing game with 4 bots, 6 checkpoints and a cyan car called "Pulse Circuit".',
      'Make a 3D treasure hunt game called "Acorn Run" where an orange fox collects 8 acorns in a forest.',
      'Create a 3D platformer game with floating islands, double jump, a fox and 7 stars called "Tidebound".',
      'Build a 3D lunar arena shooter game called "Orbit Patrol" with 4 enemy drones, a cyan robot and target 10.'
    ]
    const prefix=`<script>window.framesToTest=[]; window.requestAnimationFrame=fn=>framesToTest.push(fn);addEventListener('error',()=>{document.title='VELA_TEST_FAIL'});</script>`
    function playCopy(tapes){
      function need(ok){if(!ok)throw Error('check')}
      try{
        const panel=document.querySelector('#panel'),state=panel.dataset
        const send=(code,v)=>window.dispatchEvent(new KeyboardEvent(v?'keydown':'keyup',{code,bubbles:true,cancelable:true}))
        const tap=code=>{send(code,true);send(code,false)}
        let now=1000
        function advance(ticks){
          now+=1000*ticks/60+.0001
          const queue=window.framesToTest.splice(0);need(queue.length===1)
          queue[0](now)
          need(+state.triangles>10)
        }
        advance(0);need(state.screen==='intro')
        panel.querySelector('button.play').click()
        need(state.screen==='playing')
        tap('KeyP');advance(5);need(state.screen==='paused'&&+state.tick===0)
        tap('KeyP');advance(2);need(state.screen==='playing'&&+state.tick===2)
        tap('KeyR')
        for(const [index,tape] of tapes.entries()){
          need(Number(state.stage)===index+1)
          let previous=0
          const hold=mask=>{
            for(const [i,code] of ['KeyA','KeyD','KeyW','KeyS','Space','KeyE'].entries()){
              const bit=1<<i
              if((previous^mask)&bit)send(code,mask&bit)
            }
            previous=mask
          }
          for(let [mask,n] of tape){
            hold(mask)
            while(n>0){const count=Math.min(7,n);advance(count);n-=count}
          }
          hold(0)
          if(index<tapes.length-1){
            need(state.screen==='won')
            tap('Enter')
          }else need(state.screen==='complete')
        }
        tap('Enter');advance(2)
        need(+state.stage===1&&state.screen==='playing'&&+state.tick===2)
        document.title='VELA_TEST_PASS'
      }catch{document.title='VELA_TEST_FAIL'}
    }
    for(const [index,prompt] of jobs.entries()){
      const expected=modes[index]
      try{
        const signal=AbortSignal.timeout(120000)
        const project=path.join(dir,'source-'+expected)
        fs.mkdirSync(project)
        const workspace=new Workspace(project)
        const plan=gameBuild(workspace,prompt,'new')
        assert.equal(plan?.spec.mode,expected)
        const trace=[]
        const message=await makeGame({workspace,plan,signal,tryPage,tool:async(name,detail,run)=>{const a=await run(); trace.push([name,a.ok]);return a}})
        assert.ok(trace.length===3&&trace.every(([,ok])=>ok===true),message)
        // The layout seed can change when generation retries a new design.
        const spec=JSON.parse(workspace.inspect('game-design.json'))
        assert.equal(spec.mode,expected)
        const mode=await import('../../server/games/runtime/'+spec.mode+'.js')
        const report=playtest(mode,spec)
        assert.ok(report.ok,report.detail)
        assert.ok(spec.levels>0&&report.levels.length===spec.levels)
        const tapes=report.levels.map((l,i)=>{
          assert.ok(l.level===i+1&&l.ok&&l.ticks>0&&l.tape.length)
          return l.tape
        })
        const input=await appSnapshot(workspace,'index.html',signal)
        const out=await makeWindowsApp({input:{...input,root:project,name:spec.title},tryPage,signal,runtime:()=>appRuntime(root),choose:async()=>dir})
        const file=path.join(out.folder,'app.vela')
        const html=fs.readFileSync(file,'utf8')
        const script='<script>addEventListener("load",()=>('+playCopy.toString()+')('+JSON.stringify(tapes)+'))</script>'
        const end=html.lastIndexOf('</body>')
        assert.ok(end>=0)
        assert.ok(html.includes('<head>'))
        const now=Date.now()
        try{
          fs.writeFileSync(file,html.slice(0,end).replace('<head>','<head>'+prefix)+script+html.slice(end))
          await call(out.executable,['--vela-self-check'],{cwd:out.folder,windowsHide:true,timeout:30000,signal})
        }finally{
          fs.writeFileSync(file,html)
        }
        results.push({title:spec.title,mode:spec.mode,pass:true,trace,stages:spec.levels,
          ticks:report.levels.reduce((n,r)=>n+r.ticks,0),selfCheckMs:Date.now()-now})
      }catch(error){
        results.push({mode:expected,pass:false,code:error.code,error:String(error.message).slice(0,200)})
      }
    }
    await new Promise(resolve=>setTimeout(resolve,1300))
  }).then(()=>finish(),finish)
}
