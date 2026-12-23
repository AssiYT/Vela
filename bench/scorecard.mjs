import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'
const sum=(items,f)=>items.reduce((acc,row)=>acc+f(row),0)
const entries=[
  ['Tuned CUDA','tuned',5],
  ['FLYX','flyx','adaptive']
]
const suites=[['small','Project edits',13],['fair','Interface edits',6],['create','New code',6]]
function stats(rows){
 const calls=rows.flatMap(r=>r.timings)
 const tokens=sum(calls,c=>c.decoded-1),ms=sum(calls,c=>c.decodeTime)
 assert.ok(ms>0,'Missing decode duration')
 const t=rows.map(r=>r.ms).sort((a,b)=>a-b)
 const median=(t[Math.floor((t.length-1)/2)]+t[Math.floor(t.length/2)])/2
 return {passed:rows.filter(r=>r.passed).length,count:rows.length,tps:Number((1000*tokens/ms).toFixed(1)),median:Number((median/1000).toFixed(2)),tokens,decodeMs:Number(ms.toFixed(3)),calls:calls.length}
}

export function scorecard(read=file=>JSON.parse(readFileSync(new URL('../docs/'+file,import.meta.url)))) {
 let baseline
 return entries.map(([label,engine,depth])=>{
   const prompts=new Map(), hashes=new Set()
   const groups=suites.map(([suite,,count])=>{
     const file='v3-'+engine+'-'+suite+'.json'
     const data=read(file)
     assert.equal(data.model,'Qwen3.8-27B-UD-Q3_K_XL.gguf',file)
     assert.equal(data.seed,271,file)
     assert.equal(data.suite,suite,file)
     assert.equal(data.contextSize,40960,file)
     assert.deepEqual(data.depths,[depth],file)
     assert.equal(data.runs.length,1,file)
     const run=data.runs[0]
     assert.equal(run.depth,depth,file)
     assert.equal(run.rows.length,count,file)
     function profile(c) {
       assert.equal(c.engine,engine,file)
       assert.equal(c.depth,depth,file)
       assert.equal(c.context,40960,file)
     }
     profile(run.warm)
     for(const row of run.rows){
       const id=file+' / '+row.task
       assert.ok(typeof row.task==='string' && row.task && !prompts.has(row.task),'Missing or duplicate task '+id)
       assert.ok(typeof row.passed==='boolean' && Number.isFinite(row.ms) && row.ms>=0,id)
       assert.ok(row.timings.length>0 && row.calls===row.timings.length,id)
       for(const c of row.timings){
         profile(c)
         assert.ok(Number.isSafeInteger(c.decoded)&&c.decoded>0&&c.decoded===c.output,id)
         assert.ok(Number.isFinite(c.decodeTime)&&c.decodeTime>=0&&(c.decodeTime>0||c.decoded===1),id)
       }
       // Only the first input must match. Follow-up prompts include each engine's own output.
       const {promptHash,input}=row.timings[0]
       assert.match(promptHash,/^[a-f0-9]{64}$/,id+' missing first prompt hash')
       assert.ok(!hashes.has(promptHash),'Duplicate first prompt hash '+id)
       assert.ok(Number.isSafeInteger(input)&&input>0,id)
       hashes.add(promptHash)
       prompts.set(row.task,{suite,promptHash,input})
       if(baseline)assert.deepEqual(prompts.get(row.task),baseline.get(row.task),'Mismatched first prompt '+id)
     }
     return run.rows
   })
   baseline??=prompts
   return {label,...stats(groups.flat()),items:groups.map((g,i)=>({name:suites[i][1],...stats(g)}))}
 })
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 const output=scorecard()
 if(process.argv.includes('--write'))writeFileSync(new URL('../ui/results.json',import.meta.url),JSON.stringify(output,null,2)+'\n')
 for(const {items,...row} of output)console.log(row)
}
