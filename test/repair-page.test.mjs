import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Workspace} from '../server/workspace.mjs'
import {check} from '../server/checks.mjs'
import {runAgent} from '../server/agent.mjs'
import {previousCheck} from '../server/page-qa.mjs'
import {requestedFix} from '../server/journey.mjs'

const prompt='Fix this check on the current page.\nTry: click "More" → see "Total 1"'
const wrong='const next=n=>n'
const fix={edits:[{path:'app.js',find:'=>n',replace:'=>n+1'}],summary:'promises perfect results'}
const pass={count:2},fail={count:1,reason:'not-visible'}

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'vela-try-fix-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  const workspace=new Workspace(dir)
  const put=(name,body)=>writeFileSync(join(dir,name),body)
  put('app.js',wrong)
  put('unused.js','// other code must not enter the prompt')
  put('theme.css','button {color:red}')
  put('index.html','<link rel="stylesheet" href="./theme.css?v=2"><button>More</button><output>Total 0</output><script src="/app.js#source"></script>')
  workspace.stage('ideas.txt','Earlier notes')
  const messages=[],events=[],runs=[]
  const controller=new AbortController()
  const run=({results=[fail,pass,pass,pass],response=fix,raw,onInfer,onTry,...extra}={})=>runAgent({
    workspace,mode:'auto',model:'fixture.gguf',prompt,web:'on',check,signal:controller.signal,
    history:[{role:'user',content:'other discussion'}],memory:[{text:'PRIVATE NOTE'}],emit:e=>events.push(e),
    infer:async(_model,input)=>{
      messages.push(input)
      onInfer?.()
      return {text:raw??JSON.stringify(response),stats:{stop:'stop',output:10}}
    },
    tryPage:async(files,steps,signal,{width})=>{
      runs.push({files,steps,width})
      onTry?.(runs.length)
      return results.shift()
    },...extra})
  return {workspace,controller,put,messages,events,runs,run,dir}
}

test('reproduce first, fix on a copy, then verify the same steps at both widths without applying',async t=>{
  const {workspace,messages,events,runs,run,dir}=fixture(t)
  const answer=await run()
  assert.match(answer,/Staged a repair in app\.js\. Passed 2 steps/)
  assert.equal(messages.length,1)
  assert.equal(messages[0].length,2)
  const body=messages[0][1].content
  assert.match(body,/Step 2 at 390 px failed/)
  assert.match(body,/const next=n=>n/)
  assert.match(body,/button \{color:red\}/)
  assert.doesNotMatch(body,/other code|Earlier notes|PRIVATE NOTE|other discussion/)
  assert.deepEqual(runs.map(r=>r.width),[390,1040,390,1040])
  for(const [i,r] of runs.entries()){
    assert.deepEqual(r.steps,requestedFix(prompt))
    assert.equal(r.files['app.js'],i<2?wrong:wrong+'+1')
  }
  assert.equal(workspace.inspect('app.js'),wrong+'+1')
  assert.equal(readFileSync(join(dir,'app.js'),'utf8'),wrong)
  assert.equal(workspace.inspect('ideas.txt'),'Earlier notes')
  assert.deepEqual(events.filter(e=>e.name==='Try app').map(e=>e.status),['running','error','running','done'])
  assert.deepEqual(events.filter(e=>e.trial).map(e=>e.trial.steps),[[['click','More'],['visible','Total 1']]])
})

test('an explanation can precede one unambiguous fenced edit',async t=>{
  const fence='```json\n'+JSON.stringify(fix)+'\n```'
  const note='The counter values[key] never increments.\n\n'
  const {workspace,run}=fixture(t)
  assert.match(await run({raw:note+fence}),/Staged a repair/)
  assert.equal(workspace.inspect('app.js'),wrong+'+1')
  for(const raw of [note+fence+' trailing prose',note+fence+'\n'+fence,'{"answer":"Cancel"}\n'+fence,
    note+fence.slice(0,-1),note+'```js\nhello\n```\n'+fence]){
    const f=fixture(t)
    assert.match(await f.run({raw}),/unchanged/)
    assert.equal(f.workspace.inspect('app.js'),wrong)
  }
})

