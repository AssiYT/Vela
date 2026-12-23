// Measure what reaches the first inference call. This is a retrieval benchmark.
// No submitted code runs. No model or disk scan is needed.
import {strict as assert} from 'node:assert'
import {runAgent} from '../server/agent.mjs'
const files=new Map()
const catalog=Array.from({length:2000},(_,i)=>{
 const file='client/wrong'+i+'/view.ts'
 files.set(file,'export const other'+i+' = '+(i+32))
 return file
})
const workspace={list:()=>catalog,changes:()=>[],has:p=>files.has(p),indexStamp:p=>files.has(p)?'exists':null,
 read:p=>{assert.ok(files.has(p),p);return files.get(p)},search:()=>[]}
const bars=[5,14,30]
function shape(style,n,k){
 const name='modules/app'+style+'-'+n+'-'+k
 const file=name+'/view.ts'
 const folder=name+'/engine/'
 const mid=folder+'index.ts'
 const spec='./engine'
 const leaf=folder+'module'+k+'.ts'
 for(let i=0;i<n;i++)files.set(folder+'module'+i+'.ts','export const compute=(v:number)=>v+'+(i+100))
 const body=Array.from({length:n},(_,i)=>"export { compute as fn"+i+" } from './module"+i+".js'").join('\n')
 files.set(mid,body)
 files.set(name+'/other.ts','export const earlier=1')
 const named='fn'+k
 const bind="import { "+named+" as handler } from '"+spec+"'\n"
 let entry=bind+'export const runTask=(v:number)=>handler(v)\n'
 if(style===1)entry="import * as fx from './engine'\nexport function runTask(v:number){return fx."+named+"(v)}"
 if(style===2)entry+="import { earlier } from './other'\nexport const showStats=()=>earlier"
 if(style===3)entry="export { "+named+" as runTask } from './engine/index.js'"
 if(style===4){
  entry="import handler from './engine'\nexport function runTask(v:number){return handler(v)}"
  files.set(mid,body.replace(' as '+named+' }',' as default }'))
 }
 if(style===5)entry+= "import { fn"+((k+1)%n)+" as also } from './engine'\nexport const combine=(v:number)=>also(v)+handler(v)"
 if(style===6)entry+="import { earlier } from './other'\nexport const combine=()=>runTask(earlier)"
 if(style===7)entry="import * as fx from './engine'\nexport const runTask=(k:keyof typeof fx,v:number)=>fx[k](v)"
 if(style===8)entry="const words=\"import { "+named+" } from './engine'\"\nexport const runTask=()=>words"
 if(style===9)entry="import { "+named+" as handler } from './engine'\nexport const runTask=(v:number)=>handler(v);\n"+'//'.padEnd(65536,'-')
 files.set(file,entry)
 const expect=style<5
 const prompt=style===2?'Why does runTask in '+file+' return the wrong number?':
  style===5||style===6?'Trace combine in '+file+'.':'Find the cause of the wrong value in '+file+'.'
 return {file,mid,leaf,prompt,expect}
}
const trials=[]
for(let style=0;style<10;style++)for(const n of bars)for(const k of [0,Math.floor(n/2),n-1]){
 const {file,mid,leaf,prompt,expect}=shape(style,n,k)
 let first
 const reads=[]
 const start=performance.now()
 await runAgent({workspace,model:'local',prompt,mode:'auto',contextSize:40960,web:'off',
   infer:async(_model,input)=>{first??=input[1].content;return {text:'{"answer":"ok"}',stats:{output:6}}},
   emit:e=>{if(e.type==='tool'&&e.name==='Read'&&e.status==='done')reads.push(e.detail)}
 })
 const ms=+(performance.now()-start).toFixed(2)
 const inPrompt=f=>first.includes('File '+f+':\n'+files.get(f))
 assert.ok(reads.length<=8)
 const chosen=reads.filter(r=>/\/module\d+\.ts$/.test(r))
 const found=inPrompt(file)&&inPrompt(mid)&&inPrompt(leaf)&&chosen.length===1
 trials.push({style,n,k,expect,found,chosen:chosen.length,ms})
}
const yes=trials.filter(t=>t.expect),no=trials.filter(t=>!t.expect)
const times=trials.map(t=>t.ms).sort((a,b)=>a-b)
console.log({unique:yes.filter(t=>t.found).length,requests:yes.length,
 rejected:no.filter(t=>t.chosen===0).length,ambiguousOrUnsupported:no.length,
 medianMs:times[45],p95Ms:times[85],maxMs:times.at(-1)})
const misses=trials.filter(t=>t.expect?!t.found:t.chosen)
if(misses.length)console.log('Affected styles',Array.from(new Set(misses.map(t=>t.style))))

