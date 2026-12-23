function desk(name,content,script,[old,newText],[was,now],bug,lang='en'){
  const before=`<!doctype html><html lang="${lang}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title><style>
body{background:#fffcf5;color:#2c293b;font:18px system-ui}
main{max-width:31rem;margin:10vh auto;padding:1.75rem;background:white;border:2px solid #2c293b}
button,select,input{font:inherit;margin:.4rem;padding:.45rem}
button{background:#483b75;color:white;border:0;border-radius:.25rem}
output{display:block;font-weight:bold;margin:1rem 0}
</style><main><h1>${name}</h1>${content}</main><script>
const el=id=>document.getElementById(id)
${script}
</script></html>`
  const good=before.replace(old,newText)
  return {name,before,good,bad:good.replace(was,now),bug}
}

export default [
  desk('Station departures',
    '<nav><button id="all">All trains</button><button id="direct">Direct only</button></nav><ul><li>08:20 Brighton · Direct</li><li id="transfer">08:45 Rye · Change at Ashford</li><li>09:10 Dover · Direct</li></ul>',
    `el('direct').onclick=()=>el('transfer').hidden=true
    el('all').onclick=()=>el('transfer').hidden=false`,
    ['All trains','Show all departures'],['hidden=false','hidden=true'],
    'Choose Direct only, then show all departures. The train to Rye stays hidden.'),

  desk('Print estimate',
    '<label>Sheets <input type="range" min="10" max="100" step="10" value="10" id="qty"></label><label><input id="ink" type="checkbox">Color</label><output id="bill"></output>',
    `function quote(){
      const n=Number(el('qty').value)
      const rate=el('ink').checked?0.25:0.10
      el('bill').textContent=n+' sheets · $'+(n*rate).toFixed(2)
    }
    el('qty').oninput=quote
    el('ink').onchange=quote
    quote()`,
    ['<label>Sheets','<p>Ten cents per sheet in black and white, 25 cents in color.</p><label>Sheets'],
    ["el('ink').checked","el('ink').defaultChecked"],
    'Enable Color. Ten sheets still cost $1.00 instead of $2.50.'),

  desk('Vocabulario',
    '<p id="word"></p><button id="answer">Ver respuesta</button><button id="next">Siguiente</button>',
    `const cards=[['cielo','sky'],['lluvia','rain'],['viento','wind']]
    let i=0
    function show(){el('word').textContent=cards[i][0]}
    el('answer').onclick=()=>el('word').textContent=cards[i][1]
    el('next').onclick=()=>{i=(i+1)%cards.length;show()}
    show()`,
    ['#483b75','#006455'],['cards[i][1]','cards[0][1]'],
    'Press Siguiente then Ver respuesta. The answer to lluvia is sky instead of rain.','es'),

  desk('Room booking',
    '<label>Room <select id="room"><option>Oak</option><option>Birch</option></select></label><button id="reserve">Reserve</button><output id="receipt">Available</output><button hidden id="release">Release booking</button>',
    `function booked(value){
      el('room').disabled=value
      el('reserve').disabled=value
      el('release').hidden=!value
      el('receipt').textContent=value?'Booked: '+el('room').value:'Available'
    }
    el('reserve').onclick=()=>booked(true)
    el('release').onclick=()=>booked(false)`,
    ['Release booking','Cancel booking'],["el('reserve').disabled=value","el('reserve').disabled=true"],
    'Reserve a room and cancel. Reserve stays disabled even though the room is available.'),

  desk('Parcel desk',
    '<form><label>Locker number <input id="locker" required type="number" min="1" max="12"></label><button>Locate</button></form><output id="floor"></output>',
    `document.querySelector('form').onsubmit=e=>{
      e.preventDefault()
      el('floor').textContent=Number(el('locker').value)<=6?'Ground floor':'Upstairs'
    }`,
    ['<form>','<p>Lockers 1–6 are downstairs. Lockers 7–12 are upstairs.</p><form>'],
    ['<=6','<6'],
    'Enter locker 6 and locate it. The last downstairs locker is incorrectly shown upstairs.')
]

