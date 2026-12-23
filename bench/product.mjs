// Isolated end-to-end trials with the local 27B checkpoint. --web also contacts public documentation.
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {EventEmitter} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {transform} from 'esbuild'
import {examplesFor} from '../server/probes.mjs'
if(process.platform==='win32'&&/"(?:llama-server|flyx-standalone)\.exe"/i.test(execFileSync('tasklist.exe',['/fo','csv','/nh'],{encoding:'utf8',windowsHide:true})))throw Error('GPU already in use')
const dir=fs.mkdtempSync(join(tmpdir(),'vela-qa-index-'))
process.env.VELA_DATA=dir
process.env.VELA_PROJECTS=join(dir,'projects')
process.env.VELA_EMBEDDED='1'
const root=join(dir,'projects','Atlas')
fs.mkdirSync(root,{recursive:true})
const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
const output=process.argv[2]||'integration.json'
const report={model,tests:[]}
const state=()=>fs.writeFileSync(output,JSON.stringify(report,null,2))
let api=await import('../server/index.mjs?first')
try {
  for(let i=0;i<2400;i++)fs.writeFileSync(join(root,'module-'+String(i).padStart(4,'0')+'.ts'),'export const schedule'+i+' = { window: '+i+', release: false }\n')
  const target='zz-last-module.ts'
  const original='export function calculateAuroraDelay(minutes: number) {\n  return minutes * 60\n}\n'
  fs.writeFileSync(join(root,target),original)
  let s=await api.action('open',{root})
  report.listed=s.files.length
  report.targetInOrdinaryList=s.files.includes(target)
  const id=s.id
  await api.action('memory',{id,command:'note',pinned:true,text:'The Aurora system uses a hard upper limit of 47 seconds for all computed delays. Do not change the unit conversion.'})
  let index
  for(let i=0;i<150;i++){
    index=(await api.action('memories',{id})).index
    if(!index.busy&&index.files>0)break
    await wait(100)
  }
  report.indexed=index.files
  await api.shutdown()
  api=await import('../server/index.mjs?second')
  s=await api.action('state',{})
  report.savedNotes=(await api.action('memories',{id})).count
  async function run(prompt,mode='auto',web='auto'){
    const events=[]
    const res=Object.assign(new EventEmitter(),{writeHead(){},write(data){events.push(JSON.parse(data))},end(){this.writableEnded=true;this.emit('close')}})
    await api.action('run',{id:s.id,revision:s.revision,prompt,mode,model,web,engine:process.argv.includes('--flyx')?'flyx':'tuned'},res)
    s=events.at(-1).state
    const turn=s.threads[0].turns.at(-1)
    report.tests.push({prompt,mode,web,route:turn.route,tools:turn.tools,stats:turn.stats,elapsed:turn.elapsed,answer:turn.answer})
    state()
    console.log(turn.elapsed,turn.tools.map(t=>t.name+'/'+t.status).join(','),turn.answer.slice(0,240))
  }
  await run('In calculateAuroraDelay, apply our saved project limit to the result. Keep the existing function name and signature.')
  report.changes=s.changes
  report.originalIntact=fs.readFileSync(join(root,target),'utf8')===original
  report.correctFile=s.changes.length===1&&s.changes[0].path===target
  if(report.correctFile){
    const file='delay.js',compile=async text=>(await transform(text,{loader:'ts',format:'esm'})).code
    const cases=[[0,0],[.5,30],[47/60,47],[1,47],[90,47]].map(([arg,n])=>[file,'calculateAuroraDelay',[arg],n])
    report.behavior=await examplesFor(new Map([[file,await compile(s.changes[0].after)]]),new Map([[file,await compile(original)]]),cases)
  }
  report.pass=!!(report.correctFile&&report.originalIntact&&report.behavior?.ok&&report.behavior.detail.includes('5 model examples passed'))
  console.log('Persistent project constraints:',report.pass,report.behavior)
  state()
  await run('explain physics in 100 words')
  const general=report.tests.at(-1)
  report.conversation={noTools:general.tools.length===0,words:general.stats.at(-1)?.words,draftKept:s.changes.length===report.changes.length&&JSON.stringify(s.changes)===JSON.stringify(report.changes)}
  state()
  if(process.argv.includes('--web')){
    s=await api.action('new',{name:'Reference'})
    await run('Check https://nodejs.org/api/synopsis.html and tell me what the sample server does. Include a link to the page.','ask','auto')
    await run('React useEffect cleanup official documentation. When is cleanup called? Cite the official source.','ask','on')
  }
  if(!report.pass)process.exitCode=1
} finally {
  await api.shutdown()
  if(dir.startsWith(join(tmpdir(),'vela-qa-index-')))fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})
}

