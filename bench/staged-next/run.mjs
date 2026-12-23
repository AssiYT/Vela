import {strict as assert} from 'node:assert'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {read,suites,order,pair,compact,print} from './report.mjs'

const lab=dirname(fileURLToPath(import.meta.url))
const [action='--verify',study,rawSeed,first,second]=process.argv.slice(2)
assert(['--verify','--smoke','--live'].includes(action))
if(action==='--verify'){
 for(const [name,sha] of Object.entries({
  'results.json':'2ef8a334c82afb0560ef75c184e682e4c51b86d4dabb9ff837ae4c6c8cbffd30',
  'incomplete.json':'8ddd00044b486ba16c6a80e070262664b79ffa8b83eafb17ae8e99bb5514db4c',
  'sources.json':'4bfb0a7d98f6603aef20d7378c435df9589402e000c20fb1fc3a6886eb3e7560',
  'already-reused.patch':'067f556b79ca45ff5fc50cf2928cab27ebf3d8e28f003d8c282595bad1454084'
 }))assert.equal(createHash('sha256').update(readFileSync(join(lab,name))).digest('hex'),sha,name)
 const records=read(join(lab,'results.json'))
 assert.equal(records.length,3)
 for(const name of Object.keys(suites)){
  const set=records.filter(r=>r.study===name)
  assert.deepEqual(set.map(r=>r.manifest.seed),name==='original'?[733,42]:[733])
  assert(set.every(r=>!r.manifest.rebuilt))
  print(set)
 }
 const failure=read(join(lab,'incomplete.json'))
 assert.equal(failure.status,'unscored')
 console.log('Unscored:',failure.study,failure.seed,failure.order,failure.arm,'turn',failure.turn,failure.error)
}else if(action==='--smoke'){
 const {smoke}=await import('./smoke.mjs')
 for(const name of Object.keys(suites))await smoke(name)
}else{
 const seed=Number(rawSeed)
 assert(Object.hasOwn(suites,study)&&[733,42].includes(seed)&&first&&second,
  'Usage: node run.mjs --live original|varied 733|42 control.exe candidate.exe')
 assert.equal(process.platform,'win32')
 if(study==='varied'&&seed===42)console.warn('An earlier attempt encountered a CUDA failure in the control worker. Any failed arm invalidates the run.')
 assert(process.env.VELA_TUNED_BINARY,'Set VELA_TUNED_BINARY to the desktop llama-server.exe')
 const a=resolve(first),b=resolve(second)
 pair(a,b)
 const {smoke}=await import('./smoke.mjs')
 await smoke(study)
 const dir=mkdtempSync(join(tmpdir(),'vela-staged-results-'))
 console.log('Saving raw reports in',dir)
 const reports=[]
 for(const [i,letter] of [...order(seed)].entries()){
  const mode=letter==='A'?'control':'candidate'
  const tag=i+'-'+letter
  const child=spawnSync(process.execPath,[join(lab,'arm.mjs'),mode,tag,dir,study,String(seed),a,b],{stdio:'inherit',windowsHide:true})
  if(child.error)throw child.error
  assert.equal(child.status,0,'Arm '+tag+' failed')
  reports.push(read(join(dir,tag+'.json')))
  if(reports.length===2)compact(study,reports)
 }
 const result=compact(study,reports)
 print([result])
 writeFileSync(join(dir,'results.json'),JSON.stringify([result])+'\n',{flag:'wx'})
}
