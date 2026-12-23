// node bench/apps-grade.mjs input.json result.json [screenshots-directory] [--more | --holdout]
import {spawn} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {once} from 'node:events'
import {strict as assert} from 'node:assert'
import {parseArgs} from 'node:util'
import electron from 'electron'
const {positionals,values}=parseArgs({allowPositionals:true,options:{more:{type:'boolean'},holdout:{type:'boolean'}}})
assert.ok(!(values.more&&values.holdout),'Choose one app set.')
assert.ok(positionals.length<=3,'Expected input, output and optional screenshots directory')
const [input,out,captures]=positionals
assert.ok(input&&existsSync(input)&&out&&!existsSync(out)&&(!captures||!existsSync(captures)),'Give an input file, fresh result file, and optional fresh screenshots directory.')
const dir=mkdtempSync(join(tmpdir(),'vela-apps-'))
try{
  const env={...process.env,VELA_BENCH_TEMP:dir,VELA_BENCH_INPUT:resolve(input),VELA_BENCH_CAPTURE:captures?'1':'0',
    VELA_BENCH_MORE:values.more?'1':'0',VELA_BENCH_HOLDOUT:values.holdout?'1':'0'}
  delete env.ELECTRON_RUN_AS_NODE
  const child=spawn(electron,[join(import.meta.dirname,'apps-check.mjs')],{windowsHide:true,env,stdio:['ignore','inherit','inherit']})
  const timer=setTimeout(()=>child.kill(),215000)
  let code
  try{[code]=await once(child,'close')}finally{clearTimeout(timer)}
  assert.equal(code,0,'Electron check failed')
  const result=readFileSync(join(dir,'grades.json'))
  JSON.parse(result)
  writeFileSync(out,result,{flag:'wx'})
  if(captures){
    mkdirSync(captures)
    for(const name of readdirSync(dir).filter(n=>/^app-\d+-\d+\.png$/.test(n)))
      writeFileSync(join(captures,name),readFileSync(join(dir,name)),{flag:'wx'})
  }
}finally{rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150})}
