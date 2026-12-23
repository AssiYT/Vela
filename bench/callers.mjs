// Offline comparison on one shared index. No model or existing project is read.
// Run with: node bench/callers.mjs [number of incidental mentions, 50 to 10000]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {SourceIndex} from '../server/source-index.mjs'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'

const mentions=Number(process.argv[2]??2001)
assert.ok(Number.isInteger(mentions) && mentions>=50 && mentions<=10000)
const tmp=fs.realpathSync.native(os.tmpdir())
const dir=fs.mkdtempSync(path.join(tmp,'vela-callers-'))
const root=path.join(dir,'project')
const index=new SourceIndex(path.join(dir,'data'))
const symbols=['formatArrivalWindow','calculateBill','resolveAddress','rankResults',
  'commitDraft','formatAmount','readCart','groupTabs','moveItem','sortProducts',
  'copyRows','mergeContacts']
const tasks=symbols.map((name,i)=>({
  name, definition:'lib/logic'+i+(i%3===0?'/index.ts':'.ts'), caller:'app/view'+i+'.tsx',
  spec:'../lib/logic'+i+(i%3===1?'.js':''), local:i%2?'invoke':name
}))
try {
  for(const d of ['lib','app'])fs.mkdirSync(path.join(root,d),{recursive:true})
  const noise='Snapshot summary '+symbols.join(' ')
  // Root files precede all nested modules in the breadth-first file list.
  for(let n=0;n<mentions;n++)fs.writeFileSync(path.join(root,'archive'+n+'.txt'),noise)
  await index.refresh('sample',root)
  for (const {name,definition,caller,spec,local} of tasks) {
    fs.mkdirSync(path.dirname(path.join(root,definition)),{recursive:true})
    fs.writeFileSync(path.join(root,definition),'export function '+name+'(n:number) { return n+1 }')
    const binding=name===local?name:name+' as '+local
    fs.writeFileSync(path.join(root,caller),'import { '+binding+' } from "'+spec+'"\nexport const value = '+local+'(1)')
  }
  const stats=await index.refresh('sample',root)
  assert.equal(stats.files,mentions+2*tasks.length)
  console.log(stats.files,'files,',stats.reused,'unchanged,',stats.changed,'added')
  const variants=[false,true].map(useSites=>({useSites,times:[],found:0}))
  for(let pass=0;pass<=10;pass++) {
    for (const {name,definition,caller} of tasks) for(const arm of variants) {
      const start=performance.now()
      const hits=index.find('sample','Fix '+name,6,{useSites:arm.useSites})
      const ms=performance.now()-start
      assert.equal(hits.length,6)
      assert.equal(hits[0],definition)
      if (!pass && hits.includes(caller)) arm.found++
      if (pass) arm.times.push(ms)
    }
    variants.reverse()
  }
  for (const {useSites,times,found} of variants.reverse()) {
    times.sort((a,b)=>a-b)
    const at=q=>times[Math.ceil(q*times.length)-1].toFixed(3)
    console.log(useSites?'with caller':'baseline',found+'/'+tasks.length,'paired hits, median',at(.5),'ms, p95',at(.95),'ms')
    assert.equal(found,useSites?tasks.length:0)
  }
  if(mentions>=2000) {
    const workspace=new Workspace(root), listed=workspace.list()
    assert.ok(tasks.every(t=>!listed.includes(t.definition)&&!listed.includes(t.caller)))
    // Measure prompt inclusion separately, with the same bounded catalog for
    // both arms. A stub captures actual file excerpts before any model runs.
    workspace.list=()=>listed
    for (const {useSites} of variants) {
      let pairs=0
      for (const {name,definition,caller} of tasks) {
        const prompt='Fix '+name
        const retrieved=index.find('sample',prompt,6,{useSites})
        await runAgent({workspace,mode:'auto',prompt,history:[],model:'fixture',retrieved,
          infer:async(_model,messages)=>{
            const text=messages.map(m=>m.content).join('\n')
            assert.ok(text.includes('File '+definition+':\n'))
            if (text.includes('File '+caller+':\n')) pairs++
            return {text:'{"answer":"Captured."}'}
          }})
      }
      assert.equal(pairs,useSites?tasks.length:0)
      console.log(useSites?'with caller':'baseline',pairs+'/'+tasks.length,'pairs in initial prompt')
    }
  }
} finally {
  await index.close()
  assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
  assert.match(path.basename(dir),/^vela-callers-[\w-]+$/)
  fs.rmSync(dir,{recursive:true,force:true})
}
