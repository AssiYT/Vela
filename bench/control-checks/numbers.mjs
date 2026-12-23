function example(name,body,code,change,fault,bug){
  const before='<!doctype html><html lang="en"><meta charset="utf-8"><title>'+name+'</title>'+
    '<style>body{font:18px system-ui;margin:2rem;color:#273653}main{max-width:28rem}label,output{display:block;margin:1rem 0}input,button{font:inherit;padding:.45rem;margin:.2rem}input{width:7rem}button{background:#e2eef8;border:0;border-radius:.4rem}output{font-weight:bold}</style>'+
    '<main><h1>'+name+'</h1>'+body+'</main><script>const el=id=>document.getElementById(id);'+code+'</script></html>'
  const good=before.replace(...change)
  return {name,before,good,bad:good.replace(...fault),bug}
}

export default [
  example('Shared dinner',
    '<label>Bill $ <input id="bill" type="number" step=".01" value="48.60"></label>'+
    '<label>People <input id="people" type="number" min="1" value="3"></label>'+
    '<button id="split">Split bill</button><output id="share">Enter the total including tip.</output>',
    'el("split").onclick=()=>{const bill=Number(el("bill").value),n=Number(el("people").value);el("share").textContent=n>0?"Each pays $"+(bill/n).toFixed(2):"Enter the number of people"}',
    ['Enter the total including tip.','Include tax and tip in your total.'],
    ['bill=Number','bill=parseInt'],
    'Split bill drops the cents before division. The default share is $16.00 instead of $16.20.'),

  example('Trail distance',
    '<label>Miles <input id="miles" type="number" value="5" min="0" step=".1"></label>'+
    '<button id="go">Convert to km</button><output id="distance">Distance in kilometres</output>',
    'el("go").onclick=()=>{const miles=Number(el("miles").value);el("distance").textContent=(miles*1.609344).toFixed(2)+" km"}',
    ['background:#e2eef8','background:#b4f1d7'],
    ['miles*1.609344','miles/1.609344'],
    'Conversion runs in the wrong direction. Five miles displays 3.11 km instead of 8.05 km.'),

  example('Workshop seats',
    '<label>Seats per group <input id="size" type="number" min="1" value="4"></label>'+
    '<button id="add">Add group</button><button id="cancel">Cancel one seat</button>'+
    '<output id="seats">0 seats booked</output>',
    'let seats=0;function show(){el("seats").textContent=seats+" seats booked"}'+
    'el("add").onclick=()=>{seats+=Number(el("size").value);show()};'+
    'el("cancel").onclick=()=>{seats=Math.max(0,seats-1);show()}',
    ['Workshop seats</h1>','Workshop seats</h1><p>Group bookings welcome.</p>'],
    ['seats-1','seats-Number(el("size").value)'],
    'Add a group then cancel one seat. The counter removes the entire group and shows 0 instead of 3.'),

  example('Print studio',
    '<p>Posters cost $12 each.</p><label>Copies <input id="copies" type="number" min="1" value="2"></label>'+
    '<button id="sale">Apply 25% off</button><button id="regular">Remove discount</button>'+
    '<output id="total">Total $24.00</output>',
    'let factor=1;function quote(){el("total").textContent="Total $"+(12*el("copies").value*factor).toFixed(2)}'+
    'el("copies").oninput=quote;el("sale").onclick=()=>{factor=.75;quote()};el("regular").onclick=()=>{factor=1;quote()}',
    ['Posters cost $12 each.','Each poster costs $12, including paper.'],
    ['factor=.75','factor*=.75'],
    'Click Apply 25% off twice. The single discount stacks, reducing $18.00 to $13.50.'),

  example('Study timer planner',
    '<label>Focus minutes <input id="minutes" type="number" value="25" min="1"></label>'+
    '<label>Sessions <input id="sessions" type="number" value="3" min="1"></label>'+
    '<label><input id="pause" type="checkbox"> Five-minute breaks between sessions</label>'+
    '<button id="plan">Calculate duration</button><output id="duration">Ready to plan</output>',
    'el("plan").onclick=()=>{const n=Number(el("sessions").value),rest=el("pause").checked?5:0;'+
    'el("duration").textContent=(n*el("minutes").value+(n-1)*rest)+" minutes total"}',
    ['color:#273653','color:#50306e;background:#fbf6ff'],
    ['(n-1)*rest','n*rest'],
    'Enable breaks and calculate duration. An extra break after the last session makes the plan 90 minutes instead of 85.')
]

