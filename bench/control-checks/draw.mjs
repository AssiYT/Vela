function sample(name,bug,body){
  const page=(update,broken)=>`<!doctype html>
<html lang="en"><meta charset="utf-8"><title>${name}</title>
<style>
body{max-width:34rem;margin:3rem auto;background:#f6f7fa;color:#233249;font:18px system-ui}
button,select{font:inherit;padding:.6rem;cursor:pointer;margin:.25rem}
section{font-size:32px;background:white;padding:2rem;margin-bottom:1rem}
</style>
<h1>${name}</h1>
${body(update,broken)}</html>`
  return {name,bug,before:page(false,false),good:page(true,false),bad:page(true,true)}
}

export default [
  sample('Dice vault','Roll then bank. The points disappear instead of moving to the vault.',
    (u,b)=>`
    <section>Roll 0 · Vault 0</section>
    <button>Roll</button><button>Bank</button>${u?'<button>New game</button>':''}
    <script>
    let roll=0, vault=0, turn=0
    const [play,bank,reset]=document.querySelectorAll('button')
    function show(){
      document.querySelector('section').textContent='Roll '+roll+' · Vault '+vault
    }
    play.onclick=()=>{roll=[3,6,2,1,5,4][turn++%6];show()}
    bank.onclick=()=>{${b?'roll=0;vault+=roll':'vault+=roll;roll=0'};show()}
    ${u?'reset.onclick=()=>{turn=0;vault=0;roll=0;show()}':''}
    </script>`),

  sample('Badge maker','Select the moon and add a star. The moon is stamped instead of the star.',
    (u,b)=>`
    <section>★</section>
    <label>Symbol <select><option>★</option><option>☾</option></select></label>
    <button>Stamp selected</button><button>Add star</button>${u?'<button>Clear</button>':''}
    <script>
    const paper=document.querySelector('section')
    const [stamp,star,clear]=document.querySelectorAll('button')
    stamp.onclick=()=>paper.textContent+=document.querySelector('select').value
    star.onclick=${b?'stamp.onclick':"()=>paper.textContent+='★'"}
    ${u?"clear.onclick=()=>paper.textContent=''":''}
    </script>`),

  sample('Lantern puzzle','Toggle the middle lantern. Only its right neighbor changes with it.',
    (u,b)=>`
    <p>Light all three. Each switch flips itself and every adjacent light.</p>
    <section>○ ○ ○</section>
    <button>Left</button><button>Middle</button><button>Right</button>
    ${u?'<output>Moves 0</output>':''}
    <script>
    const lights=[false,false,false]
    let moves=0
    document.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>{
      for(let j=${b?'i':'Math.max(0,i-1)'};j<=Math.min(2,i+1);j++)lights[j]=!lights[j]
      document.querySelector('section').textContent=lights.map(on=>on?'●':'○').join(' ')
      ${u?"document.querySelector('output').textContent='Moves '+(++moves)":''}
    })
    </script>`)
]

