import {strict as assert} from 'node:assert'
import {spawnSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compare,pack,print} from './report.mjs'

const lab=dirname(fileURLToPath(import.meta.url))
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const action=process.argv[2]??'--verify'
assert.equal(process.argv.length>3,false,'Choose one action')
assert(['--verify','--smoke','--live'].includes(action),'Choose --verify, --smoke or --live')
if(action==='--verify'){
 print(read(join(lab,'results.json')))
}else{
 await import('./smoke.mjs')
 if(action==='--live'){
  assert.equal(process.platform,'win32')
  assert(process.env.VELA_FLYX_BINARY&&process.env.VELA_TUNED_BINARY,'Set both executable paths as described in README.md')
  const output=mkdtempSync(join(tmpdir(),'vela-staged-results-'))
  console.log('Saving raw reports in',output)
  const reports=[]
  for(const [index,letter] of [...'ABBA'].entries()){
   const mode=letter==='A'?'98304+eos':'98304+spare'
   const tag=index+'-'+letter
   const child=spawnSync(process.execPath,[join(lab,'arm.mjs'),mode,tag,output],{stdio:'inherit',windowsHide:true})
   if(child.error)throw child.error
   assert.equal(child.status,0,'Arm '+tag+' failed')
   const report=read(join(output,tag+'.json'))
   assert.equal(report.mode,mode)
   reports.push(report)
   if(reports.length===2){
    const first=compare(reports)
    assert(first.eligible,'First pair failed: '+first.issues.join(', '))
   }
  }
  const compact=pack(reports)
  writeFileSync(join(output,'results.json'),JSON.stringify(compact)+'\n',{flag:'wx'})
  print(compact)
 }
}
