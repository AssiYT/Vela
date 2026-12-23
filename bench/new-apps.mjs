// Offline comparison on the same staged sources. No project code is executed.
import {check} from '../server/checks.mjs'
import {newAppCheck} from '../server/new-app-check.mjs'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'

const cases=[]
for(const ext of ['jsx','tsx'])for(const folder of ['','src/']){
  const entry=folder+'App.'+ext
  const app='export default function App(){return <h1>Hi</h1>}'
  cases.push([{[entry]:app.replace('default ','')},{[entry]:app}])
  for(const [mod,expr] of [['lucide-react','Search'],['zod','z'],['three','Scene']]){
    const source="import {"+expr+"} from '"+mod+"';export default function App(){return <div>{typeof "+expr+"}</div>}"
    for(const broken of [source.replace(mod,mod+'-absent'),source.replace('{'+expr+'}', '{Unknown as '+expr+'}')])
      cases.push([{[entry]:broken},{[entry]:source}])
  }
}
for(const ext of ['js','ts','jsx','tsx','mjs']){
  const name='main.'+ext
  const html='<script type="module" src="./'+name+'"></script>'
  const row=src=>({'index.html':html,[name]:src})
  const src="import dayjs from 'dayjs';document.title=dayjs().format('YYYY')"
  cases.push([row(src.replace('from \'dayjs\'',"from 'dayjs-absent'")),row(src)])
  cases.push([{...row(src),'index.html':html.replace('main','missing')},row(src)])
  cases.push([{...row("import {start} from './timer.js';start()"),'timer.js':'export function stop(){}'},
    {...row("import {start} from './timer.js';start()"),'timer.js':'export function start(){}'}])
}
const scores={pairs:cases.length,staticCaught:0,combinedCaught:0,staticFalseAlarms:0,combinedFalseAlarms:0}
const latencies=[]
for(const pair of cases)for(const [ok,files] of pair.entries()){
  const draft=Object.entries(files).map(([path,after])=>({path,after,before:null}))
  const workspace={changes:()=>draft,list:()=>Object.keys(files),has:path=>Object.hasOwn(files,path),inspect:path=>files[path],read:path=>files[path]}
  const syntax=await check(workspace)
  const start=performance.now()
  const checkDraft=newAppCheck(draft,'Build a local web app')
  assert.ok(checkDraft)
  const result=await checkDraft()
  latencies.push(performance.now()-start)
  assert.ok(!result.unchecked)
  if(!syntax.ok)scores[ok?'staticFalseAlarms':'staticCaught']++
  if(!syntax.ok||!result.ok)scores[ok?'combinedFalseAlarms':'combinedCaught']++
}
latencies.sort((a,b)=>a-b)
console.log({...scores,medianExtraMs:+latencies[Math.floor(latencies.length/2)].toFixed(1),p95ExtraMs:+latencies[Math.floor(latencies.length*.95)].toFixed(1)})
assert.equal(scores.combinedCaught,cases.length)
assert.equal(scores.combinedFalseAlarms,0)
