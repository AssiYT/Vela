// Produce drafts in blank projects. Only prompts (never steps) reach Vela.
// node bench/apps-run.mjs out.json [seed] [--resume] [--more | --holdout]
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { parseArgs, promisify } from 'node:util'
import { strict as assert } from 'node:assert'
import { apps as original } from './apps.mjs'
import { apps as additional } from './apps-more.mjs'
import { apps as holdout } from './apps-holdout.mjs'
import { Workspace } from '../server/workspace.mjs'
import { runAgent } from '../server/agent.mjs'
import { check } from '../server/checks.mjs'
import { repeatPageCheck } from '../server/page-qa.mjs'
import { infer, selectEngine, unload } from '../server/runtime.mjs'

const {positionals,values}=parseArgs({allowPositionals:true,options:{resume:{type:'boolean'},more:{type:'boolean'},holdout:{type:'boolean'}}})
assert.ok(positionals.length<=2,'Expected an output path and optional seed')
const [out,seedText='42']=positionals
assert.ok(!(values.more&&values.holdout),'Choose one app set.')
const apps=values.holdout?holdout:values.more?additional:original
const model='Qwen3.8-27B-UD-Q3_K_XL.gguf',seed=Number(seedText),contextSize=40960
assert.ok(out && Number.isSafeInteger(seed),'Supply an output path and optional integer seed')
const hash=value=>createHash('sha256').update(value).digest('hex')
const other=async()=>process.platform==='win32'?((await promisify(execFile)('tasklist.exe',['/fo','csv','/nh'],{windowsHide:true})).stdout.match(/"(?:llama-server|flyx-standalone)\.exe"/gi)||[]).length:0
const prior=values.resume
const tryPage=process.versions.electron?(await import('../desktop/try-page.mjs')).tryPage:undefined
if(tryPage)assert.ok(existsSync(new URL('../public/try-page.js',import.meta.url)),'Build the preview before testing.')
const report=prior?JSON.parse(readFileSync(out,'utf8')):{model,seed,contextSize,preview:!!tryPage,rows:[]}
if(!prior&&existsSync(out))throw Error('Use a new report path or explicitly resume.')
if(prior){
  assert.equal(!!report.preview,!!tryPage,'Cannot mix first drafts and desktop tests.')
  assert.deepEqual([report.model,report.seed,report.contextSize],[model,seed,contextSize])
  assert.ok(report.rows.length<=apps.length&&report.rows.every((r,i)=>r.task===apps[i].task&&r.promptHash===hash(apps[i].prompt)),'The report does not match the selected suite. Check --more.')
}
assert.ok(!await other(),'Another model is active')
process.env.VELA_MTP='1'
selectEngine('flyx')
const ctrl=new AbortController()
const guard=setInterval(async()=>{if(await other()>1)ctrl.abort()},2000)
try{
  const warm=await infer(model,[{role:'user',content:'Reply with the word ready.'}],{max:10,signal:ctrl.signal,contextSize})
  assert.equal(warm.stats.engine,'flyx')
  for(const {task,prompt} of apps.slice(report.rows.length)){
    const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(240000)])
    const root=mkdtempSync(join(tmpdir(),'vela-blank-'))
    try{
      const workspace=new Workspace(root), calls=[],tools=[],previews=[]
      const start=performance.now()
      const answer=await runAgent({workspace,model,prompt,mode:'auto',web:'off',contextSize,signal,check,
        tryPage:tryPage&& (async(files,steps,signal,options)=>{
          const start=performance.now()
          const result=await tryPage(files,steps,signal,options)
          previews.push({ms:Math.round(performance.now()-start),required:steps.length,count:result?.count??null,
            reason:result===null?'unavailable':result?.reason??null})
          return result
        }),
        emit(event){if(event.type==='tool'&&event.status!=='running')tools.push(event)},
        async infer(name,messages,opts){
          const result=await infer(name,messages,{...opts,contextSize,seed})
          assert.equal(result.stats.engine,'flyx')
          calls.push({...result.stats,promptHash:hash(JSON.stringify(messages)),outputHash:hash(result.text)})
          return result
        }})
      const ms=Math.round(performance.now()-start)
      signal.throwIfAborted()
      assert.deepEqual(readdirSync(root),[])
      const files=Object.fromEntries(workspace.changes().map(c=>[c.path,c.after]))
      const status=await check(workspace)
      const proof=tools.findLast(t=>t.name==='Try app'&&t.trial)
      if(proof){
        const project=JSON.parse(JSON.stringify({threads:[{id:'one',turns:[{prompt,tools}]}]}))
        const before=JSON.stringify(workspace.changes())
        const start=performance.now()
        const repeat=await repeatPageCheck(project,workspace,{thread:'one',tool:proof.id,revision:0},tryPage,signal)
        assert.equal(JSON.stringify(workspace.changes()),before)
        assert.deepEqual(readdirSync(root),[])
        previews.push({repeat,ms:Math.round(performance.now()-start)})
      }
      report.rows.push({task,promptHash:hash(prompt),files,answer,tools,ms,calls,status,previews})
      writeFileSync(out,JSON.stringify(report,null,2))
      console.log(task,ms,status.ok,Object.keys(files),calls.map(c=>c.stop))
    }finally{rmSync(root,{recursive:true,force:true,maxRetries:4})}
  }
}finally{clearInterval(guard);await unload()}
