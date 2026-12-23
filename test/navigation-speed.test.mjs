import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { Workspace } from '../server/workspace.mjs'

function project(t) {
  const tmp = fs.realpathSync.native(os.tmpdir())
  const root = fs.mkdtempSync(path.join(tmp,'vela-nav-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync.native(root)),tmp)
    assert.match(path.basename(root),/^vela-nav-[a-zA-Z0-9]+$/)
    fs.rmSync(root,{recursive:true,force:true})
  })
  return {root,ws:new Workspace(root)}
}

test('mixed asset directories use the same path rules as direct reads', t => {
  const {root,ws}=project(t)
  const allowed=['README','src/cart.js','api/page.tsx','images.png/notes.md','src/record.tsv','src/δ/apps.ts']
  const omitted=['photo.png','chunk.min.js','chunk.min.css','bundle.map','dist/valid.ts','src/.hidden.ts',
    'src/token.js','src/auth.json','src/credentials/index.ts','src/node_modules/valid.js','src/bad~2.ts']
  for (const file of [...allowed,...omitted]) {
    fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true})
    fs.writeFileSync(path.join(root,file),'searchText')
  }
  const expected=allowed.sort()
  assert.deepEqual(ws.list(),expected)
  assert.deepEqual(ws.list(),expected)
  assert.deepEqual(ws.search('searchText').map(hit=>hit.path).sort(),expected)
  assert.deepEqual([...ws.indexEntries()].map(hit=>hit.path).sort(),expected)
  for (const file of omitted) assert.throws(()=>ws.inspect(file))
})

test('mixed newline search agrees with a per-line reference, including case expansion and duplicates', t => {
  const {ws}=project(t)
  const terms=['Total','Delta','İ','totAL','x','Σ','\r','next\nline']
  const path='table.js'
  for (const expand of [true,false]) {
    const text=Array.from({length:420},(_,n)=>
      (expand && n%20===1?'İ':'')+'x'.repeat(n%240)+(n%3===0?'Total total':'')+
      (n%24===0?' Delta':'')+(n%10===0?'AΣ':'')+['\r\n','\n','\r'][n%3]
    ).join('')+'next\nline\rLast Δelta DELTA'
    ws.stage(path,text)
    const lines=text.split(/\r\n?|\n/)
    const expected=terms.map(query=>{
      const needle=query.toLowerCase(),hits=[]
      for (const [i,s] of lines.entries()) {
        const index=s.toLowerCase().indexOf(needle)
        if (index>=0) hits.push({path,line:i+1,text:s.slice(Math.max(0,index-120),index+needle.length+160)})
      }
      return hits.slice(0,50)
    })
    assert.deepEqual(ws.searchMany(terms),expected)
  }
})

test('a late match and the next scan reflect current bytes after external edits', t => {
  const {root,ws}=project(t)
  const file=path.join(root,'table.csv')
  const rows='unrelated\r\n'.repeat(25000)
  fs.writeFileSync(file,rows+'Last')
  assert.deepEqual(ws.search('LAST'),[{path:'table.csv',line:25001,text:'Last'}])
  fs.writeFileSync(file,rows+'Next')
  assert.throws(()=>ws.stage('table.csv','stale'),/Changed on disk/)
  assert.deepEqual(ws.search('last'),[])
  assert.deepEqual(ws.search('next'),[{path:'table.csv',line:25001,text:'Next'}])
})
