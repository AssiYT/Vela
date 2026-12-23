// Post-trial sensitivity checks for the same tasks. No rerun or model input.
const ranges=n=>Array.from({length:n},(_,i)=>i)
const amounts=ranges(15)
const pairs=amounts.flatMap(x=>[1,2,3,4,5,7].map(y=>[x,y]))
const lists=range=>ranges(range).map(n=>ranges(n).map(i=>[3,0,9,10,5,5,2,-1][i%8]))
const small=lists(9)
const clock=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0')
const cases={
  packs:[pairs,(a,b)=>Math.ceil(a/b)],
  clock:[[...ranges(180),3599,3600,3667,10000].map(n=>[n]),clock],
  history:[small.flatMap(a=>ranges(13).map(n=>[a,n])),(a,n)=>a.slice(Math.max(a.length-n,0))],
  mask:[amounts.map(n=>['20479368299713'.slice(0,n)]),s=>'*'.repeat(Math.max(0,s.length-2))+s.slice(-2)],
  snap:[pairs.concat(pairs.map(([n,s])=>[-n,s])),(n,s)=>Math.round(n/s)*s],
  initials:[['a b','Aron', 'dave van Po','', '   ', '    Lee Su ', 'Lin  A  H','j o n e s'].map(s=>[s]),
    s=>s.split(' ').filter(Boolean).map(w=>w[0].toUpperCase()).join('')],
  audible:[small.flatMap(a=>small.map(b=>[a,b])),(a,b)=>a.filter(id=>!b.includes(id))],
  subtotal:[amounts.flatMap(n=>amounts.map(q=>[[[n,q],[2,1],[0,9]]])),list=>list.reduce((v,[p,q])=>v+p*q,0)],
  badge:[pairs,(n,limit)=>n>limit?String(limit)+'+':String(n)],
  overlaps:[ranges(6).flatMap(x=>ranges(6).flatMap(y=>[[[x,x+1],[y,y+1]],[[x,x+2],[y,y+1]],[[x,x+1],[y,y+3]]])),
    (a,b)=>Math.max(a[0],b[0])<Math.min(a[1],b[1])],
  matches:[[' A b C ', 'Learning','pizza','Books','Vela editor','NO'].flatMap(s=>['N',' L ','ab',' c ',' A b','BOOK','VELA','Z','pI'].map(q=>[s,q])),
    (s,q)=>s.trim().toLowerCase().includes(q.trim().toLowerCase())],
  leaders:[small.map(a=>[a]),a=>a.slice().sort((x,y)=>y-x)],
  delayMs:[ranges(80).map(n=>[n/8-2]),n=>Math.max(0,n*1000)],
  chunks:[ranges(12).flatMap(i=>[-1,0,1,511,512,1023].map(n=>[Math.max(0,i*1024+n)])),n=>Math.ceil(n/1024)],
  weekday:[ranges(200).map(n=>[n-100]),n=>((n%7)+7)%7+1],
  percent:[pairs.filter(([a,b])=>a<=b).concat([[0,0],[4,0],[19,20],[1,8],[5,7],[2,9]]),(a,b)=>b===0?0:Math.round((a/b)*100)],
  stars:[small.concat([[4],[3,4,4,5],[0,1,0,4],[-1,3,4],[4,2,5]]).map(a=>[a]),a=>a.filter(n=>n>=4)],
  currency:[[...ranges(240),889,9000,129999].map(n=>[n]),n=>'$'+(n/100).toFixed(2)]
}
export function extended(task){
  const name=task.tests.match(/import \{(\w+) as fn\}/)[1]
  const [values,oracle]=cases[name]
  const rows=values.map(args=>[args,oracle(...args)])
  const extra='\nfor(const [args,want] of '+JSON.stringify(rows)+') verify(JSON.stringify(fn(...freeze(args)))===JSON.stringify(want),"extra "+JSON.stringify(args))'
  return {...task,tests:task.tests+extra,extra:rows.length}
}

