import {strict as assert} from 'node:assert'
import {execute,fixtureInfo,sources,hash} from './runner.mjs'
import {compare} from './report.mjs'
const mock=({expected})=>async()=>{
 const obj=expected.answer?{answer:expected.answer}:{edits:[{path:expected.path,find:expected.before,replace:expected.after}],summary:'Updated the requested setting.'}
 return {text:JSON.stringify(obj),stats:{engine:'mock',decoded:3,input:3000,cached:0,decodeTime:20,firstMs:15,prefillMs:12,ms:35,stop:'stop'}}
}
const rows=await execute({mock,signal:AbortSignal.timeout(60000)})
assert.equal(rows.length,20)
assert(rows.every(r=>r.passed&&r.exact&&r.timings.length===1),JSON.stringify(rows.filter(r=>!r.passed||!r.exact).map(x=>[x.index,x.reasons,x.summary])))
assert.equal(rows.filter(x=>x.mode==='ask').length,5)
assert.deepEqual(rows.filter(x=>x.mode==='ask').map(x=>x.summary),['52','31','27','52','76'])
const again=await execute({mock,signal:AbortSignal.timeout(60000)})
const shape=rr=>hash(rr.map(r=>[r.timings[0].promptHash,r.draftHash,r.tools,r.summary]))
assert.equal(shape(rows),shape(again))
const corrupt=({expected,index,task})=>async()=>{
 const good=await mock({expected})()
 const x=JSON.parse(good.text)
 if(index===19)x.answer='58'
 if(index===4)x.answer='72'
 if(index===6)x.edits.push({path:'src/ui/preferences.json',find:'"showHints": false',replace:'"showHints": true'})
 if(index===11)x.edits[0].replace+=", \"undoDepth\": 96"
 return {...good,text:JSON.stringify(x)}
}
const broken=await execute({mock:corrupt,signal:AbortSignal.timeout(60000)})
for(const i of [4,6,11,19])assert(!broken[i].passed,'A stale, collateral or duplicate-key edit passed at turn '+i)
const pair=[{manifest:{seed:733},mode:'98304+eos',warm:{hash:'same'},rows},
 {manifest:{seed:733},mode:'98304+spare',warm:{hash:'same'},rows:again}]
const summary=compare(pair)
assert(summary.eligible)
assert.equal(summary.groups.oneOff.control.turns,7)
assert.equal(new Set(rows.slice(13,19).map(r=>r.timings[0].inputBytes)).size,6)
assert.equal(summary.groups.all.control.tokenRate,100)
assert.equal(summary.groups.repeat.control.turns,6)
const bad=structuredClone(pair)
bad[1].rows[2].timings[0].hash='different'
assert(!compare(bad).eligible)
bad[1].manifest.seed=9
assert.throws(()=>compare(bad))
console.log('Offline protocol checks passed in',rows.length,'turns over',fixtureInfo().length,'projects. Transcript',shape(rows))
