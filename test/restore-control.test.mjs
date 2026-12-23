import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {earlierFragments} from '../server/earlier-fragments.mjs'

const page=(title,code)=>'<h1>'+title+'</h1><button>Add</button><script>'+code+'</script>'
const good='let n=0;document.querySelector("button").onclick=()=>n+=1'
const bad=good.replace('+=1','+=5')

test('a small logic edit keeps layout work and does not undo the entire file',()=>{
  const path='index.html',before=page('Shop',good),after=page('City store',bad)
  const options=earlierFragments([{path,before,after}],{[path]:after})
  assert.equal(options.length,1)
  assert.equal(options[0].content,page('City store',good))
  assert.equal(after.slice(options[0].from,options[0].to),'5')
  assert.equal(options[0].insert,'1')
  for(const next of [page('Shop',bad),page('Big Shop',good),page('Shop',good)+'<script>'+bad+'</script>'])
    assert.deepEqual(earlierFragments([{path,before,after:next}],{[path]:next}),[])
})

test('only active, existing and reachable script sources can yield proposals',()=>{
  const edits=['notes.md','draft.json','gone.ts','new.js','style.css'].map(path=>({path,before:path==='new.js'?null:good,after:bad}))
  assert.deepEqual(earlierFragments(edits,{'notes.md':bad,'draft.json':bad,'gone.ts':good,'new.js':bad,'style.css':bad}),[])
  const path='main.tsx'
  const updated=bad+'\nexport const theme="ocean"'
  const options=earlierFragments([{path,before:good,after:updated}],{[path]:updated})
  assert.ok(options.some(x=>x.content===good+'\nexport const theme="ocean"'))
  assert.ok(options.every(x=>x.content!==good))
})

test('offers are explicit, tied to the preview, reversible and never write project files',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'vela-restore-control-'))
  const env={VELA_DATA:dir,VELA_PROJECTS:join(dir,'projects'),VELA_EMBEDDED:'1',
    VELA_LLAMA:join(dir,'no-engine'),VELA_MODELS:join(dir,'empty'),VELA_TUNED_BINARY:'',VELA_FLYX_BINARY:''}
  const prior={...process.env}
  Object.assign(process.env,env)
  let service
  t.after(async()=>{
    await service?.shutdown()
    for(const k of Object.keys(env))if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k]
    rmSync(dir,{recursive:true,force:true,maxRetries:4})
  })
  service=await import('../server/index.mjs')
  const call=(op,s,data={})=>service.action(op,{id:s.id,revision:s.revision,...data})
  const start=await service.action('new',{name:'Buttons'})
  const doc=join(start.root,'index.html'),theme=join(start.root,'colors.css')
  const style='<link rel="stylesheet" href="colors.css">'
  const original=style+page('Store',good),next=style+page('Corner store',bad),fixed=style+page('Corner store',good)
  writeFileSync(doc,original)
  writeFileSync(theme,'body{color:navy}')
  const draft=await call('stage',start,{path:'index.html',content:next})
  let pass=false
  service.setPreviewCheck(null,async({before,after,lookForFix})=>{
    assert.equal(before.files['index.html'],original)
    assert.equal(after.files['index.html'],next)
    await lookForFix(candidate=>pass&&candidate.files['index.html']===fixed)
    return {state:'changed',checks:2,detail:'Count changed.'}
  })
  assert.equal((await call('exploreDraft',draft)).proposal,undefined)
  pass=true
  let {proposal}=await call('exploreDraft',draft)
  assert.equal(proposal.insert,'1')
  assert.equal(proposal.removed,'5')
  assert.equal((await call('state',draft)).changes[0].after,next)
  const accept=s=>call('restoreControl',s,{proposal:proposal.id})
  await assert.rejects(call('restoreControl',draft,{proposal:'not-this-one'}))
  writeFileSync(theme,'body{color:silver}')
  await assert.rejects(accept(draft))
  proposal=(await call('exploreDraft',draft)).proposal
  const corrected=await accept(draft)
  assert.equal(corrected.changes[0].after,fixed)
  assert.equal(corrected.undoControl,true)
  await assert.rejects(accept(draft))
  const restored=await call('restoreControl',corrected,{undo:true})
  assert.equal(restored.changes[0].after,next)
  assert.equal(restored.undoControl,false)
  await assert.rejects(call('restoreControl',restored,{undo:true}))
  proposal=(await call('exploreDraft',restored)).proposal
  const later=await call('stage',restored,{path:'index.html',content:next+'<!-- later -->'})
  await assert.rejects(accept(later))
  assert.equal(readFileSync(doc,'utf8'),original)
})