test('no repair call for passing, unavailable or unsupported checks',async t=>{
  for(const options of [{results:[pass,pass]},{results:[null,null]},{results:[{count:1,reason:'untrusted page text'},pass]},
    {mode:'ask'},{mode:'fast'},{model:'api:test'},{tryPage:undefined},{prompt:prompt.replace('Total 1','password')}]){
    const {workspace,messages,run}=fixture(t)
    const previous=workspace.changes()
    const answer=await run(options)
    assert.doesNotMatch(answer,/untrusted page text/)
    assert.equal(messages.length,0)
    assert.deepEqual(workspace.changes(),previous)
  }
})

test('decline unrelated, partial or failing repairs and keep prior manual changes',async t=>{
  for(const options of [{response:{edits:[{path:'unused.js',content:'changed'}]}},
    {response:{edits:[...fix.edits,{path:'new.js',content:'x'}]}},{response:{...fix,more:true}},
    {response:{answer:'Passed everything.'}},{response:{edits:[{path:'app.js',content:'function('}]}},
    {results:[pass,fail,pass,fail]},{results:[fail,pass,pass,null]},{results:[fail,pass,pass,{count:1,reason:'uncaught'}]}]){
    const {workspace,messages,run,events}=fixture(t)
    workspace.stage('app.js',wrong+' // manual')
    const previous=workspace.changes()
    assert.match(await run(options),/unchanged/)
    assert.equal(messages.length,1)
    assert.deepEqual(workspace.changes(),previous)
    assert.equal(events.filter(e=>e.trial).length,0)
  }
})

test('one current, proven walkthrough blocks a regression without entering model input',async t=>{
  const steps=requestedFix(prompt)
  const prior='Try: click "Clear" → see "Total 0"'
  const saved={localCheck:true,prompt:prior,mode:'auto',tools:[{name:'Try app',status:'done',
    trial:{paths:['index.html','app.js','theme.css','unused.js'],steps:[['click','Clear'],['visible','Total 0']]}}]}
  const previous=previousCheck({turns:[saved]},steps)
  assert.ok(previous)
  for(const outcomes of ['regression','pass','already broken']){
    const {workspace,messages,runs,run}=fixture(t)
    const old=outcomes==='already broken'?[fail,pass]:[pass,pass]
    const after=outcomes==='regression'?[pass,fail]:[pass,pass]
    const result=await run({previous,results:[pass,fail,...old,pass,pass,...after]})
    assert.equal(runs.length,outcomes==='already broken'?6:8)
    assert.equal(messages.length,1)
    assert.doesNotMatch(JSON.stringify(messages),/Clear/)
    if(outcomes==='regression'){
      assert.match(result,/earlier check.*1040.*unchanged/)
      assert.equal(workspace.inspect('app.js'),wrong)
    }else{
      assert.equal(workspace.inspect('app.js'),wrong+'+1')
      assert.equal(result.includes('earlier check also passed'),outcomes==='pass')
    }
  }
  for(const change of [{error:true},{localCheck:false},{tools:[]},{prompt:'Try: click "Other" → see "Total 0"'}])
    assert.equal(previousCheck({turns:[{...saved,...change}]},steps),undefined)
  const sameActions=requestedFix(prompt.replace('More','Clear'))
  assert.equal(previousCheck({turns:[saved]},sameActions),undefined)
  assert.equal(previousCheck({turns:[saved,...Array(12).fill({})]},steps),undefined)
})

test('repair checks cancellation and changes to other page inputs before acceptance',async t=>{
  for(const when of ['model','during recheck','stop']){
    const {workspace,run,put,controller}=fixture(t)
    const previous=workspace.changes()
    const change=()=>put('theme.css','button {color:blue}')
    const result=run({onInfer:when==='model'?change:undefined,onTry:n=>{
      if(n===4){
        if(when==='stop')controller.abort()
        else change()
      }
    }})
    if(when==='stop')await assert.rejects(result,/abort/i)
    else assert.match(await result,/changed/)
    assert.deepEqual(workspace.changes(),previous)
  }
})

