import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {verifyEngine} from '../desktop/diagnostics.mjs'

const binaries=['llama-server.exe','llama-server-impl.dll','llama-common.dll','llama.dll',
  'mtmd.dll','ggml.dll','ggml-base.dll','ggml-cpu-x64.dll','ggml-cuda.dll','libomp.dll',
  'blackwell/llama-server.exe','blackwell/flyx-standalone.exe']
const notices=['blackwell/FLYX-notices/LICENSE','blackwell/FLYX-notices/NOTICE']

// Synthetic headers only. Exercise the different PE offsets used by the shipped builds.
function header(name){
  const b=Buffer.alloc(1024)
  const offset=name.startsWith('blackwell/')?272:name==='ggml-cuda.dll'?280:120
  b.write('MZ')
  b.writeUInt32LE(offset,60)
  b.write('PE',offset)
  b.writeUInt16LE(0x8664,offset+4)
  b.writeUInt16LE(3,offset+6)
  b.writeUInt16LE(240,offset+20)
  b.writeUInt16LE(name.endsWith('.dll')?0x2022:0x22,offset+22)
  b.writeUInt16LE(0x20b,offset+24)
  return b
}

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'vela-engine-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  mkdirSync(join(root,'blackwell','FLYX-notices'),{recursive:true})
  const path=name=>join(root,name)
  const restore=name=>writeFileSync(path(name),notices.includes(name)?'Notice':header(name))
  for(const name of [...binaries,...notices])restore(name)
  const check=()=>verifyEngine(path('llama-server.exe'))
  check()
  return {path,restore,check}
}

test('packaged engines require regular, nonempty stock and Blackwell files and FLYX notices',t=>{
  const {path,restore,check}=fixture(t)
  for(const name of [...binaries,...notices]){
    const reject=()=>assert.throws(check,e=>e.message.includes(name),name)
    rmSync(path(name))
    if(name==='blackwell/llama-server.exe')check()
    else reject()
    mkdirSync(path(name))
    reject()
    rmSync(path(name),{recursive:true})
    writeFileSync(path(name),'')
    reject()
    restore(name)
  }
  check()
})

test('packaged engines reject HTML, malformed headers, wrong architecture and swapped DLLs',t=>{
  const {path,restore,check}=fixture(t)
  for(const name of binaries){
    const wrong=header(name)
    wrong.writeUInt16LE(0x14c,wrong.readUInt32LE(60)+4)
    const missingPE=header(name)
    missingPE.writeUInt32LE(0,missingPE.readUInt32LE(60))
    const swapped=header(name.endsWith('.dll')?'other.exe':'other.dll')
    for(const bad of ['<html>Unavailable</html>'.repeat(40),'MZ placeholder',header(name).subarray(0,320),missingPE,wrong,swapped]){
      writeFileSync(path(name),bad)
      assert.throws(check,e=>e.message.includes(name),name)
    }
    restore(name)
  }
  check()
})
