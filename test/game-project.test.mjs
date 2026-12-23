import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {gameBuild,gameFiles,makeGame,customizedGame} from '../server/games/project.js'
import {unpack} from '../server/games/playtest.js'
import * as platform from '../server/games/runtime/platform.js'

const prompt='Create a 3D platformer with 2 levels, 4 coins and double jump.'
const design='game-design.json'
const passed={tested:'played',count:0}
function fixture(t){
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-game-project-'))
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-game-project-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  return {
    workspace:new Workspace(dir),reopen:()=>new Workspace(dir),
    write:(file,body)=>fs.writeFileSync(path.join(dir,file),body),
    files:()=>fs.readdirSync(dir)
  }
}

// Keep the same commit boundary as a chat run. Stub only the renderer.
async function run(workspace,plan,{preview=()=>passed,after,commit}={}){
  const isolated=workspace.isolateDraft(),reports={},widths=[]
  const signal=new AbortController().signal
  let validate
  const answer=await makeGame({workspace:isolated.workspace,plan,signal,retain:f=>validate=f,
    async tool(name,detail,operation){
      const report=await operation()
      reports[name]=report
      after?.(name)
      return report
    },
    tryPage:preview&&asyncPreview})
  function asyncPreview(files,steps,request,options){
    assert.equal(request,signal)
    assert.deepEqual(steps,[])
    assert.equal(options.probe,'game')
    assert.equal(options.preview.entry,'index.html')
    assert.ok(options.preview.bundles['game.js'].code.length>100)
    assert.equal(JSON.parse(files[design]).mode,plan.spec.mode)
    widths.push(options.width)
    return Promise.resolve(preview(options.width))
  }
  commit?.()
  validate?.()
  isolated.accept()
  return {answer,reports,widths}
}

test('assembled project contains only the requested mode and every recording wins from a fresh start',async t=>{
  const {workspace:w,files}=fixture(t),plan=gameBuild(w,prompt,'new')
  assert.equal(plan.spec.mode,'platform')
  assert.equal(plan.spec.levels,2)
  assert.equal(plan.spec.target,4)
  const {answer,reports,widths}=await run(w,plan)
  assert.deepEqual(widths,[390,1040])
  assert.deepEqual(Object.keys(reports),['Playtest','Build game','Try game'])
  assert.equal(reports.Playtest.ok,true)
  assert.equal(reports.Playtest.levels.length,2)
  const spec=JSON.parse(w.inspect(design))
  assert.equal(spec.doubleJump,true)
  for(const {level,ticks,tape} of reports.Playtest.levels){
    const state=platform.create(spec,level)
    let frames=0
    for(const [mask,n] of tape)for(let i=0;i<n;i++){
      platform.step(state,unpack(mask),1/60)
      frames++
    }
    assert.equal(frames,ticks)
    assert.equal(state.phase,'won')
    assert.equal(state.count,spec.target)
  }
  assert.deepEqual(w.list(),Object.keys(gameFiles(spec)).sort())
  assert.match(w.inspect('index.html'),/type="module" src="game\.js"/)
  assert.match(w.inspect('game.js'),/\.\/platform\.js/)
  assert.doesNotMatch(w.inspect('game.js'),/\.\/(?:quest|arena|race)\.js/)
  assert.match(answer,/replay|repeated/i)
  assert.deepEqual(files(),[])
})

test('reopened games update only the design, and a retest stages nothing new',async t=>{
  const {workspace,reopen}=fixture(t)
  for(const [file,text] of Object.entries(gameFiles(gameBuild(workspace,prompt,'new').spec)))workspace.stage(file,text,true)
  workspace.apply()
  const w=reopen(),plan=gameBuild(w,'Use 3 levels and 5 coins.','edit')
  assert.equal(plan.spec.levels,3)
  assert.equal(plan.spec.target,5)
  assert.equal(plan.spec.seed,plan.before.seed)
  await run(w,plan)
  const changes=w.changes()
  assert.deepEqual(changes.map(c=>c.path),[design])
  const result=await run(w,gameBuild(w,'Retest it.','test'),{preview:null})
  assert.equal(result.reports.Playtest.levels.length,3)
  assert.equal(result.reports['Build game'],undefined)
  assert.match(result.answer,/couldn.t check the live screen/i)
  assert.deepEqual(w.changes(),changes)
})

