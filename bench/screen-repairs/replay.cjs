// Run from a source checkout with node bench/screen-repairs/replay.cjs.
// Only the fixed, hashed local fixtures are executed.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict')
const hash=value=>require('node:crypto').createHash('sha256').update(value).digest('hex')
const digest='e4305d20fd52166cd595f3c0597ebb1c49934b32e134eef401efb57af6cfd879'
const raw=fs.readFileSync(path.join(__dirname,'cases.json'))
assert.equal(hash(raw),digest,'The local case file changed.')
const {suites}=JSON.parse(raw)
if(!process.versions.electron){
  const electron=process.argv[2]||require('electron')
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-screen-check-'))
  try{
    const env={...process.env,VELA_BENCH_DATA:dir}
    delete env.ELECTRON_RUN_AS_NODE
    const child=require('node:child_process').spawnSync(electron,['--disable-gpu',__filename],{
      env,windowsHide:true,timeout:180000,encoding:'utf8'
    })
    if(child.error)throw child.error
    const report=JSON.parse(fs.readFileSync(path.join(dir,'report.json'),'utf8'))
    if(report.error)throw Error(report.error)
    assert.equal(child.status,0,child.stderr)
    for(const result of report.results)console.log(JSON.stringify(result))
    console.log('All reference, negative and recorded grades matched.')
  }finally{
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-screen-check-[a-zA-Z0-9]+$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
  }
}else{
  const {app,BrowserWindow,session}=require('electron')
  const dir=process.env.VELA_BENCH_DATA
  if(!dir||path.dirname(fs.realpathSync.native(dir))!==fs.realpathSync.native(os.tmpdir())||
    !/^vela-screen-check-[a-zA-Z0-9]+$/.test(path.basename(dir)))throw Error('Use the Node launcher.')
  app.setPath('userData',dir)
  app.disableHardwareAcceleration()
  function finish(data,status){
    fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(data),{flag:'wx'})
    app.exit(status)
  }
  app.whenReady().then(async()=>{
    const partition='vela-screen-check'
    const ses=session.fromPartition(partition,{cache:false})
    ses.setPermissionCheckHandler(()=>false)
    ses.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
    ses.webRequest.onBeforeRequest((request,done)=>done({cancel:!request.url.startsWith('data:text/html')}))
    const win=new BrowserWindow({width:1150,height:600,show:false,webPreferences:{
      partition,contextIsolation:true,sandbox:true,nodeIntegration:false,webgl:false,disableDialogs:true
    }})
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-navigate',e=>e.preventDefault())
    const html='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><body></body>'
    await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
    const results=[]
    for(const suite of suites)results.push(...await grade(win.webContents,suite))
    finish({results},0)
  }).catch(e=>finish({error:e.stack},1))
}

async function compile(view,source){
  const build=await require('esbuild').build({
    entryPoints:[view],bundle:true,format:'iife',globalName:'component',write:false,logLevel:'silent',
    target:'esnext',jsxFactory:'renderNode',tsconfigRaw:{},plugins:[{name:'fixture',setup(ctx){
      ctx.onResolve({filter:/.*/},args=>{
        const file=args.kind==='entry-point'?args.path:path.posix.join(path.posix.dirname(args.importer),args.path)
        if(!Object.hasOwn(source,file))throw Error('Outside the fixture')
        return {path:file,namespace:'project'}
      })
      ctx.onLoad({filter:/.*/,namespace:'project'},args=>({contents:source[args.path],loader:args.path.endsWith('.tsx')?'tsx':'js'}))
    }}]
  })
  return build.outputFiles[0].text
}

// A small JSX factory maps these fixtures to actual HTML elements. No
// framework, browser navigation, external styles or request is needed.
function renderNode(tag,props,...children){
  if(typeof tag==='function')return tag({...props,children:children.length===1?children[0]:children})
  const el=document.createElement(tag)
  for(const [key,value] of Object.entries(props||{})){
    if(key==='onClick')el.addEventListener('click',value)
    else if(key==='style')Object.assign(el.style,value)
    else if(value!==false&&value!=null)el.setAttribute(key==='className'?'class':key,value)
  }
  el.append(...children.flat(Infinity))
  return el
}

