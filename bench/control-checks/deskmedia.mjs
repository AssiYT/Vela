function desk(name,bug,render){
  const page=(updated,broken)=>`<!doctype html>
<html lang="en"><meta charset="utf-8"><title>${name}</title>
<style>
body{max-width:38rem;margin:4rem auto;font:18px system-ui;color:#222737;background:#f6f5f2}
button,select,input{font:inherit;padding:.45rem;margin:.25rem;border:1px solid #83899a;border-radius:.3rem}
button{cursor:pointer;background:#fff}
section{padding:1.5rem;margin:1rem 0;background:white;min-height:6rem}
</style>
<h1>${name}</h1>
${render(updated,broken)}</html>`
  return {name,bug,before:page(false,false),good:page(true,false),bad:page(true,true)}
}

export default [
  desk('Letterpress','Center the text and change the typeface. The alignment resets to left.',
    (u,b)=>`
    <section style="font-size:36px;${u?'border-left:6px solid coral':''}">Holiday edition</section>
    <button>Center</button><button>Left</button>
    <label>Typeface <select><option>sans-serif</option><option>serif</option></select></label>
    <script>
    const sheet=document.querySelector('section')
    for(const btn of document.querySelectorAll('button'))
      btn.onclick=()=>sheet.style.textAlign=btn.textContent.toLowerCase()
    document.querySelector('select').onchange=e=>{
      ${b?"sheet.style.textAlign='left'":''}
      sheet.style.fontFamily=e.target.value
    }
    </script>`),

  desk('Color tiles','Fill two neighboring tiles. The second fill erases the first.',
    (u,b)=>`
    <p>${u?'Tap a tile to paint it blue. Tap again to erase.':'Toggle tiles to draw.'}</p>
    <style>button{width:72px;height:72px}.ink{background:#2363cf}</style>
    <section>${Array.from({length:5},(_,i)=>'<button aria-label="Tile '+(i+1)+'"></button>').join('')}</section>
    <script>
    for(const tile of document.querySelectorAll('button'))tile.onclick=()=>{
      ${b?"document.querySelector('.ink')?.classList.remove('ink')":''}
      tile.classList.toggle('ink')
    }
    </script>`),

  desk('Frame reel','Duplicate the last frame then remove it. The first frame disappears instead.',
    (u,b)=>`
    <section style="font-size:50px">🌱 🌿 🌳</section>
    <button>Duplicate last</button><button>Remove last</button>
    ${u?'<button>Reverse</button>':''}
    <script>
    const frames=['🌱','🌿','🌳']
    const actions=[()=>frames.push(frames.at(-1)),()=>frames.${b?'shift':'pop'}(),()=>frames.reverse()]
    document.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{
      if(i===1&&frames.length===1)return
      actions[i]()
      document.querySelector('section').textContent=frames.join(' ')
    })
    </script>`),

  desk('Cover studio','Type a new title then toggle uppercase twice. Original capitalization is lost.',
    (u,b)=>`
    <section style="font:bold 42px serif;background:${u?'#e1edde':'#ffdfb6'}">In Bloom</section>
    <label>Title <input value="In Bloom"></label><label><input type="checkbox">Uppercase</label>
    <script>
    const [title,caps]=document.querySelectorAll('input')
    document.oninput=()=>{
      ${b?'if(caps.checked) title.value=title.value.toUpperCase()':''}
      document.querySelector('section').textContent=caps.checked?title.value.toUpperCase():title.value
    }
    </script>`),

  desk('Poster crop','Choose Portrait then enable the grid. The crop switches back to square.',
    (u,b)=>`
    <section><div style="width:160px;aspect-ratio:1;background:linear-gradient(40deg,#372d6b,#ffd659)"></div></section>
    <label>${u?'Canvas format':'Crop'} <select><option value="1">Square</option><option value="3/4">Portrait</option>
    ${u?'<option value="4/3">Landscape</option>':''}</select></label>
    <label><input type="checkbox">Grid</label>
    <script>
    const box=document.querySelector('div')
    document.querySelector('select').onchange=e=>box.style.aspectRatio=e.target.value
    document.querySelector('input').onchange=e=>{
      ${b?"box.style.aspectRatio='1'":''}
      box.style.backgroundSize=e.target.checked?'25% 25%':'auto'
    }
    </script>`)
]

