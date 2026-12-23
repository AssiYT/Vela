import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newAppCheck} from '../server/new-app-check.mjs'
import {runAgent} from '../server/agent.mjs'
import {check} from '../server/checks.mjs'
const edits=files=>Object.entries(files).map(([path,after])=>({path,after,before:null}))
const app='export function App(){return <b>Ok</b>}'
const html='<script type="module" src="./main.js"></script>'

test('compile only new local module and component graphs',async()=>{
  for(const [files,problem] of [
    [{'App.jsx':app},/default/],
    [{'App.tsx':"import {Moon} from 'missing/icons';export default ()=> <Moon/>"},/missing\/icons/],
    [{'index.html':html,'main.js':"import {go} from './go.js';go()",'go.js':'export const start=()=>{}'},/matching export/],
    [{'index.html':html,'main.js':"import './missing.js'"},/missing/]
  ]){
    const failure=await newAppCheck(edits(files),'Make an app')()
    assert.equal(failure.ok,false)
    assert.match(failure.detail,problem)
  }
  const good=await newAppCheck(edits({'index.html':html,'main.js':"import dayjs from 'dayjs';throw Error(dayjs().format())"}),'Build a calendar')()
  assert.equal(good.checked,1)
  assert.ok(good.ok)
})

test('external projects, existing code and ordinary scripts keep their build choices',async()=>{
  const files=edits({'App.jsx':app})
  for(const prompt of ['Build my Vite project','Make a React Native app','Use npm packages'])assert.equal(newAppCheck(files,prompt),undefined)
  for(const rows of [[{...files[0],before:'old'}],edits({'index.html':'<script>console.log(1)</script>'}),[...files,...edits({'package.json':'{}'})]])
    assert.equal(newAppCheck(rows,'Build an app'),undefined)
  await assert.rejects(newAppCheck(files,'Build an app',AbortSignal.abort()),{name:'AbortError'})
})

test('the agent uses an existing repair slot on an unbuildable React draft',async()=>{
  const files={},events=[]
  const w={list:()=>Object.keys(files),read:p=>files[p],changes:()=>edits(files),
    stageBatch:rows=>{for(const r of rows)files[r.path]=r.content}}
  let calls=0
  const answer=await runAgent({workspace:w,prompt:'Build a React web app.',model:'test',check,emit:e=>events.push(e),
    infer:async(_model,messages)=>{
      const first=++calls===1
      if(!first){
        assert.equal(calls,2)
        assert.match(messages.at(-1).content,/No matching export/)
      }
      const edit=first?{path:'App.jsx',content:app}:{path:'App.jsx',find:'export function App',replace:'export default function App'}
      return {text:JSON.stringify({edits:[edit],summary:first?'Ready.':'Fixed.'})}
    }})
  assert.equal(calls,2)
  assert.match(files['App.jsx'],/export default/)
  assert.doesNotMatch(answer,/need attention/)
  assert.deepEqual(events.filter(e=>e.name==='Build preview').map(e=>e.status),['running','error','running','done'])
})
