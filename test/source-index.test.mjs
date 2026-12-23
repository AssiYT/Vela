import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { SourceIndex, sourceWorkerURL } from '../server/source-index.mjs'
import { Workspace } from '../server/workspace.mjs'

function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(tmp,'vela-index-'))
  const root = path.join(dir,'project'), data = path.join(dir,'store')
  fs.mkdirSync(root)
  const indexes = []
  function open() {
    const index = new SourceIndex(data)
    indexes.push(index)
    return index
  }
  t.after(async () => {
    for (const index of indexes) await index.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-index-[\w-]+$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  const put = (name, body) => {
    const file = path.join(root,name)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,body)
    return file
  }
  return {index:open(), open, put, root, data, dir}
}

test('resolves definitions beyond 2,000 files, labels, imports and filenames while yielding to the event loop', async t => {
  const {index, root, put} = fixture(t)
  for (let n=0; n<2001; n++) put('ref'+n+'.js', 'resolveParcelStatus()')
  put('ui/button.tsx','import Dialog from "./shippingDialog"; export const Control = () => <button onClick={dispatchParcel}>Track parcel</button>')
  put('ui/router.ts','export function dispatchParcel() { return resolveParcelStatus() }')
  put('zz/functions.py','def resolveParcelStatus(x): return x')
  const started = index.refresh('a',root)
  assert.equal(index.status('a').busy,true)
  await new Promise(resolve => setImmediate(resolve))
  const report = await started
  assert.equal(report.files,2004)
  assert.equal(report.limited,false)
  assert.equal(index.status('a').busy,false)
  assert.equal(index.find('a','where is resolveParcelStatus defined?',1)[0], 'zz/functions.py')
  assert.equal(index.find('a','fix “Track parcel”')[0], 'ui/button.tsx')
  assert.equal(index.find('a','shippingDialog')[0], 'ui/button.tsx')
  assert.equal(index.find('a','edit ui/button.tsx')[0], 'ui/button.tsx')
  assert.equal(index.find('a','resolveParcelStatus').length, 6)
  // Follow a label through a handler to a symbol, using only live disk
  // evidence from the preceding lookup to form each successive query.
  const ws = new Workspace(root)
  const lookup = query => index.find('a',query,1)[0]
  const view = lookup('"Track parcel"')
  const handler = lookup(ws.read(view).match(/onClick=\{(\w+)\}/)[1])
  const target = lookup(ws.read(handler).match(/return (\w+)\(/)[1])
  assert.deepEqual([view,handler,target],['ui/button.tsx','ui/router.ts','zz/functions.py'])
  assert.match(ws.read(target),/^def resolveParcelStatus/)
  const times = Array.from({length:25}, () => {
    const start = performance.now()
    assert.equal(index.find('a','where is resolveParcelStatus defined?')[0], 'zz/functions.py')
    return performance.now() - start
  }).sort((a,b)=>a-b)
  const warm = await index.refresh('a',root)
  assert.equal(warm.reused, report.files)
  assert.equal(warm.changed, 0)
  t.diagnostic(report.files+' files, worker cold '+report.durationMs+' ms, unchanged '+warm.durationMs+' ms, median warm lookup '+times[12].toFixed(2)+' ms')
})

test('refresh is incremental, invalidates stale content immediately and survives reopening', async t => {
  const {index, open, root, put} = fixture(t)
  put('a.js','export function originalName(){}')
  const gone = put('b.js','const deletedSymbol = 2')
  put('c.js','const looksGood = 1')
  assert.equal((await index.refresh('a',root)).changed,3)
  await index.close()
  const next = open()
  assert.equal(next.status('a').files,3)
  assert.deepEqual(next.find('a','originalName'), ['a.js'])
  put('a.js','function changedName(){}')
  fs.unlinkSync(gone)
  assert.deepEqual(next.find('a','originalName'), [])
  assert.deepEqual(next.find('a','deletedSymbol'), [])
  const stats = await next.refresh('a',root)
  assert.equal(stats.removed,1)
  assert.equal(stats.changed,1)
  assert.equal(stats.reused,1)
  assert.deepEqual(next.find('a','changedName'),['a.js'])
  assert.deepEqual(next.find('a','originalName'),[])
  put('a.js','const password = "hidden-1234567"')
  assert.equal((await next.refresh('a',root)).files,1)
  assert.deepEqual(next.find('a','changedName'),[])
})

test('avoids unsafe roots, credentials, links, ignored folders, raw source and cross-project hits', async t => {
  const {index, put, root, dir, data} = fixture(t)
  await assert.rejects(index.refresh('a',path.parse(root).root))
  await assert.rejects(index.refresh('a',dir))
  await assert.rejects(index.refresh('a',data))
  put('a.js','let testIdentifier = "Personal line served for tea"')
  put('b.js','const password = "sensitiveBytes123"')
  put('private/internal.js','const inaccessibleIdentifier = 0')
  put('node_modules/some.js','let outsideSearch')
  put('.hidden/one.ts','let hiddenVariable')
  put('binary.js','\x00')
  const hard = put('hard.ts','const hardItem = 1')
  fs.linkSync(hard,path.join(root,'second.ts'))
  const other = path.join(dir,'other')
  fs.mkdirSync(other)
  fs.writeFileSync(path.join(other,'other.ts'),'const unrelatedVariable = true')
  fs.symlinkSync(other,path.join(root,'link'),'junction')
  const stats = await index.refresh('a',root)
  assert.equal(stats.files,1)
  assert.deepEqual(index.find('a','testIdentifier'),['a.js'])
  assert.deepEqual(index.find('a','unrelatedVariable'),[])
  await index.refresh('b',other)
  assert.deepEqual(index.find('b','testIdentifier'),[])
  assert.deepEqual(index.find('b','unrelatedVariable'),['other.ts'])
  const folder = path.join(data,'source-index')
  for (const file of fs.readdirSync(folder)) {
    const raw = fs.readFileSync(path.join(folder,file)).toString('latin1')
    assert.doesNotMatch(raw,/sensitiveBytes123|Personal line served|testIdentifier|hardItem|inaccessibleIdentifier/i)
  }
  await index.clear('a')
  assert.deepEqual(index.find('a','testIdentifier'),[])
  assert.equal(index.status('a').files,0)
  assert.equal(index.status('b').files,1)
})

test('clearing an in-progress scan leaves no pending worker or project index', async t => {
  const {index, root, put} = fixture(t)
  put('example.js','export const someName = 1')
  const pending = index.refresh('a',root)
  await new Promise(resolve=>setImmediate(resolve))
  await index.clear('a')
  await pending
  assert.equal(index.status('a').busy,false)
  assert.equal(index.status('a').files,0)
  assert.deepEqual(index.find('a','someName'),[])
})

test('pause releases queued callers immediately and rolls back an interrupted refresh', async t => {
  const {index, open, root, put} = fixture(t)
  put('base.js','export const priorSymbol = true')
  const prior = await index.refresh('a',root)
  await index.refresh('b',root)
  for (let n=0; n<1100; n++) put('add'+n+'.js', 'const inFlightSymbol = '+n)
  const active = index.refresh('a',root)
  const pending = index.refresh('b',root)
  await index.pause('b')
  assert.equal((await pending).cancelled,true)
  assert.equal(index.status('a').busy,true)
  assert.equal(index.status('b').busy,false)
  assert.deepEqual(index.find('b','priorSymbol'),['base.js'])
  while (index.status('a').busy && !index.status('a').scanned) await wait(5)
  assert.ok(index.status('a').scanned >= 512)
  assert.equal(index.status('a').files,prior.files)
  assert.deepEqual(index.find('a','inFlightSymbol'),[])
  await index.pause('a')
  assert.equal((await active).cancelled,true)
  await index.close()
  const next = open()
  assert.equal(next.status('a').updatedAt,prior.updatedAt)
  assert.deepEqual(next.find('a','priorSymbol'),['base.js'])
  assert.deepEqual(next.find('a','inFlightSymbol'),[])
  assert.equal((await next.refresh('a',root)).files,1101)
  assert.ok(next.find('a','inFlightSymbol').length)
  assert.equal(next.status('b').files,1)
})

test('the unpacked worker can run with only the files named in electron-builder.yml', async t => {
  const {dir,root,data,put} = fixture(t)
  const resources = path.join(dir,'Vela Desktop #1','resources')
  const unpacked = path.join(resources,'app.asar.unpacked','server')
  fs.mkdirSync(unpacked,{recursive:true})
  const config = fs.readFileSync(new URL('../electron-builder.yml',import.meta.url),'utf8')
  const entries = config.match(/^asarUnpack:\s*\r?\n((?: +-[^\n]+\n)+)/m)[1].split(/\r?\n/)
  for (const name of ['source-worker.mjs','source-index.mjs','workspace.mjs']) {
    assert.ok(entries.some(s=>s.trim()==='- server/'+name))
    fs.copyFileSync(new URL('../server/'+name,import.meta.url),path.join(unpacked,name))
  }
  const mainURL = pathToFileURL(path.join(resources,'app.asar','server','source-index.mjs'))
  const workerURL = sourceWorkerURL(mainURL,true)
  assert.equal(workerURL.href,pathToFileURL(path.join(unpacked,'source-worker.mjs')).href)
  assert.equal(sourceWorkerURL(workerURL,true).href,workerURL.href)
  put('one.js','let testItem = 1')
  const worker = new Worker(workerURL,{
    workerData:{root,data,file:path.join(data,'test.sqlite'),state:new Int32Array(new SharedArrayBuffer(4))},
    execArgv:[]
  })
  const [[message],[code]] = await Promise.all([once(worker,'message'),once(worker,'exit')])
  assert.equal(code,0)
  assert.equal(message.stats.files,1)
})
