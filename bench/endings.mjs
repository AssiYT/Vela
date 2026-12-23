// Compare paired reply logs. Ignore text after hashing. Count only decode
// steps following the first token. Never infer speed from drafted tokens.
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const sum=(xs,f)=>xs.reduce((a,x)=>a+f(x),0)
const round=x=>Math.round(x*100)/100
const median=xs=>{const x=xs.slice().sort((a,b)=>a-b),mid=(x.length-1)/2;return round((x[Math.floor(mid)]+x[Math.ceil(mid)])/2)}
export function metrics(calls){
  const decode=sum(calls,c=>c.decodeTime),steps=sum(calls,c=>c.decoded-1)
  return {calls:calls.length,tokens:steps+calls.length,elapsedMs:sum(calls,c=>c.ms),firstMs:sum(calls,c=>c.firstMs),
    decodeMs:round(decode),decodePerSecond:decode?round(1000*steps/decode):null}
}
function rows(data) {
  const {runs}=data
  if(!runs)return data.rows.map(c=>({id:c.kind,seed:c.seed,...c}))
  assert.equal(runs.length,1)
  return runs[0].rows.flatMap(r=>r.timings.map((c,i)=>({id:r.task+'#'+i,passed:r.passed,seed:data.seed,...c})))
}
export function compare(left,right){
  const a=left.flatMap(rows),b=right.flatMap(rows)
  assert.ok(a.length>0&&a.length===b.length,'Unmatched reply counts')
  const mismatch=[]
  for(const [i,x] of a.entries()){
    const y=b[i]
    for(const k of ['id','seed','promptHash','max','context','engine','depth'])assert.equal(x[k],y[k],'Unmatched '+k+' in '+x.id)
    for(const c of [x,y]){
      assert.match(c.promptHash,/^[a-f0-9]{64}$/)
      assert.match(c.hash,/^[a-f0-9]{64}$/)
      assert.ok(Number.isInteger(c.decoded)&&c.decoded===c.output&&c.decoded>=1)
      assert.ok(c.ms>0&&c.firstMs>=0&&c.decodeTime>=0&&c.decodeTime<=c.ms+1)
      assert.ok(['length','stop'].includes(c.stop))
    }
    if(['hash','decoded','passed','stop'].some(k=>x[k]!==y[k]))mismatch.push(i)
  }
  const control=metrics(a),trial=metrics(b)
  return {matched:a.length-mismatch.length,mismatch,control,trial,medianSavedMs:median(a.map((x,i)=>x.ms-b[i].ms)),
    elapsedReductionPercent:round(100*(1-trial.elapsedMs/control.elapsedMs))}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const files=process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8')))
  assert.ok(files.length&&files.length%2===0,'Supply control logs, then paired trial logs in the same order.')
  const r=compare(files.slice(0,files.length/2),files.slice(files.length/2))
  console.log(JSON.stringify(r))
  if(r.mismatch.length)process.exitCode=1
}
