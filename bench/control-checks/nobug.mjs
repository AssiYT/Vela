// Every second version is an intentional product change.
const page=(body,code)=>'<!doctype html><meta charset="utf-8"><title>Desk</title><main>'+body+'</main><script>'+code+'</script>'
const pair=(name,before,good)=>({name,before,good,bad:good,bug:''})
const shelf=more=>page('<button>Add book</button>'+(more?'<button>Clear shelf</button>':'')+'<output>Books: 0</output>',
  'let n=0;const show=()=>document.querySelector("output").textContent="Books: "+n;document.querySelector("button").onclick=()=>{n++;show()};'+(more?'document.querySelectorAll("button")[1].onclick=()=>{n=0;show()}':''))
const prices=summer=>page('<h1>'+(summer?'Summer':'Winter')+' admission</h1><p>Day pass $'+(summer?12:9)+'</p><button>Add pass</button><output>Total $0</output>',
  'let n=0;document.querySelector("button").onclick=()=>document.querySelector("output").textContent="Total $"+(++n*'+(summer?12:9)+')')
const volume=flip=>page((flip?['Louder','Quieter']:['Quieter','Louder']).map(s=>'<button>'+s+'</button>').join('')+'<output>Volume 5</output>',
  'let v=5;for(const b of document.querySelectorAll("button"))b.onclick=()=>{v=Math.max(0,Math.min(10,v+(b.textContent==="Louder"?1:-1)));document.querySelector("output").textContent="Volume "+v}')
const hints=explain=>page('<button>Shuffle</button><output>First mix</output>'+(explain?'<details><summary>How to play</summary>Shuffle to switch between mixes.</details>':''),
  'let alt=false;document.querySelector("button").onclick=()=>document.querySelector("output").textContent=(alt=!alt)?"Second mix":"First mix"')
const currency=cents=>page('<button>Add stamp</button><output></output>',
  'let qty=0;const render=()=>document.querySelector("output").textContent='+(cents?'(qty*75)+" cents"':'"$"+(qty*.75).toFixed(2)')+';render();document.querySelector("button").onclick=()=>{qty++;render()}')
const locale=es=>page('<button>'+(es?'Guardar':'Save')+'</button><output>'+(es?'Borrador':'Draft')+'</output>',
  'document.querySelector("button").onclick=()=>document.querySelector("output").textContent="'+(es?'Guardado':'Saved')+'"')
const copy=warm=>page('<button>Submit</button><output></output>',
  'document.querySelector("button").onclick=()=>document.querySelector("output").textContent="'+(warm?'Thanks for sending your idea!':'Submission received')+'"')
const signup=review=>page('<h1>Workshop</h1><button>Choose morning</button><output></output>',
  'const b=document.querySelector("button"),out=document.querySelector("output");let i=0;const stages='+
  JSON.stringify(review?['Choose morning','Review time','Confirm place']:['Choose morning','Confirm place'])+
  ';b.onclick=()=>{i++;if(i===stages.length){b.remove();out.textContent="Morning confirmed"}else{b.textContent=stages[i];out.textContent="Morning session"}}')

export default [shelf,prices,volume,hints,currency,locale,copy,signup].map(make=>pair(make.name,make(false),make(true)))

