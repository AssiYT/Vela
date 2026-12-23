// Usage: node scripts/verify-windows.mjs "C:\path\to\Vela.exe"
import {spawn} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {strict as assert} from 'node:assert'
import {verifyEngine} from '../desktop/diagnostics.mjs'
const binary=resolve(process.argv[2]||'dist/win-unpacked/Vela.exe')
assert.ok(existsSync(binary))
if(process.argv.includes('--engines')){
  verifyEngine(join(dirname(binary),'resources','engine','llama-server.exe'))
}
const dir=mkdtempSync(join(tmpdir(),'vela-verify-'))
const env={...process.env,VELA_DATA:dir,VELA_VRAM_RESERVE:'0'}
for(const v of ['VELA_BASE_URL','VELA_MODEL','VELA_MODELS','VELA_API_KEY','VELA_LLAMA','VELA_TUNED_BINARY','VELA_FLYX_BINARY','VELA_PROJECTS','ELECTRON_RUN_AS_NODE'])delete env[v]
try{
  const renderer=process.argv.includes('--renderer')
  const args=['--disable-gpu',...(process.argv.includes('--dev')?[process.cwd()]:[]),'--vela-diagnostics',...(renderer?['--renderer-check']:[]),
    ...(renderer&&process.argv.includes('--rapid-checks')?['--rapid-checks']:[])]
  const child=spawn(binary,args,{windowsHide:true,cwd:dirname(binary),env,stdio:['ignore','pipe','pipe']})
  let errors=''
  child.stdout.on('data',()=>{})
  child.stderr.on('data',s=>{errors=(errors+s).slice(-2000)})
  const timer=setTimeout(()=>child.kill(),85000)
  const [code]=await once(child,'close')
  clearTimeout(timer)
  const file=join(dir,'diagnostics.json')
  if(!existsSync(file))throw Error('Missing desktop report. '+errors)
  const result=JSON.parse(readFileSync(file,'utf8'))
  console.log(result)
  assert.equal(result.ok,true)
  if(renderer)assert.deepEqual(result.renderer?.checks,['reply-edit','edit-limit','protected-function','linked-example','source-examples','test-examples','behavior','react-check','react-source','preview','forms','storage','replay-check','replay','compare','fit','source','dependencies','takes','protected-check','explore-draft','game-draft'])
  if(renderer)assert.equal(result.previewRepair?.sample,true,'The app sample should survive only when the app actually saves.')
  if(renderer)assert.equal(result.previewRepair?.reopened,true,'Reopen tests must distinguish durable and temporary state.')
  if(renderer)assert.deepEqual(result.previewRepair?.exported,['index.html','App.tsx'],'The desktop must prepare both app formats.')
  if(renderer)assert.equal(result.previewRepair?.repaired,true,'A broken button should be caught and repaired.')
  if(renderer)assert.deepEqual(result.previewRepair?.helper,{path:'counts.ts',lines:[2],columns:[8]},'The failed React click should trace to increment() alone.')
  assert.equal(code,0)
}finally{
  if(dirname(dir)===tmpdir()&&dir.startsWith(join(tmpdir(),'vela-verify-')))rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}

