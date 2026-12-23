// Launch through bench/apps-grade.mjs so all Electron state lives in a
// new temporary profile. App code runs only in an opaque sandboxed frame.
import {app,BrowserWindow,session,protocol} from 'electron'
import {readFileSync,writeFileSync,realpathSync,lstatSync,readdirSync} from 'node:fs'
import {resolve,dirname,join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {apps as original} from './apps.mjs'
import {apps as additional} from './apps-more.mjs'
import {apps as holdout} from './apps-holdout.mjs'
import {appStep} from './app-step.mjs'
import {bundle} from '../server/bundle.mjs'

const apps=process.env.VELA_BENCH_HOLDOUT==='1'?holdout:process.env.VELA_BENCH_MORE==='1'?additional:original
const dir=realpathSync.native(process.env.VELA_BENCH_TEMP)
assert.ok(lstatSync(dir).isDirectory()&&dirname(dir)===realpathSync.native(tmpdir())&&
  /^vela-apps-[\w]{6}$/.test(basename(dir))&&!readdirSync(dir).length)
app.setPath('userData',dir)
app.setPath('sessionData',dir)
app.disableHardwareAcceleration()
app.on('window-all-closed',()=>{})
protocol.registerSchemesAsPrivileged([{scheme:'vela-qa',privileges:{standard:true,secure:true}}])
const page='vela-qa://bench/'
const script=fn=>'('+fn.toString()+')'
function mount(files,compiled,width){
  const readFile=async k=>{if(!Object.hasOwn(files,k))throw Error('Missing local file');return files[k]}
  const compile=async k=>{if(!Object.hasOwn(compiled,k))throw Error('Missing module');return compiled[k]}
  return window.studio.buildPreview('index.html',Object.keys(files),readFile,compile).then(({html})=>{
    const f=document.createElement('iframe')
    f.setAttribute('sandbox','allow-scripts')
    f.setAttribute('referrerpolicy','no-referrer')
    f.style.cssText='display:block;border:0;width:'+width+'px;height:850px'
    const ready=new Promise(resolve=>f.onload=()=>resolve(true))
    f.srcdoc=html
    document.body.append(f)
    return ready
  })
}
async function trial({task,steps},row,width,idx,code){
  let count=0
  if(!Object.hasOwn(row.files,'index.html'))return {task,width,count,reason:'missing index.html'}
  const win=new BrowserWindow({width,height:850,useContentSize:true,show:false,webPreferences:{
    offscreen:true,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,webviewTag:false,
    disableDialogs:true,devTools:false,backgroundThrottling:false,partition:'vela-check-'+idx+'-'+width}})
  const wc=win.webContents
  const ses=wc.session
  ses.setPermissionRequestHandler((wc,p,cb)=>cb(false))
  ses.setPermissionCheckHandler(()=>false)
  ses.on('will-download',e=>e.preventDefault())
  ses.webRequest.onBeforeRequest((d,cb)=>cb({cancel:![page,'about:blank','about:srcdoc'].includes(d.url)&&!d.url.startsWith('data:')&&!d.url.startsWith('blob:')}))
  ses.protocol.handle('vela-qa',req=>req.url===page?new Response('<!doctype html><body style="margin:0">',{headers:{
    'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; frame-src about: 'self'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'"
  }}):new Response('',{status:404}))
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-frame-navigate',(e,d)=>{if(!['about:blank','about:srcdoc'].includes(d.url))e.preventDefault()})
  async function run(){
    await wc.loadURL(page)
    await wc.executeJavaScript(code+';void 0')
    const compiled=Object.create(null)
    for(const file of Object.keys(row.files).filter(p=>/\.(?:m?[jt]s|[jt]sx)$/.test(p)).slice(0,12)){
      try{compiled[file]=await bundle({read:p=>Object.hasOwn(row.files,p)?row.files[p]:undefined},file)}catch{}
    }
    await wc.executeJavaScript(script(mount)+'(JSON.parse('+JSON.stringify(JSON.stringify(row.files))+'),JSON.parse('+JSON.stringify(JSON.stringify(compiled))+'),'+width+')')
    await wait(180)
    const frame=wc.mainFrame.frames.find(f=>f.url==='about:srcdoc')
    if(!frame||win.isVisible()||wc.getURL()!==page||!await wc.executeJavaScript("document.querySelector('iframe').getAttribute('sandbox')==='allow-scripts'"))throw Error('Invalid sandbox')
    if(process.env.VELA_BENCH_CAPTURE==='1'){
      const shot=await wc.capturePage(undefined,{stayHidden:true})
      writeFileSync(join(dir,'app-'+idx+'-'+width+'.png'),shot.toPNG())
    }
    for(const step of steps){
      const assertion=['visible','absent','enabled','disabled'].includes(step.op)
      const expectCheckboxLabel=step.op==='visible' && steps.some(s=>s.op==='check' && s.name===step.text)
      const end=Date.now()+(assertion?850:0)
      let result
      do{
        result=await frame.executeJavaScript(script(appStep)+'('+JSON.stringify(step)+',true,'+expectCheckboxLabel+')')
        if(result?.ok===true)break
        await wait(60)
      }while(assertion&&Date.now()<end)
      if(result?.ok!==true){
        const reason=typeof result?.reason==='string'&&/^[a-z-]{1,50}$/.test(result.reason)?result.reason:'step failed'
        return {task,width,count,reason}
      }
      count++
      if(!assertion)await wait(80)
    }
    return {task,width,count,passed:true}
  }
  let timeout
  try{
    return await Promise.race([run(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Renderer deadline')),17000)})])
  }catch(e){
    console.error('Trial failed',idx,width,String(e.message).slice(0,170))
    return {task,width,count,reason:'preview failed'}
  }finally{clearTimeout(timeout);win.destroy()}
}

async function main(){
  await app.whenReady()
  const src=resolve(import.meta.dirname,'../ui/Studio.jsx')
  const built=await build({entryPoints:[src],bundle:true,jsx:'automatic',write:false,loader:{'.css':'empty'},format:'iife',globalName:'studio',minify:true,target:'es2022'})
  const result=JSON.parse(readFileSync(process.env.VELA_BENCH_INPUT,'utf8'))
  assert.equal(result.rows.length,apps.length)
  const grades=[]
  for(const [idx,entry] of apps.entries()){
    const row=result.rows[idx]
    assert.equal(row.task,entry.task)
    assert.equal(row.promptHash,createHash('sha256').update(entry.prompt).digest('hex'))
    assert.ok(typeof row.files==='object'&&Object.keys(row.files).length<=100&&Buffer.byteLength(JSON.stringify(row.files))<2e6)
    for(const width of [390,1040]){
      const grade=await trial(entry,row,width,idx,built.outputFiles[0].text)
      grades.push({...grade,required:entry.steps.length})
      console.log(idx,width,grade.count,grade.reason??'passed')
    }
  }
  writeFileSync(join(dir,'grades.json'),JSON.stringify(grades,null,2))
}
main().then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
