import test from 'node:test'
import assert from 'node:assert/strict'
import { scorecard } from '../bench/scorecard.mjs'

function reports(){
 const files={}
 for(const engine of ['tuned','flyx']){
   const depth=engine==='tuned'?5:'adaptive'
   const profile={depth,engine,context:40960}
   let index=0
   for(const [suite,count] of [['small',13],['fair',6],['create',6]]){
     const rows=Array.from({length:count},()=>{
       const id=++index
       const first={...profile,decoded:11,output:11,decodeTime:100,input:600+id,promptHash:id.toString(16).padStart(64,'0')}
       const timings=id===1?[first,{...first,promptHash:engine==='tuned'?'a'.repeat(64):'b'.repeat(64)}]:[first]
       return {task:'Task '+id,passed:id!==25,ms:1000+10*id,calls:timings.length,timings}
     })
     files['v3-'+engine+'-'+suite+'.json']={
       model:'Qwen3.8-27B-UD-Q3_K_XL.gguf',suite,seed:271,contextSize:40960,depths:[depth],
       runs:[{...profile,warm:{...profile},rows}]
     }
   }
 }
 return files
}

test('reads exactly the six v3 files and preserves UI metrics with different repair prompts',()=>{
 const files=reports(), seen=[]
 files['v3-flyx-create.json'].runs[0].rows.reverse()
 const [a,b]=scorecard(file=>{ seen.push(file);return files[file] })
 assert.deepEqual(seen,Object.keys(files))
 assert.equal(a.label,'Tuned CUDA')
 assert.equal(b.label,'FLYX')
 for(const entry of [a,b]){
   assert.deepEqual(entry.items.map(r=>r.count),[13,6,6])
   assert.equal(entry.count,25)
   assert.equal(entry.passed,24)
   assert.equal(entry.calls,26)
   assert.equal(entry.tokens,260)
   assert.equal(entry.tps,100)
   assert.equal(entry.median,1.13)
 }
})

test('rejects a fixed FLYX profile or adaptive tuned profile at every level',()=>{
 for(const [engine,bad] of [['flyx',5],['tuned','adaptive']]){
   for(const change of [
     data=>data.depths[0]=bad,
     data=>data.runs[0].depth=bad,
     data=>data.runs[0].warm.depth=bad,
     data=>data.runs[0].rows[0].timings[1].depth=bad,
     data=>data.runs[0].rows[0].timings[0].engine='stock',
     data=>data.runs[0].rows[0].timings[0].context=24576,
     data=>data.runs[0].rows.pop()
   ]){
     const files=reports()
     change(files['v3-'+engine+'-small.json'])
     assert.throws(()=>scorecard(file=>files[file]))
   }
 }
})

test('requires a unique matching initial prompt fingerprint per task',()=>{
 for(const change of [
   rows=>delete rows[0].timings[0].promptHash,
   rows=>rows[0].timings[0].promptHash='x'.repeat(64),
   rows=>rows[0].timings[0].promptHash='c'.repeat(64),
   rows=>rows[0].timings[0].promptHash=rows[1].timings[0].promptHash,
   rows=>rows[0].timings[0].input++,
   rows=>rows[1].task=rows[0].task,
   rows=>rows[0].task='Other job'
 ]){
   const files=reports()
   change(files['v3-flyx-fair.json'].runs[0].rows)
   assert.throws(()=>scorecard(file=>files[file]))
 }
})

