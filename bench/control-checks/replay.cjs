// Offline CPU renderer check. Run with Node, optionally passing an Electron executable.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'../..')
const tmp=fs.realpathSync.native(os.tmpdir())
const validate=dir=>{
  assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
  assert.match(path.basename(dir),/^vela-explore-[a-zA-Z0-9]{6}$/)
  assert.equal(fs.realpathSync.native(dir),dir)
}

if(!process.versions.electron){
  const args=process.argv.slice(2)
  const id=args.find(a=>a.startsWith('--'))??'--all'
  assert.ok(['--smoke','--all','--mixed','--standard','--extra'].includes(id))
  const paths=args.filter(a=>a!==id)
  assert.ok(paths.length<=1)
  const exe=paths[0]
  const pkg=path.join(root,'node_modules/electron')
  const electron=exe?path.resolve(exe):path.join(pkg,'dist',fs.readFileSync(path.join(pkg,'path.txt'),'utf8').trim())
  assert.ok(fs.existsSync(electron))
  const dir=fs.mkdtempSync(path.join(tmp,'vela-explore-'))
  try{
    const env={...process.env}
    for(const key of Object.keys(env))if(key==='ELECTRON_RUN_AS_NODE'||key.startsWith('VELA_'))delete env[key]
    env.VELA_BENCH_SET=id
    env.VELA_BENCH_DATA=dir
    const child=require('node:child_process').spawnSync(electron,['--disable-gpu','--disable-background-networking',__filename],{
      env,windowsHide:true,timeout:1200000,encoding:'utf8'
    })
    if(child.error)throw child.error
    const file=path.join(dir,'report.json')
    assert.ok(fs.existsSync(file),'Missing report. '+child.stderr.slice(-1200))
    const report=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const result of report.results)console.log(JSON.stringify(result))
    console.log(JSON.stringify({id,summary:report.summary}))
    if(report.error)throw Error(report.error)
    assert.equal(child.status,0,child.stderr)
    if(id==='--smoke'){
      assert.equal(report.summary.correct,3)
      assert.equal(report.summary.falseAlerts,0)
      assert.equal(report.summary.offers,3)
    }
    console.log(report.results.length+' trials complete.')
  }finally{
    validate(dir)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
  }
}else{
  const {app,protocol}=require('electron')
  const dir=process.env.VELA_BENCH_DATA
  validate(dir)
  assert.equal(fs.readdirSync(dir).length,0)
  app.disableHardwareAcceleration()
  app.setPath('userData',dir)
  app.setPath('sessionData',dir)
  app.on('window-all-closed',()=>{})
  protocol.registerSchemesAsPrivileged([{scheme:'vela',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
  const results=[]
  function finish(error){
    const summary={guards:results.filter(x=>x.variant==='guard').length}
    for(const variant of ['good','bad']){
      const rows=results.filter(r=>r.variant===variant)
      const ms=rows.map(r=>r.ms).sort((a,b)=>a-b)
      const count=s=>rows.filter(r=>r.state===s).length
      summary[variant]={total:rows.length,same:count('same'),changed:count('changed'),
        failed:count('failed'),uncertain:count('uncertain'),errors:count('error'),
        totalMs:ms.reduce((a,b)=>a+b,0),p95Ms:ms[Math.ceil(ms.length*.95)-1]}
    }
    summary.offers=results.filter(x=>x.fix).length
    summary.correct=results.filter(x=>x.variant==='bad'&&x.fix?.syntax).length
    summary.falseAlerts=summary.good.changed
    summary.detected=summary.bad.changed
    const problem=error?.stack||(results.some(r=>r.state==='error')?'Incomplete comparisons':undefined)
    fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify({results,summary,error:problem}),{flag:'wx'})
    app.exit(problem?1:0)
  }
  app.whenReady().then(async()=>{
    require('electron').session.defaultSession.webRequest.onBeforeRequest((_,cb)=>cb({cancel:true}))
    const {inspectChanges}=await import('../../desktop/inspect-changes.mjs')
    const acorn=require('acorn')
    const syntax=html=>html.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,(_,open,body,close)=>{
      try{return open+JSON.stringify(acorn.parse(body,{ecmaVersion:'latest',sourceType:'module'}),(k,v)=>['start','end'].includes(k)?undefined:v)+close}
      catch{return open+body+close}
    })
    const {exploreDraft}=await import('../../server/explore-draft.mjs')
    const {Workspace}=await import('../../server/workspace.mjs')
    const set=process.env.VELA_BENCH_SET
    const ordinary=['forms','numbers','navigation','interactive','desk','deskmedia','desknum','desknav','nobug']
    const feature=['book','offices','draw','bookings','chores','learning']
    function syntaxOf(f,source){
      if(f==='index.html')return syntax(source)
      return require('esbuild').transformSync(source,{loader:path.extname(f).slice(1),treeShaking:false,minify:false}).code
    }
    const files=x=>typeof x==='string'?{'index.html':x}:x
    const supplemental=['reacttest','reactstate','guard']
    const suites=set==='--smoke'?['forms','numbers','navigation']:set==='--mixed'?feature:set==='--standard'?ordinary:
      set==='--extra'?supplemental:[...ordinary,...feature,...supplemental]
    for(const suite of suites){
      const {default:cases}=await import('./'+suite+'.mjs')
      assert.ok(Array.isArray(cases)&&cases.length)
      for(const row of (set==='--smoke'?cases.slice(0,1):cases)){
        const {name,bug}=row
        if(suite==='guard'){
          const {before,after,expected}=row
          const start=performance.now()
          const {state,detail,checks}=await inspectChanges({before,after,signal:AbortSignal.timeout(30000)})
          assert.equal(state,expected,name)
          results.push({suite,name,variant:'guard',state,detail,checks,ms:Math.round(performance.now()-start)})
          continue
        }
        const before=files(row.before),expected=Object.entries(files(row.good))
        for(const variant of suite==='nobug'?['good']:['good','bad']){
          const after=files(row[variant])
          assert.deepEqual(Object.keys(after),Object.keys(before))
          assert.deepEqual(Object.keys(files(row.good)),Object.keys(before))
          const start=performance.now()
          let result
          try{
            const folder=fs.mkdtempSync(path.join(dir,'sample-'))
            for(const [name,text] of Object.entries(before)){
              assert.ok(/^[A-Za-z0-9_][A-Za-z0-9._-]+$/.test(name))
              fs.writeFileSync(path.join(folder,name),text,{flag:'wx'})
            }
            const w=new Workspace(folder)
            for(const [name,text] of Object.entries(after))if(text!==before[name]){
              w.read(name)
              w.stage(name,text)
            }
            let proposal
            const {state,detail,checks}=await exploreDraft(w,inspectChanges,AbortSignal.timeout(35000),()=>true,o=>{proposal=o})
            assert.ok(['same','changed','uncertain','failed'].includes(state))
            for(const [name,text] of Object.entries(after))assert.equal(w.inspect(name),text)
            result={state,detail,checks}
            if(proposal){
              proposal.confirm()
              const {path:file,content,version}=proposal
              assert.ok(Object.hasOwn(after,file))
              w.stage(file,content,false,version)
              assert.equal(w.inspect(file),content)
              result.fix={exact:expected.every(([f,v])=>w.inspect(f)===v),
                syntax:expected.every(([f,v])=>w.inspect(f)===v||syntaxOf(f,w.inspect(f))===syntaxOf(f,v))}
            }
            for(const [name,text] of Object.entries(before))assert.equal(fs.readFileSync(path.join(folder,name),'utf8'),text)
          }catch(e){result={state:'error',detail:String(e.message).slice(0,250)}}
          results.push({suite,name,bug,variant,...result,ms:Math.round(performance.now()-start)})
          if(result.state==='error'&&results.filter(x=>x.state==='error').length>1)throw Error(result.detail)
        }
      }
    }
  }).then(()=>finish(),finish)
}

