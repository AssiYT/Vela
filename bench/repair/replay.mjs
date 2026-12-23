// node bench/repair/replay.mjs [--agent] [--compare PATH] [--out PATH]
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {strict as assert} from 'node:assert'
import {parseArgs} from 'node:util'

const file={type:'string'}
const {values}=parseArgs({options:{root:file,compare:file,out:file,agent:{type:'boolean'}}})
const root=resolve(values.root??join(import.meta.dirname,'../..'))
// Requiring Electron may run its installer. Resolve the installed binary only.
const pkg=createRequire(join(root,'package.json')).resolve('electron/package.json')
const folder=resolve(pkg,'..')
const electron=join(folder,'dist',readFileSync(join(folder,'path.txt'),'utf8').trim())
assert.ok(existsSync(electron),'Install Vela dependencies before offline replay')
const dir=mkdtempSync(join(tmpdir(),'vela-repair-'))
try{
  const env={...process.env,VELA_REPLAY:JSON.stringify({root,dir,agent:!!values.agent})}
  delete env.ELECTRON_RUN_AS_NODE
  const p=spawn(electron,[join(import.meta.dirname,'verify.mjs')],{env,stdio:'inherit',windowsHide:true})
  const timer=setTimeout(()=>p.kill(),190000)
  try{const [code]=await once(p,'close');assert.equal(code,0,'Replay failed')}finally{clearTimeout(timer)}
  const data=readFileSync(join(dir,'result.json'))
  if(values.compare){
    const select=({rows})=>rows.map(({task,promptHash,files})=>({task,promptHash,files}))
    assert.deepEqual(select(JSON.parse(data)),select(JSON.parse(readFileSync(values.compare))))
    console.log('Exact match for all eight task IDs, prompt hashes and staged projects.')
  }
  if(values.out)writeFileSync(values.out,data,{flag:'wx'})
}finally{
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150})
}
