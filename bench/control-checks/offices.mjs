function desk(name,ui,code,feature,handler,defect,bug){
  const before='<!doctype html><html lang="en"><meta charset="utf-8"><title>'+name+'</title>'+
    '<style>body{font:18px system-ui;margin:2rem;color:#17364a}label,output{display:block;margin:1rem 0}input,button{font:inherit;padding:.45rem;margin:.25rem}button{background:#e5f4ed;border:0;border-radius:.5rem}output{font-weight:bold}</style>'+
    '<main><h1>'+name+'</h1>'+ui+'</main><script>const el=id=>document.getElementById(id);'+code+'</script></html>'
  const good=before.replace('</main>',feature+'</main>').replace('</script>',';'+handler+'</script>')
  return {name,before,good,bad:good.replace(...defect),bug}
}

export default [
  desk('Invoice balance',
    '<p>Invoice #102 · Total $850</p><label>Payment $ <input type="number" id="amount" value="100" min="0"></label>'+
    '<button id="pay">Record payment</button><output id="due">Due $850.00</output>',
    'let due=850;function show(){el("due").textContent="Due $"+due.toFixed(2)}'+
    'el("pay").onclick=()=>{due=Math.max(0,due-Number(el("amount").value));show()}',
    '<button id="full">Mark paid in full</button>',
    'el("full").onclick=()=>{due=0;show()}',
    ['due-Number','850-Number'],
    'Record the default $100 payment twice. The second payment replaces the first and shows $750 due instead of $650.'),
  desk('Mileage claim',
    '<p>Reimbursement rate: $0.65 per mile</p><label>One-way miles <input type="number" id="miles" value="30"></label>'+
    '<label><input id="round" type="checkbox"> Return trip</label><button id="calc">Calculate</button><output id="total">No claim yet</output>',
    'el("calc").onclick=()=>{let legs=el("round").checked?2:1;el("total").textContent="Claim $"+(el("miles").value*legs*.65).toFixed(2)}',
    '<button id="reset">Clear claim</button>',
    'el("reset").onclick=()=>{el("miles").value="";el("round").checked=false;el("total").textContent="No claim yet"}',
    ['checked?2:1','checked?1:1'],
    'Tick Return trip and calculate. The return leg is omitted, yielding $19.50 instead of $39.00.'),
  desk('Printer queue',
    '<p>Print jobs: 8, 24 and 5 pages in arrival order.</p><button id="print">Print next job</button>'+
    '<output id="pending">37 pages waiting</output>',
    'const queue=[8,24,5];function show(){el("pending").textContent=queue.reduce((sum,n)=>sum+n,0)+" pages waiting"}'+
    'el("print").onclick=()=>{queue.shift();show()}',
    '<button id="last">Cancel newest job</button>',
    'el("last").onclick=()=>{queue.pop();show()}',
    ['queue.shift()','queue.pop()'],
    'Print next job removes the newest job first, leaving 32 pages waiting instead of 29.')
]