test('existing projects, customized games and stale plans are never silently overwritten',async t=>{
  const {workspace:w,write}=fixture(t)
  const plan=gameBuild(w,prompt,'new')
  write('game.js','// existing project')
  assert.equal(gameBuild(w,prompt,'new'),undefined)
  assert.equal(gameBuild(w,prompt,'edit'),undefined)
  await assert.rejects(run(w,plan))
  assert.deepEqual(w.changes(),[])
  assert.equal(w.inspect('game.js'),'// existing project')
  for(const [file,text] of Object.entries(gameFiles(plan.spec)))write(file,text)
  const stale=gameBuild(w,'Use 5 levels.','edit')
  w.stage('platform.js','throw Error("Never import this module")')
  assert.equal(gameBuild(w,prompt,'edit'),undefined)
  assert.equal(gameBuild(w,prompt,'test'),undefined)
  await assert.rejects(run(w,stale),/changed/i)
  assert.deepEqual(w.changes().map(c=>c.path),['platform.js'])
})

test('a save between simulation and staging wins over an older follow-up plan',async t=>{
  const {workspace:w,write,reopen}=fixture(t)
  for(const [file,text] of Object.entries(gameFiles(gameBuild(w,prompt,'new').spec)))write(file,text)
  const fresh=reopen(),plan=gameBuild(fresh,'Use 4 levels.','edit')
  const custom=JSON.stringify({...plan.before,title:'Manually updated'})
  await assert.rejects(run(fresh,plan,{after:name=>{if(name==='Playtest')write(design,custom)}}),/changed/i)
  assert.equal(fresh.inspect(design),custom)
  assert.deepEqual(fresh.changes(),[])
})

test('inconclusive renderer responses and late external changes cannot publish the isolated game',async t=>{
  const {workspace:w,write}=fixture(t),plan=gameBuild(w,prompt,'new')
  for(const result of [undefined,{count:0},{...passed,count:1},{...passed,reason:'timeout'}]){
    await assert.rejects(run(w,plan,{preview:width=>width===390?passed:result}),/1040/)
    assert.deepEqual(w.changes(),[])
  }
  await assert.rejects(run(w,plan,{commit:()=>write('game.css','body{}')}),/changed/i)
  assert.equal(w.inspect('game.css'),'body{}')
  assert.deepEqual(w.changes(),[])
})

test('a customized game can compare inputs without executing the edited module in Node',async t=>{
  const {workspace:w}=fixture(t),base=gameBuild(w,prompt,'new')
  for(const [file,text] of Object.entries(gameFiles(base.spec)))w.stage(file,text,true)
  w.stage('platform.js','throw Error("project module must stay in the renderer")\n'+w.inspect('platform.js'))
  const plan=customizedGame(w),prior=w.changes()
  assert.equal(plan.action,'compare')
  for(const [code,expected] of [[0,/matched the original/],[2,/movement differed/i],[9,/couldn.t compare/i],[99999999,/couldn.t compare/i]]){
    const answer=await makeGame({workspace:w,plan,signal:AbortSignal.timeout(6000),
      tool:(_name,_detail,run)=>run(),
      tryPage:async(files,steps,signal,options)=>{
        if(options.probe==='game-audit'){
          const src=Object.values(options.preview.bundles)[0].code
          assert.match(src,/project module must stay in the renderer/)
          return {count:0,code}
        }
        return passed
      }})
    assert.match(answer,expected)
    assert.deepEqual(w.changes(),prior)
  }
  w.stage('game.js','startSomethingElse()')
  assert.equal(customizedGame(w),undefined)
})
