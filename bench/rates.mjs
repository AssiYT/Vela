import {readFileSync} from 'node:fs'
for(const file of process.argv.slice(2)){
 const data=JSON.parse(readFileSync(file,'utf8'))
 for(const run of data.runs||[data]){
  const sum=(xs,f)=>xs.reduce((a,x)=>a+f(x),0)
  const rows=run.rows
  const calls=rows.flatMap(r=>r.timings)
  const ms=sum(calls,c=>c.decodeTime??c.decodeMs),n=sum(calls,c=>Math.max(0,(c.decoded??c.output)-1))
  console.log(file,run.depth??data.profile?.depth,rows.length,'rows',rows.filter(r=>r.passed).length,'pass',calls.length,'calls',n,'decoded',(n*1000/ms).toFixed(2),'tok/s',Math.round(sum(rows,r=>r.ms)/rows.length),'ms avg',rows[0].words??'',calls[0]?.tps,'initial')
 }
}
