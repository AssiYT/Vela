// The first output token comes from prefill. Both local runtimes time
// the following N-1 decoding steps. Aggregate counts and time before rounding.
export function conflictingCounts(r) {
  return r.output!=null&&r.decoded!=null&&r.output!==r.decoded
}

export function rate(stats) {
  let tokens=0,ms=0
  for(const r of stats){
    const duration=r.decodeTime??r.decodeMs
    if(conflictingCounts(r)||!Number.isSafeInteger(r.output)||r.output<2||
       !Number.isFinite(duration)||duration<=0)return null
    tokens+=r.output-1
    ms+=duration
  }
  if(!tokens)return null
  const tps=Math.round(1000*tokens/ms)
  return Number.isSafeInteger(tps)&&tps>0?tps:null
}

export function overall(stats,elapsed) {
  if(!stats.length||!Number.isFinite(elapsed)||elapsed<=0||
     stats.some(r=>conflictingCounts(r)||!Number.isSafeInteger(r.output)||r.output<1))return null
  const tps=Math.round(1000*stats.reduce((n,r)=>n+r.output,0)/elapsed)
  return Number.isSafeInteger(tps)?tps:null
}
