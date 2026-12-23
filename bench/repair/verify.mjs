import {app,protocol,session} from 'electron'
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync,mkdirSync,realpathSync,lstatSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,dirname,basename} from 'node:path'
import {pathToFileURL} from 'node:url'

const {dir,root,agent}=JSON.parse(process.env.VELA_REPLAY)
assert.ok(dirname(realpathSync.native(dir))===realpathSync.native(tmpdir()) &&
  /^vela-repair-\w{6}$/.test(basename(dir)) && lstatSync(dir).isDirectory() && !readdirSync(dir).length)
app.setPath('userData',dir)
app.setPath('sessionData',dir)
app.disableHardwareAcceleration()
for(const flag of ['disable-gpu','disable-background-networking','disable-component-update'])app.commandLine.appendSwitch(flag)
app.on('window-all-closed',()=>{})
protocol.registerSchemesAsPrivileged([{scheme:'vela',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])

const load=path=>import(pathToFileURL(join(root,path)).href)
const sha=value=>createHash('sha256').update(value).digest('hex')
const html='index.html'
// Independent reference hash for the one formerly rejected response.
const updated={'R15-06':'f0fe6ac4b75070c1d5f576aceaab37943df01af576617aa1b284bd8cc73fceb7'}
function read(name,digest){
  const rows=JSON.parse(readFileSync(new URL(name,import.meta.url)))
  assert.equal(sha(JSON.stringify(rows)),digest)
  assert.equal(rows.length,8)
  return rows
}
function originalEdit(files,record){
  let source=files[html]
  if(record.edited){
    const {edits}=JSON.parse(record.text.replace(/^\x60{3}json\n([^\r]*)\n\x60{3}$/, '$1'))
    assert.equal(edits.length,1)
    const {path,find,replace}=edits[0]
    assert.equal(path,html)
    assert.equal(source.split(find).length,2)
    source=source.replace(find,()=>replace)
  }
  assert.equal(sha(source),record.sha256)
  return {[html]:source}
}
async function replay({task,files,prompt},text,tryPage){
  const {Workspace}=await load('server/workspace.mjs')
  const {check}=await load('server/checks.mjs')
  const {runAgent}=await load('server/agent.mjs')
  const folder=join(dir,task)
  mkdirSync(folder)
  const workspace=new Workspace(folder)
  workspace.stage(html,files[html])
  let calls=0
  await runAgent({workspace,check,tryPage,prompt:'Fix this check on the current page.\n'+prompt,
    model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',mode:'auto',contextSize:40960,signal:AbortSignal.timeout(35000),
    emit:()=>{},infer:async()=>{assert.equal(++calls,1);return {text,stats:{stop:'stop'}}}})
  assert.equal(calls,1)
  assert.deepEqual(readdirSync(folder),[])
  const result=Object.fromEntries(workspace.changes().map(c=>[c.path,c.after]))
  assert.deepEqual(Object.keys(result),[html])
  return result
}
async function main(){
  await app.whenReady()
  session.defaultSession.webRequest.onBeforeRequest((_,cb)=>cb({cancel:true}))
  const {tryPage}=await load('desktop/try-page.mjs')
  const {requestedJourney}=await load('server/journey.mjs')
  const fixtures=read('cases.json','c52d0f5f8edcf665093c30bc806663528b651c560cf9158fc9d5e9cd65b0bc28')
  const evidence=read('evidence.json','ce3d6f13342d1ca994a2f1aacb8f6a35f906c9cdfb19143ad70c00deb6342d3f')
  const rows=[]
  for(const [i,fixture] of fixtures.entries()){
    const {task,prompt,files:start,steps}=fixture
    const record=evidence[i],promptHash=sha(prompt)
    assert.equal(record.task,task)
    assert.equal(record.promptHash,promptHash)
    const visible=requestedJourney(prompt)
    assert.ok(visible?.length>=2 && visible.at(-1).op==='visible')
    const original=originalEdit(start,record)
    const files=agent?await replay(fixture,record.text,tryPage):original
    const changed=files[html]!==original[html]
    if(agent)assert.equal(sha(files[html]),updated[task]??record.sha256,task+' unexpected replay edit')
    const results=[]
    for(const width of [390,1040]){
      async function trial(project,plan,expected){
        const result=await tryPage(project,plan,undefined,{width,timeoutMs:10000})
        assert.ok(result,task+' missing browser result')
        if(expected!==undefined)assert.deepEqual(result,expected===plan.length?{count:expected}:{count:expected,reason:'not-visible'},task+' at '+width)
        return result
      }
      await trial(start,visible,visible.length-1)
      await trial(start,steps,record.before)
      const check=await trial(files,visible,agent||record.edited?visible.length:visible.length-1)
      const hidden=await trial(files,steps,agent?steps.length:record.after)
      results.push({width,check,hidden})
    }
    const passed=results.every(r=>r.check.count===visible.length && r.hidden.count===steps.length)
    console.log(task,passed?'passed':'failed',changed?'(changed from archive)':'')
    rows.push({task,promptHash,files,passed,changed,results})
  }
  const passed=rows.filter(r=>r.passed).length
  assert.equal(passed,agent?8:7)
  console.log(agent?'Current agent, recorded replies':'Archived edits','| Baseline 0/8 | After '+passed+'/8')
  writeFileSync(join(dir,'result.json'),JSON.stringify({rows},null,2)+'\n',{flag:'wx'})
}
main().then(()=>app.exit(0),err=>{console.error(err);app.exit(1)})
