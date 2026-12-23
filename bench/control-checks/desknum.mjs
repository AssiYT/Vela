function app(name,markup,script,edits,defect,bug){
  const before='<!doctype html><html lang="en"><meta charset="utf-8"><title>'+name+'</title>'+
    '<style>body{font:18px system-ui;color:#17364a;margin:2rem}main{max-width:31rem;padding:1rem}button,select,input{font:inherit;padding:.45rem;margin:.3rem}button{background:#dcebf6;border:0;border-radius:6px}label,output{display:block;margin:1rem 0}output{font-weight:600}</style>'+
    '<main><h1>'+name+'</h1>'+markup+'</main><script>const get=id=>document.getElementById(id);'+script+'</script></html>'
  const good=edits.reduce((doc,edit)=>doc.replace(...edit),before)
  return {name,before,good,bad:good.replace(...defect),bug}
}

export default [
  app('Book progress',
    '<p>Currently on page 60 of 240.</p><label>New page <input id="page" type="number" min="1" max="240" value="60"></label>'+
    '<button id="save">Record page</button><output id="report">25% read</output>',
    'get("save").onclick=()=>{let p=+get("page").value;get("report").textContent=Math.round(p*100/240)+"% read"}',
    [['Currently on page 60 of 240.','Your book has 240 pages.'],['Record page','Save progress']],
    ['p*100/240','Math.round(p/240)*100'],
    'Enter 90 and save. Rounding the fraction too early reports 0% instead of 38%.'),

  app('Parcel counter',
    '<label>Package weight <select id="weight"><option value="1">Under 1 kg</option><option value="3">1 to 3 kg</option></select></label>'+
    '<label><input id="signed" type="checkbox"> Signature required (+$2)</label>'+
    '<button id="quote">Get rate</button><output id="rate">Select shipping options.</output>',
    'get("quote").onclick=()=>{let base=get("weight").value==="1"?4:9;let extra=get("signed").checked?2:0;get("rate").textContent="Shipping: $"+(base+extra)}',
    [['Select shipping options.','Domestic delivery in 3–5 days.'],['#dcebf6','#bdf6ec']],
    ['base+extra','base+(base===4?extra:0)'],
    'Choose 1 to 3 kg, enable signature and get the rate. The heavy package drops the surcharge and shows $9 instead of $11.'),

  app('Equipment desk',
    '<p>12 cameras in stock</p><button id="lend">Lend one</button><button id="back">Return one</button>'+
    '<output id="stock">12 available · 0 on loan</output>',
    'let available=12;function paint(){get("stock").textContent=available+" available · "+(12-available)+" on loan"}'+
    'get("lend").onclick=()=>{available=Math.max(0,available-1);paint()};get("back").onclick=()=>{available=Math.min(12,available+1);paint()}',
    [['12 cameras in stock','Camera rentals · 12 total'],['padding:1rem','padding:1rem;background:#fff3dc;border-radius:12px']],
    ['Math.min(12,available+1)','available+1'],
    'Press Return one at full stock. Inventory rises above capacity to 13 with a negative loan count.'),

  app('Train departures',
    '<p>Scheduled departure 14:45</p><button id="delay">Delay 20 minutes</button><button id="reset">On time</button>'+
    '<output id="clock">14:45</output>',
    'let minutes=885;function show(){get("clock").textContent=Math.floor(minutes/60)+":"+String(minutes%60).padStart(2,"0")}'+
    'get("delay").onclick=()=>{minutes+=20;show()};get("reset").onclick=()=>{minutes=885;show()}',
    [['Scheduled departure','Platform 4 · Scheduled departure'],['font-weight:600','font-weight:600;font-size:2rem']],
    ['Math.floor(minutes/60)','14'],
    'Delay the train once. The clock fails to carry the hour and displays 14:05 instead of 15:05.'),

  app('Match scorer',
    '<button id="home">Home goal</button><button id="away">Away goal</button><button id="undo">Undo goal</button>'+
    '<output id="score">Home 0 – 0 Away</output>',
    'const goals=[];function show(){let h=goals.filter(x=>x==="H").length;get("score").textContent="Home "+h+" – "+(goals.length-h)+" Away"}'+
    'get("home").onclick=()=>{goals.push("H");show()};get("away").onclick=()=>{goals.push("A");show()};get("undo").onclick=()=>{goals.pop();show()}',
    [['Undo goal','Undo last goal'],['</main>','<button id="clear">New match</button></main>'],['const goals=[];','const goals=[];get("clear").onclick=()=>{goals.length=0;show()};']],
    ['goals.pop()','goals.shift()'],
    'Score for Home, then Away, then undo. Undo removes the oldest goal, leaving Away ahead instead of Home.')
]