function exercise(Panel,controls){
  const names=controls.map(c=>c.label)
  return controls.map(({label,inputs},idx)=>inputs.map(input=>{
    const original=JSON.stringify(input),value=JSON.parse(original),updates=[]
    const store={get:()=>value,set:item=>updates.push(item)}
    document.body.replaceChildren(Panel({store}))
    const buttons=Array.from(document.querySelectorAll('button'))
    const labels=buttons.map(b=>b.getAttribute('aria-label')||b.textContent)
    if(updates.length||JSON.stringify(labels)!==JSON.stringify(names))throw Error('Control layout changed')
    const button=buttons[idx],r=button.getBoundingClientRect()
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
    if(!hit||!button.contains(hit)||button.matches(':disabled')||button.closest('[inert],[hidden]'))throw Error('Cannot click '+label)
    button.click()
    return {snapshot:JSON.stringify([value,updates]),count:updates.length,unchanged:JSON.stringify(value)===original}
  }))
}

async function grade(web,suite){
  const totals=new Map()
  for(const t of suite.records){
    const target=t.controls.findIndex(c=>c.label===t.label)
    const cache=new Map()
    async function run(stage){
      const key=hash(JSON.stringify(stage))
      if(cache.has(key))return cache.get(key)
      const source={...t.source,...Object.fromEntries(stage)}
      const js=await compile(t.view,source)
      const result=await web.executeJavaScript('(()=>{try{'+renderNode.toString()+'\n'+js+'\nreturn ('+
        exercise.toString()+')(component.Panel,'+JSON.stringify(t.controls)+')}catch(e){return {error:String(e)}}})()')
      if(result.error)throw Error(result.error)
      cache.set(key,result)
      return result
    }
    const before=await run([]),reference=await run([t.ref])
    const expected=reference[target]
    assert(expected.every(x=>x.unchanged&&x.count===1))
    assert(expected.some((x,i)=>x.snapshot!==before[target][i].snapshot))
    const untouched=r=>r.every((replies,i)=>i===target||JSON.stringify(replies)===JSON.stringify(before[i]))
    assert(untouched(reference))
    if(t===suite.records[0]){
      const original=t.source[t.view]
      for(const attr of ['hidden','disabled']){
        const blocked=original.replace('<button ','<button '+attr+' ')
        assert.notEqual(blocked,original)
        await assert.rejects(run([[t.view,blocked]]),/Cannot click/)
      }
    }
    for(const trial of t.runs){
      assert.equal(hash(JSON.stringify(trial.stage)),trial.draft)
      const value=totals.get(trial.build)||{suite:suite.name,build:trial.build,attempts:0,passes:0,checks:0,matching:0,ms:0,calls:0}
      value.attempts++
      value.ms+=trial.ms
      value.calls+=trial.calls
      value.checks+=expected.length
      let matching=0
      if(trial.stage.length){
        // Exercise even misdirected edits when they are part of the selected screen.
        if(trial.stage.every(([p])=>Object.hasOwn(t.source,p))){
          const actual=await run(trial.stage)
          if(untouched(actual)&&trial.stage.every(([p])=>t.allow.includes(p))){
            matching=expected.filter((x,i)=>x.snapshot===actual[target][i].snapshot&&actual[target][i].unchanged).length
          }
        }
      }
      const passed=matching===expected.length
      const why=[suite.name,t.name,trial.seed,trial.build].join(' ')
      assert.equal(matching,trial.passingClicks,why)
      assert.equal(passed,trial.correct,why)
      value.matching+=matching
      value.passes+=Number(passed)
      totals.set(trial.build,value)
    }
  }
  return [...totals.values()]
}
