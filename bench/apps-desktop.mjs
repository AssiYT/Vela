// Use the apps-run.mjs arguments. Run the same tasks through the real local
// checker, followed by a separate replay outside the recorded turn time.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,realpathSync,statSync,readdirSync,rmSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {strict as assert} from 'node:assert'
import electron from 'electron'

if(!process.versions.electron){
  const dir=mkdtempSync(join(tmpdir(),'vela-app-trial-'))
  try{
    const env={...process.env,VELA_BENCH_TEMP:dir,VELA_BENCH_ARGS:JSON.stringify(process.argv.slice(2))}
    delete env.ELECTRON_RUN_AS_NODE
    const child=spawn(electron,[import.meta.filename],{env,windowsHide:true,stdio:['ignore','inherit','inherit']})
    const [exit]=await once(child,'close')
    assert.equal(exit,0,'Desktop benchmark failed')
  }finally{rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150})}
}else{
  const {app,protocol}=electron
  async function main(){
    const dir=realpathSync.native(process.env.VELA_BENCH_TEMP)
    assert.ok(dirname(dir)===realpathSync.native(tmpdir())&&/^vela-app-trial-[a-zA-Z0-9]{6}$/.test(basename(dir))&&
      statSync(dir).isDirectory()&&!readdirSync(dir).length)
    app.setPath('userData',dir)
    app.setPath('sessionData',dir)
    app.disableHardwareAcceleration()
    app.on('window-all-closed',()=>{})
    protocol.registerSchemesAsPrivileged([{scheme:'vela',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
    await app.whenReady()
    const args=JSON.parse(process.env.VELA_BENCH_ARGS)
    assert.ok(Array.isArray(args)&&args.every(s=>typeof s==='string'))
    process.argv=[process.execPath,import.meta.filename,...args]
    await import('./apps-run.mjs')
  }
  // Electron becomes ready after its entry module finishes evaluating.
  main().then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
}

