// Compare sequential and batched literal searches against the same generated input.
// Run with Node 26. No inference, network access or user project is involved.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Workspace } from '../server/workspace.mjs'

const rounds = Number(process.argv[2] || 7)
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 31 && rounds % 2, 'Use an odd round count from 1 to 31.')
const seed = 17391
const tasks = {
  medium:{total:320, baseK:3, spreadK:7, batch:16},
  large:{total:1800, baseK:6, spreadK:17, batch:24}
}
let state = seed
const rand = n => ((state = (Math.imul(state,1664525) + 1013904223) >>> 0) % n)
const terms = 'badge caption user name local save helper chart form focus date parser time task editor watch branch attempt tests model page button section kind action signal draft alert toast image store route data under reset navigation user title project open cache style preview card item number label fallback region color theme path redirect filter panel progress counter ledger start stop resize select element value row widget pointer group height draw token delta stage index status check option list model should build validate update render refresh find resolve request post fetch queue get create sort merge handle parse version session chunk split event subscribers symbol layout expiry touch client window memory result scroll active panel'.split(' ')
const token = () => terms[rand(terms.length)]
const cap = () => { const t = token(); return t[0].toUpperCase()+t.slice(1) }
function content(i, size, last) {
  let s = '// application module number '+i+'\nimport { useState } from "react"\n'
  if (i === last) s += 'export const BridgeTimedEvent = '+i+'\n'
  if (i % 127 === 0) s += 'export const computeQueueWatermark = '+i+'\n'
  if (i % 9 === 0) s += '// localization 予定 • İstanbul • Straße • Côte d’Ivoire\n'
  for (let n=0; s.length < size; n++) {
    const tag=token()+cap()+n, label=token()+cap(), b=token()+cap(), c=token()+cap(), count=rand(500)
    s += '/** '+cap()+' '+token()+' '+token()+' '+token()+' '+token()+' */\nexport function '+tag+'('+label+': number, '+b+' = '+count+') {\n  const '+c+' = '+label+' * '+(rand(80)+1)+' + '+b+'\n  return '+c+' > 0 ? Math.floor('+c+') : '+rand(100)+'\n}\n'
  }
  return s
}

function fixture(dir, {total, baseK, spreadK, batch}) {
  let bytes = 0
  for (let i=0; i<total; i++) {
    const folder = path.join(dir,'src','components','group-'+String(Math.floor(i/batch)).padStart(3,'0'))
    if (i%batch===0) fs.mkdirSync(folder,{recursive:true})
    const file = path.join(folder,'item-'+String(i).padStart(4,'0')+'.ts')
    const body = content(i,1024*(baseK+rand(spreadK)),total-1)
    bytes += Buffer.byteLength(body)
    fs.writeFileSync(file,body,{flag:'wx'})
  }
  return bytes
}

const queries = ['computeQueueWatermark','BridgeTimedEvent','getCarouselElevation']
const methods = {
  sequential:(w,terms) => terms.map(term => w.search(term)),
  batched:(w,terms) => w.searchMany(terms)
}

function sequence(w, search, total) {
  const paths = w.list()
  const docs = paths.slice(0,4).map(p=>w.read(p))
  const hits = search(w,queries)
  assert.deepEqual(hits.map(group=>group.length),[Math.ceil(total/127),1,0])
  w.stage(paths[0],docs[0]+'\n// updated')
  assert.equal(w.list().length,total)
  w.discard()
  return hits
}

function compare(dir, config) {
  const bytes = fixture(dir,config)
  const runs = Object.keys(methods).map(name=>({name, w:new Workspace(dir), times:[]}))
  const metrics = {}
  for (const {w} of runs) assert.equal(w.list().length,config.total)
  for (let i=0; i<rounds; i++) {
    const results = []
    for (const {name,w,times} of (i%2 ? [...runs].reverse() : runs)) {
      const start = performance.now()
      results.push(sequence(w,methods[name],config.total))
      times.push(Number((performance.now()-start).toFixed(2)))
    }
    assert.deepEqual(results[0],results[1])
  }
  // Count opens separately so the instrumented run never contributes to timing.
  for (const {name,w,times} of runs) {
    const original = fs.openSync
    let opens = 0
    fs.openSync = (...args) => { opens++; return original(...args) }
    try { sequence(w,methods[name],config.total) }
    finally { fs.openSync = original }
    metrics[name] = {timesMs:times, medianMs:[...times].sort((a,b)=>a-b)[Math.floor(rounds/2)], opens}
  }
  const mixed = [...queries,'export function','STRaße','[+]','export function','予定']
  for (const {w} of runs) w.stage('new/module.ts','// staged 予定 [+]')
  assert.deepEqual(methods.sequential(runs[0].w,mixed),methods.batched(runs[1].w,mixed))
  return {files:config.total,bytes,...metrics}
}

const tmp = fs.realpathSync.native(os.tmpdir())
const root = fs.mkdtempSync(path.join(tmp,'vela-perf-'))
try {
  const report = {seed,rounds,node:process.version,platform:process.platform,os:os.release(),cpu:os.cpus()[0].model.trim()}
  for (const [label,config] of Object.entries(tasks)) report[label] = compare(path.join(root,label),config)
  console.log(JSON.stringify(report,null,2))
} finally {
  assert.equal(path.dirname(fs.realpathSync.native(root)),tmp)
  assert.match(path.basename(root),/^vela-perf-[\w-]+$/)
  fs.rmSync(root,{recursive:true,force:true})
}
