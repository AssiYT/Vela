import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
import {runAgent} from '../server/agent.mjs'
import {evaluate} from '../bench/projects.mjs'
import * as short from '../bench/examples/short.mjs'
import * as transfer from '../bench/examples/transfer.mjs'
import {extended} from '../bench/examples/boundaries.mjs'
import sessions from '../docs/inference-055.json' with {type:'json'}

const sha=val=>createHash('sha256').update(typeof val==='string'?val:JSON.stringify(val)).digest('hex')
const table=[
  [21,short,[321,782],{normal:[31,33814,37],long:[34,24916,36],short:[36,15941,36],fragment:[27,14908,36],file:[24,18049,36]}],
  [22,transfer,[644,997],{normal:[13,36185,30],short:[17,13021,24],retry:[21,15628,30]}]
]
const grade=(tasks,attempt)=>evaluate({tasks,Workspace,check,model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',
  runAgent:args=>attempt(args,tasks.findIndex(t=>t.prompt===args.prompt))})
const runs=(set,arm)=>sessions.filter(s=>s.set===set&&s.arm===arm)

test('each fixture starts broken and has a passing solution, including 1,804 extra inputs',async()=>{
  for(const [,suite] of table){
    const tasks=suite===short?short.tasks.map(extended):transfer.tasks
    const base=await grade(tasks,({workspace:w},i)=>{
      for(const [path,text] of Object.entries(tasks[i].files))w.stage(path,text+'\n')
    })
    for(const row of base)assert.match(row.detail,/^case [1-4]$/,row.task)
    const fixed=await grade(tasks,({workspace:w},i)=>{
      for(const [path,text] of Object.entries(suite.reference.get(tasks[i].task)))w.stage(path,text)
    })
    assert.ok(fixed.every(r=>r.passed))
    const count=fixed.reduce((n,r)=>n+parseInt(r.detail),0)
    assert.equal(count,suite===short?108+1804:88)
  }
})

test('repair trial totals and all 252 saved attempts reproduce, with extra checks separately scored',async()=>{
  assert.equal(sessions.length,16)
  let attempts=0
  for(const [set,suite,seeds,variants] of table)for(const [arm,expected] of Object.entries(variants)){
    const pair=runs(set,arm)
    assert.deepEqual(pair.map(r=>r.seed),seeds)
    const totals=[0,0,0]
    for(const run of pair){
      const tasks=arm==='normal'?suite.normal:suite.tasks
      assert.equal(run.fixture,sha(tasks))
      assert.equal(run.rows.length,tasks.length)
      assert.ok(run.loadMs>0)
      const replay=({workspace:w},i)=>{
        const row=run.rows[i]
        assert.equal(row.task,tasks[i].task)
        assert.equal(sha(row.stage),row.draftHash)
        for(const [path,body] of row.stage){
          assert.ok(Object.hasOwn(tasks[i].files,path))
          w.stage(path,body)
        }
      }
      const scores=await grade(tasks,replay)
      assert.deepEqual(scores.map(r=>r.passed),run.rows.map(r=>r.passed))
      attempts+=scores.length
      if(set===21){
        const extra=await grade(tasks.map(extended),replay)
        const changed=extra.filter((r,i)=>r.passed!==scores[i].passed).map(r=>r.task)
        assert.deepEqual(changed,arm==='normal'&&run.seed===782?['Search title']:[])
      }
      for(const row of run.rows){
        totals[0]+=Number(row.passed);totals[1]+=row.ms;totals[2]+=row.timings.length
        assert.ok(row.ms>0&&row.timings.length>0)
        for(const t of row.timings){
          assert.match(t.hash,/^[a-f0-9]{64}$/)
          assert.match(t.promptHash,/^[a-f0-9]{64}$/)
          assert.ok(t.firstMs>=0&&t.decoded>0&&t.decodeTime>0&&t.cached>=0)
        }
      }
    }
    assert.deepEqual(totals,expected)
  }
  assert.equal(attempts,252)
})

test('the 24 repeated first prompts and model responses match and the retries use the original prefix',()=>{
  let count=0,gained=0
  const base=runs(22,'short')
  for(const [j,run] of runs(22,'retry').entries())run.rows.forEach((row,i)=>{
    const earlier=base[j].rows[i]
    const [first,again]=row.timings
    assert.deepEqual([first.promptHash,first.hash],[earlier.timings[0].promptHash,earlier.timings[0].hash])
    if(again){count++;assert.ok(again.cached>0);assert.equal(earlier.passed,false)}
    if(row.passed&&!earlier.passed)gained++
  })
  assert.deepEqual([count,gained],[6,4])
})

test('the current local repair reproduces 60 saved attempts using only the archived model replies',async()=>{
  const results=[]
  for(const [set,suite,arm] of [[21,short,'short'],[22,transfer,'retry']])for(const run of runs(set,arm)){
    const rows=await grade(suite.tasks,async(args,i)=>{
      const row=run.rows[i]
      let calls=0
      await runAgent({...args,signal:new AbortController().signal,contextSize:40960,web:'auto',
        infer:async(_model,input)=>{
          const t=row.timings[calls++]
          assert.ok(t)
          assert.equal(sha(input),t.promptHash)
          assert.equal(sha(t.reply),t.hash)
          return {text:t.reply,stats:{stop:t.stop}}
        }})
      assert.equal(calls,row.timings.length)
      const staged=args.workspace.changes().map(c=>[c.path,c.after])
      assert.equal(sha(staged),row.draftHash)
      results.push(row.task)
    })
    assert.deepEqual(rows.map(r=>r.passed),run.rows.map(r=>r.passed))
  }
  assert.equal(results.length,60)
})

