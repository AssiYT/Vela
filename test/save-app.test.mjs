import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,basename} from 'node:path'
import {saveDesktopApp} from '../desktop/save-app.mjs'

function fixture(t){
  const root=fs.mkdtempSync(join(tmpdir(),'vela-save-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const parent=join(root,'apps'),launcher=join(root,'stub.bin'),notices=join(root,'licenses')
  fs.mkdirSync(parent)
  fs.writeFileSync(launcher,Buffer.alloc(131077,0xda))
  fs.writeFileSync(notices,'Licenses\r\n© Vela')
  const html='<main>🚀 未来</main>'
  const save=overrides=>saveDesktopApp({parent,name:'My App',launcher,notices,html,validate(){},...overrides})
  return {root,parent,launcher,notices,html,save}
}

test('writes exact standalone bytes and creates the next free folder without overwriting',t=>{
  const {parent,launcher,notices,html,save}=fixture(t)
  let checks=0
  const {folder,executable}=save({validate(){checks++}})
  assert.equal(checks,2)
  assert.equal(folder,join(parent,'My App'))
  assert.equal(executable,join(folder,'App.exe'))
  assert.deepEqual(fs.readdirSync(folder).sort(),['App.exe','Notices.txt','app.vela'])
  assert.deepEqual(fs.readFileSync(executable),fs.readFileSync(launcher))
  assert.deepEqual(fs.readFileSync(join(folder,'Notices.txt')),fs.readFileSync(notices))
  assert.deepEqual(fs.readFileSync(join(folder,'app.vela')),Buffer.from(html))
  fs.writeFileSync(executable,'keep me')
  fs.writeFileSync(join(parent,'My App (2)'),'existing file')
  assert.equal(save().folder,join(parent,'My App (3)'))
  assert.equal(fs.readFileSync(executable,'utf8'),'keep me')
})

test('untrusted names stay in one readable Windows-safe path component',t=>{
  const {parent,save}=fixture(t)
  for(const name of ['../..','..\\C:\\exports\\evil:stream','CON.txt','COM¹','aux .exe','...','工具 😀\u202e<>"|?*', 'x'.repeat(500)]){
    const {folder}=save({name}),leaf=basename(folder)
    assert.equal(dirname(folder),parent)
    assert.ok(leaf&&leaf.length<=80)
    assert.doesNotMatch(leaf,/[<>:"/\\|?*\p{C}]|[ .]$|^(?:con|aux|com1) *(?:\.|$)/iu)
    if(name.includes('工具'))assert.ok(leaf.includes('工具'))
  }
})

test('checks bytes before creating files and respects the inclusive 8 MiB boundary',t=>{
  const {parent,save}=fixture(t)
  const limit=8*1024*1024,html='é'.repeat(limit/2)
  assert.throws(()=>save({html:html+'!'}),/8 MiB/)
  assert.throws(()=>save({html:'\ud800'}),/UTF-8/)
  assert.throws(()=>save({parent:'.'}),/absolute/)
  assert.throws(()=>save({parent:join(parent,'absent')}),/existing/)
  assert.deepEqual(fs.readdirSync(parent),[])
  assert.equal(fs.statSync(join(save({html}).folder,'app.vela')).size,limit)
})

test('junctions and symbolic links cannot redirect source or destination',t=>{
  const {root,parent,launcher,save}=fixture(t)
  const other=join(root,'other'),linked=join(root,'link')
  fs.mkdirSync(other)
  fs.symlinkSync(other,linked,'junction')
  assert.throws(()=>save({parent:linked}),/link/)
  assert.throws(()=>save({launcher:linked}),/regular/)
  fs.symlinkSync(other,join(parent,'My App'),'junction')
  assert.throws(()=>save(),/link/)
  assert.deepEqual(fs.readdirSync(other),[])
  const source=join(root,'stub-link')
  try{fs.symlinkSync(launcher,source,'file')}catch(e){
    if(e.code!=='EPERM')throw e
    t.diagnostic('File symlinks unavailable. Directory junction guards verified.')
    return
  }
  assert.throws(()=>save({name:'Other app',launcher:source}),/regular/)
  assert.equal(fs.existsSync(join(parent,'Other app')),false)
})

test('stale validation before or after writing leaves no app behind',t=>{
  const {parent,save}=fixture(t)
  for(const failAt of [1,2]){
    let count=0
    assert.throws(()=>save({validate(){
      if(++count===failAt)throw Error('Stale draft')
    }}),/Stale draft/)
    assert.equal(count,failAt)
    assert.deepEqual(fs.readdirSync(parent),[])
  }
})

test('a partial launcher write rolls back all three owned files',t=>{
  const {parent,save}=fixture(t)
  const write=fs.writeFileSync
  let writes=0
  const fault=t.mock.method(fs,'writeFileSync',(to,...args)=>{
    if(typeof to==='number'&&++writes===3){
      fs.writeSync(to,Buffer.from('partial'))
      throw Error('Disk full')
    }
    return write(to,...args)
  })
  assert.throws(()=>save(),/Disk full/)
  fault.mock.restore()
  assert.deepEqual(fs.readdirSync(parent),[])
})

test('a competing file in the new directory is never overwritten or recursively deleted',t=>{
  const {parent,save}=fixture(t)
  const mkdir=fs.mkdirSync,folder=join(parent,'My App')
  const hook=t.mock.method(fs,'mkdirSync',(path,...args)=>{
    mkdir(path,...args)
    if(path===folder)fs.writeFileSync(join(path,'App.exe'),'external')
  })
  assert.throws(()=>save(),{code:'EEXIST'})
  hook.mock.restore()
  assert.deepEqual(fs.readdirSync(folder),['App.exe'])
  assert.equal(fs.readFileSync(join(folder,'App.exe'),'utf8'),'external')
})

test('late validation cleanup retains a changed file and leaves unrelated files intact',t=>{
  const {parent,save}=fixture(t)
  const folder=join(parent,'My App')
  let count=0
  assert.throws(()=>save({validate(){
    if(++count!==2)return
    fs.writeFileSync(join(folder,'app.vela'),'external revision')
    fs.writeFileSync(join(folder,'other.txt'),'notes')
    throw Error('Draft changed')
  }}),/Draft changed/)
  assert.deepEqual(fs.readdirSync(folder).sort(),['app.vela','other.txt'])
  assert.equal(fs.readFileSync(join(folder,'app.vela'),'utf8'),'external revision')
})
