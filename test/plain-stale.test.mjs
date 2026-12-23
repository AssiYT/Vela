import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {checkRequestedPage} from '../server/page-qa.mjs'
import {runAgent} from '../server/agent.mjs'

const steps=[{op:'click',name:'More'},{op:'visible',text:'Total 1'}]
const pass={count:2},fail={count:1,reason:'not-visible'}

test('only a complete plain HTML pass retains its exact inputs for final validation',async()=>{
  const files=new Map([['index.html','<button>More</button>'],['main.css','button{}']])
  const workspace={list:()=>[...files.keys()],inspect:name=>files.get(name)}
  const ctl=new AbortController(),checks=[]
  const run=tryPage=>checkRequestedPage(workspace,steps,tryPage,ctl.signal,{retain:f=>checks.push(f)})
  assert.equal((await run(async()=>fail)).ok,false)
  assert.equal((await run(async()=>undefined)).ok,false)
  assert.equal(checks.length,0)
  assert.equal((await run(async()=>pass)).ok,true)
  assert.equal(checks.length,1)
  const [validate]=checks
  files.set('notes.md','unrelated')
  assert.doesNotThrow(validate)
  files.set('main.css','button{display:none}')
  assert.throws(validate,/changed/i)
  files.set('main.css','button{}')
  files.set('later.js','void 0')
  assert.throws(validate,/changed/i)
  files.delete('later.js')
  files.delete('main.css')
  assert.throws(validate,/changed/i)
  ctl.abort(Error('Cancelled'))
  assert.throws(validate,/Cancelled/)
})

test('a late HTML change prevents the verified script repair reaching the shared draft',async t=>{
  const root=mkdtempSync(join(tmpdir(),'vela-plain-stale-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const put=(name,text)=>writeFileSync(join(root,name),text)
  put('index.html','<button>More</button><output>Total 0</output><script src="app.js"></script>')
  put('app.js','const next=n=>n')
  const project=new Workspace(root)
  project.stage('notes.md','Earlier notes')
  const previous=project.changes()
  const isolated=project.isolateDraft()
  const validators=[]
  await runAgent({
    workspace:isolated.workspace,mode:'auto',model:'fixture.gguf',signal:new AbortController().signal,
    prompt:'Fix this check on the current page.\nTry: click "More" → see "Total 1"',
    check:async()=>({ok:true}),retain:validate=>validators.push(validate),
    infer:async()=>({text:JSON.stringify({edits:[{path:'app.js',find:'=>n',replace:'=>n+1'}]})}),
    tryPage:async files=>files['app.js'].endsWith('+1')?pass:fail
  })
  assert.equal(isolated.workspace.inspect('app.js'),'const next=n=>n+1')
  assert.equal(validators.length,1)
  assert.doesNotThrow(validators[0])
  // Another check can yield between the successful repair and final acceptance.
  put('index.html','<p>New page without the button</p>')
  assert.throws(()=>{validators[0]();isolated.accept()},/changed/i)
  assert.deepEqual(project.changes(),previous)
})
