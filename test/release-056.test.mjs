import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {Workspace} from '../server/workspace.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'
import {runLocalExamples} from '../server/request-examples.mjs'
import {cases,files,catalog,examples} from '../bench/linked-project.mjs'
import runs from '../docs/inference-056.json' with {type:'json'}

function project(t){
  const root=mkdtempSync(join(tmpdir(),'vela-056-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
  // Keep the 2,000-name catalog but only materialize the real modules and
  // ranked decoys. The original measurements used all 3,060 files on disk.
  for(const [name,body] of files){
    if(name.includes('/module-'))continue
    const path=join(root,name)
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,body)
  }
  const w=new Workspace(root)
  return ()=>{
    const {workspace}=w.isolateDraft()
    workspace.list=()=>catalog.slice()
    return workspace
  }
}

test('each shared helper starts broken and passes all six inputs after correction',async t=>{
  const fresh=project(t)
  assert.equal(files.size,3060)
  assert.equal(catalog.length,2000)
  for(const task of cases){
    assert.ok(!catalog.includes(task.leaf))
    const w=fresh()
    // The broken modulo implementation also returns negative zero for -12.
    // The JSON runner rejects that value. Demonstrate the first mismatch
    // separately, then keep all six original inputs for every graded draft.
    const before=task.name==='levels'?
      await runLocalExamples(w,{file:task.file,request:'levelsOutput(-1) → 11'},AbortSignal.timeout(3000)):
      await examples(runLocalExamples,w,task)
    assert.equal(before.fixable,true,task.name)
    w.stage(task.leaf,task.fix)
    const result=await examples(runLocalExamples,w,task)
    assert.ok(result.ok,result.detail)
  }
})

test('regrade 48 large-project attempts and replay all 26 linked-context replies',async t=>{
  const fresh=project(t)
  let replies=0
  const scores=[]
  for(const {agent,model,policy,rows} of runs){
    assert.equal(rows.length,cases.length)
    let passed=0
    for(const [i,row] of rows.entries()){
      const task=cases[i],workspace=fresh()
      assert.equal(task.name,row.task)
      if(agent==='links'){
        let n=0
        await runAgent({workspace,mode:'auto',prompt:task.prompt,model,contextSize:40960,check,
          signal:new AbortController().signal,pins:task.pins,retrieved:row.retrieved,web:'off',
          infer:async(_model,messages)=>{
            const call=row.calls[n++]
            assert.ok(call,'Unexpected model call')
            const hash=createHash('sha256').update(JSON.stringify(messages)).digest('hex')
            assert.equal(hash,call.promptHash,policy+' '+task.name+' turn '+n)
            replies++
            return {text:call.generated,stats:{input:call.input,output:call.output}}
          }})
        assert.equal(n,row.calls.length)
        assert.deepEqual(workspace.changes().map(c=>[c.path,c.after]),row.stage)
      }else for(const [name,text] of row.stage)workspace.stage(name,text)
      const changes=workspace.changes()
      const valid=changes.length===1&&changes[0].path===task.leaf
      const ok=valid&&(await examples(runLocalExamples,workspace,task)).ok
      assert.equal(ok,row.ok,task.name)
      if(ok)passed++
    }
    scores.push([agent,policy,passed])
  }
  assert.equal(replies,26)
  assert.deepEqual(scores,[['base','empty',0],['links','empty',12],['links','index',10],['base','index',9]])
})

