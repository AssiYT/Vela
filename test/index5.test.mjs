import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {SourceIndex} from '../server/source-index.mjs'
import {Workspace} from '../server/workspace.mjs'

function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(tmp,'vela-use-site-'))
  const root = path.join(dir,'project')
  const index = new SourceIndex(path.join(dir,'data'))
  t.after(async()=>{
    await index.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-use-site-[\w-]+$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  fs.mkdirSync(root)
  function write(file,text) {
    const target = path.join(root,file)
    fs.mkdirSync(path.dirname(target),{recursive:true})
    fs.writeFileSync(target,text)
    return target
  }
  return {root,index,write}
}

const symbol='formatArrivalWindow'
const definition='logistics/windows.ts', client='checkout/view.tsx'
const body='export function formatArrivalWindow(hours) { return hours + "h" }'
const call='import { formatArrivalWindow as format } from "../logistics/windows.js"\nexport const message = format(8)'
function seed(write,count=75) {
  write(definition,body)
  for(let n=0;n<count;n++)write('logs/a'+n+'.txt','call formatArrivalWindow failed')
}

test('one direct importer can displace an incidental mention beyond the posting cap', async t=>{
  const {root,index,write}=fixture(t)
  seed(write)
  write('demo/wrong.ts',call.replace('../logistics/windows','../other/windows'))
  write('demo/unused.ts',call.split('\n')[0]+'\n// format(x)\nconst note = "check format"')
  write('demo/reexport.ts','export { formatArrivalWindow } from "../logistics/windows"')
  await index.refresh('p',root)
  write(client,call)
  const result=await index.refresh('p',root)
  assert.equal(result.changed,1)
  const request='Fix formatArrivalWindow'
  const base=index.find('p',request,6,{useSites:false})
  const hits=index.find('p',request)
  assert.equal(base.includes(client),false)
  assert.deepEqual(hits,[definition,client,...base.slice(1,-1)])
  assert.deepEqual(index.find('p',symbol,2),[definition,client])
  assert.deepEqual(index.find('p',symbol,1),[definition])
  assert.equal(index.find('p','logs/a2.txt and '+symbol,2).includes('logs/a2.txt'),true)
  write(client,'nothing left')
  assert.deepEqual(index.find('p',request),base)
  write(client,call)
  await index.refresh('p',root)
  write(definition,'export const gone = true')
  assert.equal(index.find('p',request).includes(client),false)
})

test('a directory import through index.ts can reach a late caller without indexing private paths',async t=>{
  const {root,index,write}=fixture(t)
  const anchor='shipping/index.ts'
  write(anchor,body)
  for(let n=0;n<70;n++)write('snapshot'+n+'.txt',symbol)
  await index.refresh('p',root)
  const direct='import {\n formatArrivalWindow\n} from "../shipping"\nconst shown = formatArrivalWindow(8)'
  write('private/caller.ts',direct)
  write('app/secret-data.ts',direct)
  write('app/sensitive.ts',direct+'\nconst password = "hidden-1234567"')
  write(client,direct)
  await index.refresh('p',root)
  const inspect=t.mock.method(Workspace.prototype,'inspect')
  const stamp=t.mock.method(Workspace.prototype,'indexStamp')
  assert.deepEqual(index.find('p',symbol,2),[anchor,client])
  assert.ok(stamp.mock.callCount()<=40)
  assert.deepEqual(inspect.mock.calls.map(c=>c.arguments[0]),[client])
  write('app/shipping.ts',body)
  await index.refresh('p',root)
  assert.deepEqual(index.find('p',symbol),index.find('p',symbol,6,{useSites:false}))
  assert.equal(inspect.mock.callCount(),1)
})

test('only four candidate reads per lookup, and a mid-read change cannot promote a stale caller', async t=>{
  const {root,index,write}=fixture(t)
  seed(write)
  await index.refresh('p',root)
  for(let n=0;n<6;n++)write('checkout/match'+n+'.tsx',call)
  await index.refresh('p',root)
  const original=Workspace.prototype.inspect
  const inspect=t.mock.method(Workspace.prototype,'inspect',function(file) {
    const text=original.call(this,file)
    write(file,'export const changed = true')
    return text
  })
  const baseline=index.find('p',symbol,6,{useSites:false})
  assert.deepEqual(index.find('p',symbol),baseline)
  assert.equal(inspect.mock.callCount(),4)
})
