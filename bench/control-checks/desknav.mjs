function fixture(name,bug,draw){
  const html=(update,fault)=>'<!doctype html><html lang="en"><meta charset="utf-8"><title>'+name+'</title><body>'+draw(update,fault)+'</body></html>'
  return {name,bug,before:html(false,false),good:html(true,false),bad:html(true,true)}
}

export default [
  fixture('Pottery booking','Select Evening, then Continue. The confirmation shows the morning slot.',(u,b)=>`
    <h1>Reserve a wheel</h1>
    <main>
      <label>Session <select><option>Morning</option><option>Evening</option></select></label>
      <button>Continue</button>
    </main>
    <article hidden><h2>Review booking</h2><p></p><button>Edit</button></article>
    ${u?'<aside>Clay and tools included.</aside>':''}
    <script>
      const slots=document.querySelector('select'),initial=slots.value
      const [pick,review]=document.querySelectorAll('main,article')
      pick.querySelector('button').onclick=()=>{
        review.querySelector('p').textContent='Session: '+${b?'initial':'slots.value'}
        pick.hidden=true
        review.hidden=false
      }
      review.querySelector('button').onclick=()=>{pick.hidden=false;review.hidden=true}
    </script>`),

  fixture('Train notices','Dismiss the delay alert, open Departures and return to Overview. The dismissed alert reappears.',(u,b)=>`
    <style>aside{background:${u?'#ffe89a':'#eee'};padding:1em}</style>
    <nav><button>Overview</button><button>Departures</button></nav>
    <main><aside>North line delayed <button>Dismiss</button></aside><p>Central Station</p></main>
    <section hidden>East line at 14:30</section>
    <script>
      const [home,depart,dismiss]=document.querySelectorAll('button')
      const board=document.querySelector('main'),times=document.querySelector('section')
      dismiss.onclick=()=>dismiss.parentElement.hidden=true
      depart.onclick=()=>{board.hidden=true;times.hidden=false}
      home.onclick=()=>{board.hidden=false;times.hidden=true;${b?'dismiss.parentElement.hidden=false':''}}
    </script>`),

  fixture('Museum audio guide','From the first exhibit, Previous fails to wrap to the last exhibit.',(u,b)=>`
    <h1>${u?'Explore the collection':'Museum tour'}</h1>
    <article></article>
    <button>Previous</button><button>Next</button>
    ${u?'<button onclick="show(0)">First exhibit</button>':''}
    <script>
      const stops=['Marble bust','Bronze bowl','Glass mosaic']
      let index=0
      function show(i){
        index=${b?'Math.max(0,i)':'(i+stops.length)'}%stops.length
        document.querySelector('article').textContent=stops[index]
      }
      const [prev,next]=document.querySelectorAll('button')
      prev.onclick=()=>show(index-1)
      next.onclick=()=>show(index+1)
      show(0)
    </script>`),

  fixture('Mail tray','Open a message and return to the inbox. The unread count does not fall.',(u,b)=>`
    <main><h1>Inbox</h1><p>1 unread</p><button>Room change</button></main>
    <article hidden><h2>Room change</h2>${u?'<small>Facilities team</small>':''}
      <p>Meet in room 14.</p><button>Back to inbox</button>
    </article>
    <script>
      const list=document.querySelector('main'),message=document.querySelector('article')
      list.querySelector('button').onclick=()=>{
        list.hidden=true
        message.hidden=false
        ${b?'':'list.querySelector("p").textContent="0 unread"'}
      }
      message.querySelector('button').onclick=()=>{list.hidden=false;message.hidden=true}
    </script>`),

  fixture('Sketch library','Archive a sketch and open Archive. The archived sketch is missing.',(u,b)=>`
    <h1>Sketches</h1>
    <button>Library</button><button>Archive</button>
    <section><article>Juniper <button>Move to archive</button></article></section>
    <section hidden></section>
    ${u?'<footer>Drawings are kept on this device.</footer>':''}
    <script>
      const [library,archive]=document.querySelectorAll('section')
      const [home,show,move]=document.querySelectorAll('button')
      home.onclick=()=>{library.hidden=false;archive.hidden=true}
      show.onclick=()=>{library.hidden=true;archive.hidden=false}
      move.onclick=()=>{
        const card=move.parentElement
        move.remove()
        ${b?'card.remove()':'archive.append(card)'}
      }
    </script>`)
]

