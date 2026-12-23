function lesson(name,markup,script,feature,regression,bug){
  const before=`<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title>
<style>body{font:18px system-ui;margin:10vh auto;max-width:22rem;color:#183137}
button{font:inherit;padding:.45rem;margin:.25rem}output{display:block;margin:1rem}</style>
<main><h1>${name}</h1>${markup}</main><script>
const el=id=>document.getElementById(id)
${script}
</script></html>`
  const good=before.replace(...feature)
  return {name,before,good,bad:good.replace(...regression),bug}
}

export default [
  lesson('Capital cards',
    '<output id="card"></output><button id="flip">Reveal</button><button id="next">Next card</button>',
    `const deck=[['Italy','Rome'],['Japan','Tokyo'],['Peru','Lima']]
let index=0
function question(){el('card').textContent=deck[index][0]}
el('flip').onclick=()=>el('card').textContent=deck[index][1]
el('next').onclick=()=>{index=(index+1)%deck.length;question()}
question()`,
    ["['Peru','Lima']","['Peru','Lima'],['Kenya','Nairobi']"],
    ['deck[index][1]','deck[0][1]'],
    'Next card then Reveal shows Rome for Japan.'),

  lesson('Fraction lab',
    '<output id="value"></output><button id="add">Add a quarter</button><button id="clear">Start over</button>',
    `let pieces=0
function show(){el('value').textContent=pieces+' / 4'}
el('add').onclick=()=>{pieces=Math.min(4,pieces+1);show()}
el('clear').onclick=()=>{pieces=0;show()}
show()`,
    ["pieces+' / 4'","pieces+' / 4 = '+pieces*25+'%'"],
    ['pieces=0;show()','let pieces=0;show()'],
    'Add a quarter then Start over leaves one quarter on screen.'),

  lesson('Times tables',
    '<p>What is 6 × 7?</p><button id="low">36</button><button id="right">42</button><button id="hint">Hint</button><output id="reply"></output>',
    `function answer(n){el('reply').textContent=n===42?'Correct':'Try again'}
el('low').onclick=()=>answer(36)
el('right').onclick=()=>answer(42)
el('hint').onclick=()=>el('reply').textContent='Use repeated addition'`,
    ["'Use repeated addition'","'Start with 5 × 7 = '+(5*7)+' and add another 7'"],
    ['answer(42)','answer(36)'],
    'Choosing 42 rejects the correct answer.')
]

