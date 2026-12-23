function tracker(name,markup,script,change,regression,bug){
  const before=`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>
body{background:#edf1fb;color:#213048;font:17px system-ui}
main{max-width:28rem;margin:10vh auto;background:white;padding:2rem;border-radius:20px}
h1{font-size:1.55rem}button,select,input{font:inherit;padding:.6rem;margin:.25rem}
button{background:#305eae;color:white;border:0;border-radius:.5rem}output{display:block;margin:1rem 0}
</style><main><h1>${name}</h1>${markup}</main><script>
const get=id=>document.getElementById(id)
${script}
</script></html>`
  const good=before.replace(...change)
  return {name,before,good,bad:good.replace(...regression),bug}
}

export default [
  tracker('Water today',
    '<output id="total"></output><button id="drink">Drink a glass</button><button id="undo">Undo</button>',
    `let count=Number(localStorage.getItem('glasses')||0)
    function show(){get('total').textContent=count+' of 8 glasses'}
    function set(n){count=Math.max(0,n);localStorage.setItem('glasses',count);show()}
    get('drink').onclick=()=>set(count+1)
    get('undo').onclick=()=>set(count-1)
    show()`,
    ['#305eae','#11716c'],["setItem('glasses'","setItem('glass'"],
    'Drink a glass, then reopen. The count resets to zero.'),

  tracker('Reading journal',
    '<form><label>Pages read <input type="number" min="1" value="10" id="pages" required></label><button>Log pages</button></form><output id="progress">0 pages this week</output>',
    `let pages=0
    document.querySelector('form').onsubmit=e=>{
      e.preventDefault()
      pages+=Number(get('pages').value)
      get('progress').textContent=pages+' pages this week'
    }`,
    ['Log pages','Add reading'],['pages+=Number','pages=Number'],
    'Log the default ten pages twice. The second submission replaces the total instead of reaching 20.'),

  tracker('Evening routine',
    '<label><input id="stretch" type="checkbox">Stretch</label><label><input id="read" type="checkbox">Read</label><output id="remaining">2 habits left</output><button id="reset">Start over</button>',
    `const habits=[get('stretch'),get('read')]
    function show(){
      const left=habits.filter(el=>!el.checked).length
      get('remaining').textContent=left===1?'1 habit left':left+' habits left'
    }
    habits.forEach(el=>el.onchange=show)
    get('reset').onclick=()=>{habits.forEach(el=>el.checked=false);show()}`,
    ['Start over','Reset routine'],['el.checked=false);show()','el.checked=false)'],
    'Check Stretch and reset. Both boxes clear but the remaining count stays at one.'),

  tracker('Desk break plan',
    '<label>Break length <select id="length"><option>5</option><option>10</option><option>15</option></select></label><button id="save">Save</button><output id="saved"></output>',
    `const lengthField=get('length')
    function display(){get('saved').textContent='Saved break: '+lengthField.value+' minutes'}
    lengthField.value=localStorage.getItem('breakLength')||'5'
    get('save').onclick=()=>{localStorage.setItem('breakLength',lengthField.value);display()}
    display()`,
    ['#edf1fb','#fff4dc'],['lengthField.value=localStorage','lengthField.value=lengthField.value||localStorage'],
    'Select 10 minutes, save and reopen. The saved plan shows 5 minutes.'),

  tracker('Walking goals',
    '<label>Daily steps <input id="goal" value="4000" type="number" min="1"></label><button id="apply">Apply</button><button id="cancel">Cancel edits</button><output id="status">Goal: 4000 steps</output>',
    `let goal=4000
    const field=get('goal')
    get('apply').onclick=()=>{
      if(!field.valueAsNumber||!field.reportValidity())return
      goal=field.valueAsNumber
      get('status').textContent='Goal: '+goal+' steps'
    }
    get('cancel').onclick=()=>{field.value=goal}`,
    ['>Apply<','>Set target<'],['field.value=goal','field.value=field.defaultValue'],
    'Enter 6000, set the target and cancel edits. The input reverts to 4000 while the saved goal remains 6000.')
]

