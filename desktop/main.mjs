import {app,BrowserWindow,dialog,ipcMain,Menu,protocol,session,shell} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import {EventEmitter} from 'node:events'
import {prepareDiagnostics,inspect,inspectPreviewCheck} from './diagnostics.mjs'
import {runRendererChecks} from './renderer-check.mjs'
import {tryPage} from './try-page.mjs'
import {inspectChanges} from './inspect-changes.mjs'
import {appRuntime,makeApp} from './bundle-app.mjs'
import {downloadModel} from './model-download.mjs'

const root=path.resolve(import.meta.dirname,'..')
const page='vela://app/'
const diagnostic=process.argv.includes('--vela-diagnostics')
if(diagnostic){
  try{prepareDiagnostics()}
  catch(error){console.error(error.message);process.exit(1)}
}
app.setName('Vela')
app.setAppUserModelId('studio.vela.local')
if(process.env.VELA_DATA){
  const profile=path.resolve(process.env.VELA_DATA,'desktop')
  fs.mkdirSync(profile,{recursive:true})
  app.setPath('userData',profile)
}
protocol.registerSchemesAsPrivileged([{scheme:'vela',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
let win,action,shutdown,desktopSource,exporting=false,exiting=false
let download,verified
function revokeDownload(){
  verified=undefined
  download?.controller.abort()
}
function finish(code){
  if(exiting)return
  exiting=true
  revokeDownload()
  ipcMain.removeHandler('vela:request')
  const timer=setTimeout(()=>app.exit(1),5000)
  Promise.resolve().then(()=>Promise.all([shutdown?.(),download?.done])).catch(error=>{
    console.error('Vela shutdown failed',error.message)
    code=1
  }).finally(()=>{
    clearTimeout(timer)
    shutdown=undefined
    app.exit(code)
  })
}
const focus=()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus()}}
const types={js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml'}
function serve(request) {
  const url=new URL(request.url)
  const name=url.pathname.slice(1)
  if(request.method!=='GET'||url.host!=='app'||(name&&!/^[\w.-]+\.(js|css|woff2|svg)$/.test(name)))return new Response('',{status:404})
  try {
    const file=path.join(root,name?'public':'ui',name||'index.html')
    const data=fs.readFileSync(file)
    return new Response(data,{headers:{
      'Content-Type':name?types[name.split('.').pop()]:'text/html; charset=utf-8',
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    }})
  }catch{return new Response('',{status:404})}
}
const allowed=new Set('state read select model release new pick modelsFolder open reveal compile stage discard apply undo rename check run stop memory memories link branch take locate impact replyEdit recheck protect compareExamples relatedChecks exploreDraft restoreControl saveApp download cancelDownload setModelFolder'.split(' '))
function trusted(e){
  return !exiting&&win&&!win.isDestroyed()&&e.sender===win.webContents&&!e.sender.isDestroyed()&&
    e.senderFrame===e.sender.mainFrame&&e.senderFrame?.url===page
}
async function installModel(e,id){
  if(diagnostic||download||typeof id!=='string'||!id||id.length>128)
    throw Error('A model download is unavailable right now.')
  const owner=e.senderFrame,parent=app.getPath('home')
  const controller=new AbortController()
  const {signal}=controller
  const {promise,resolve}=Promise.withResolvers()
  verified=undefined
  download={id,owner,controller,done:promise}
  try{
    const answer=await dialog.showMessageBox(win,{type:'question',title:'Download local model',
      message:'Download Unsloth Qwen3.8 27B from Hugging Face? (13.15 GB)',
      detail:'Vela will download the public GGUF model and verify its SHA-256 checksum. No project files are sent.\n\n'+
        'Tested on an RTX 5070 Ti with 16 GB of VRAM.\n\nSave to '+path.join(parent,'Vela Models'),
      buttons:['Cancel','Download model'],defaultId:0,cancelId:0,signal})
    if(answer.response!==1||signal.aborted||!trusted(e))return null
    const folder=await downloadModel({parent,signal,progress:bytes=>{
      if(!trusted(e)||e.senderFrame!==owner)return controller.abort()
      if(!signal.aborted)owner.send('vela:download',id,bytes)
    }})
    if(signal.aborted||!trusted(e)||e.senderFrame!==owner)return null
    verified={owner,folder,stat:fs.lstatSync(folder,{bigint:true})}
    return folder
  }catch(error){
    if(signal.aborted)return null
    throw error
  }finally{
    download=undefined
    resolve()
  }
}
async function request(e,op,b){
  try{
    if(!trusted(e)||!allowed.has(op))throw Error('This action is unavailable.')
    if(!b||typeof b!=='object'||Buffer.byteLength(JSON.stringify(b))>1500000)throw Error('Invalid request size.')
    if(op==='download')return {value:await installModel(e,b.id)}
    if(op==='cancelDownload'){
      if(!download||download.owner!==e.senderFrame||download.id!==b.id)return {value:false}
      download.controller.abort()
      return {value:true}
    }
    if(op==='setModelFolder'){
      // Only a completed installation grants this one use of its exact folder.
      if(!verified||verified.owner!==e.senderFrame||verified.folder!==b.root)
        throw Error('Select the models folder in Settings.')
      const {folder,stat}=verified
      verified=undefined
      const now=fs.lstatSync(folder,{bigint:true})
      if(!now.isDirectory()||now.dev!==stat.dev||now.ino!==stat.ino||now.birthtimeNs!==stat.birthtimeNs)
        throw Error('The downloaded model folder changed.')
      return {value:await action('setModelFolder',{id:b.id,root:folder})}
    }
    if(op==='saveApp'){
      const format=b.format===undefined?'windows':b.format
      if(!['windows','browser'].includes(format)||exporting||format==='windows'&&process.platform!=='win32')
        throw Error('This export is unavailable right now.')
      exporting=true
      const ctl=new AbortController()
      const cancel=()=>ctl.abort()
      e.sender.once('destroyed',cancel)
      e.sender.once('render-process-gone',cancel)
      try{
        const input=await desktopSource(b,ctl.signal)
        const result=await makeApp({input,tryPage,signal:ctl.signal,format,
          runtime:()=>appRuntime(root,app.isPackaged?process.resourcesPath:undefined,format),
          choose:async()=>{
            const r=await dialog.showOpenDialog(win,{title:format==='browser'?'Save index.html in a new folder':'Save App.exe in a new folder',defaultPath:app.getPath('desktop'),
              properties:['openDirectory','createDirectory'],buttonLabel:'Save app here'})
            return r.canceled?'':r.filePaths[0]
          }
        })
        if(result)shell.showItemInFolder(result.document??result.executable)
        return {value:result?.folder??null}
      }finally{
        e.sender.off('destroyed',cancel)
        e.sender.off('render-process-gone',cancel)
        exporting=false
      }
    }
    if(op==='pick'){
      const r=await dialog.showOpenDialog(win,{title:'Open a project you trust',properties:['openDirectory'],buttonLabel:'Open in Vela'})
      return {value:{root:r.filePaths[0]||''}}
    }
    if(op==='modelsFolder'){
      const r=await dialog.showOpenDialog(win,{title:'Choose a folder with GGUF models',properties:['openDirectory'],buttonLabel:'Use this folder'})
      if(r.canceled)return {value:null}
      return {value:await action('setModelFolder',{id:b.id,root:r.filePaths[0]})}
    }
    if(op==='reveal'){
      const {root}=await action('state',{id:b.id})
      if(!fs.statSync(root).isDirectory())throw Error('The project folder is missing.')
      const error=await shell.openPath(root)
      if(error)throw Error(error)
      return {value:true}
    }
    if(op==='link'){
      const u=new URL(b.href)
      if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.href.length>2048)throw Error('Unsupported web link.')
      if((await dialog.showMessageBox(win,{type:'question',title:'Open website',message:'Open '+u.hostname+' in your browser?',detail:u.href,buttons:['Cancel','Open website'],defaultId:0,cancelId:0})).response===1)await shell.openExternal(u.href)
      return {value:true}
    }
    if(op!=='run')return {value:await action(op,b)}
    let start,finish
    const res=Object.assign(new EventEmitter(),{
      writeHead(){},
      write(data){
        start??=data
        if(!e.sender.isDestroyed())e.sender.send('vela:event',data,b.runId)
      },
      finishRun(data){finish=data},
      end(){this.writableEnded=true;this.emit('close')}
    })
    const closed=()=>{res.destroyed=true;res.emit('close')}
    e.sender.once('destroyed',closed)
    e.sender.once('render-process-gone',closed)
    try{await action(op,b,res)}finally{e.sender.off('destroyed',closed);e.sender.off('render-process-gone',closed)}
    return {value:{start,finish}}
  }catch(err){return {error:err.message}}
}

async function start(){
  await app.whenReady()
  const profile=app.getPath('userData')
  if(!process.env.VELA_DATA){
    process.env.VELA_DATA=path.join(profile,'workspace')
    process.env.VELA_PROJECTS??=path.join(app.getPath('documents'),'Vela Projects')
  }
  if(app.isPackaged){
    process.env.ESBUILD_BINARY_PATH=path.join(process.resourcesPath,'app.asar.unpacked','node_modules','@esbuild','win32-x64','esbuild.exe')
    const bin=path.join(process.resourcesPath,'engine','llama-server.exe')
    if(fs.existsSync(bin)&&!process.env.VELA_LLAMA){
      process.env.VELA_LLAMA=bin
      if(!diagnostic){
        process.env.VELA_TUNED_BINARY=path.join(process.resourcesPath,'engine','blackwell','llama-server.exe')
        process.env.VELA_FLYX_BINARY=path.join(process.resourcesPath,'engine','blackwell','flyx-standalone.exe')
      }
    }
  }
  const service=await import('../server/index.mjs')
  service.setPreviewCheck(tryPage,inspectChanges)
  action=service.action
  desktopSource=service.desktopSource
  shutdown=service.shutdown
  const report=diagnostic?await inspect({action,serve,engine:process.env.VELA_LLAMA,packaged:app.isPackaged}):null
  if(diagnostic&&!process.argv.includes('--renderer-check'))return finish(0)
  Menu.setApplicationMenu(null)
  protocol.handle('vela',serve)
  const ses=session.defaultSession
  ses.setPermissionRequestHandler((_wc,_permission,done)=>done(false))
  ses.setPermissionCheckHandler(()=>false)
  ses.on('will-download',e=>e.preventDefault())
  ses.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!['vela:','data:','about:','blob:'].includes(new URL(details.url).protocol)}))
  ipcMain.handle('vela:request',request)
  win=new BrowserWindow({title:'Vela',width:1480,height:940,minWidth:840,minHeight:580,
    icon:path.join(root,'build','icon.png'),show:false,backgroundColor:'#fafafa',autoHideMenuBar:true,
    webPreferences:{preload:path.join(import.meta.dirname,'preload.cjs'),additionalArguments:['--vela-version='+app.getVersion()],offscreen:diagnostic,backgroundThrottling:!diagnostic,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,devTools:!app.isPackaged}})
  const wc=win.webContents
  wc.on('did-navigate',revokeDownload)
  wc.on('render-process-gone',revokeDownload)
  wc.once('destroyed',revokeDownload)
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-frame-navigate',e=>{if(!['about:srcdoc','about:blank'].includes(e.url))e.preventDefault()})
  wc.on('will-prevent-unload',e=>{
    if(dialog.showMessageBoxSync(win,{type:'question',title:'Vela',message:'Close Vela and lose the unstaged editor changes?',buttons:['Keep editing','Close'],cancelId:0,defaultId:0})===1)e.preventDefault()
  })
  if(!diagnostic)win.once('ready-to-show',focus)
  await win.loadURL(page)
  if(diagnostic){
    report.renderer=await runRendererChecks({win})
    report.previewRepair=await inspectPreviewCheck(tryPage)
    fs.writeFileSync(path.join(process.env.VELA_DATA,'diagnostics.json'),JSON.stringify(report))
    finish(0)
  }
}
if(!app.requestSingleInstanceLock())app.quit()
else {
  if(!diagnostic)app.on('second-instance',focus)
  app.on('window-all-closed',()=>app.quit())
  // Wait until windows have closed, so cancelling a dirty-editor prompt keeps
  // the active service available. A repeated quit joins the same cleanup.
  app.on('will-quit',e=>{if(shutdown){e.preventDefault();finish(0)}})
  start().catch(err=>{
    if(diagnostic){
      try{fs.writeFileSync(path.join(process.env.VELA_DATA,'diagnostics.json'),JSON.stringify({ok:false,error:err.stack}))}
      catch{console.error(err.message)}
      finish(1)
      return
    }
    dialog.showErrorBox('Vela could not open',err.message);app.quit()
  })
}

