// Each variant starts fresh. The intended change is common to good and bad.
function app(name,bug,render){
  const page=(updated,broken)=>'<!doctype html><html lang="en"><meta charset="utf-8"><title>'+name+'</title><body>'+
    render(updated,broken)+'</body></html>'
  return {name,before:page(false,false),good:page(true,false),bad:page(true,true),bug}
}

export default [
  app('Workshop timetable','Selecting Sunday leaves the Saturday schedule visible.',(u,b)=>`
    <style>nav{display:flex;gap:8px}button[aria-selected=true]{background:${u?'#203f78':'#513461'};color:white}</style>
    <h1>${u?'Weekend workshops':'Timetable'}</h1>
    <nav><button aria-selected="true">Saturday</button><button>Sunday</button></nav>
    <section>Wheel throwing at 10</section><section hidden>Glazing at 2</section>
    <script>
      const days=document.querySelectorAll('button')
      days.forEach((day,i)=>day.onclick=()=>{
        days.forEach(d=>d.setAttribute('aria-selected',String(d===day)))
        document.querySelectorAll('section').forEach((panel,n)=>panel.hidden=n!==${b?'0':'i'})
      })
    </script>`),

  app('Field guide','Open Birds, then Finch, then Back. The guide skips the bird list and returns home.',(u,b)=>`
    <h1>${u?'Trail companion':'Field guide'}</h1>
    <article><h2>Habitats</h2><button>Birds</button></article>
    <article hidden><h2>Garden birds</h2><button>Finch</button></article>
    <article hidden><h2>Finch</h2><p>Look for a short conical bill.</p></article>
    <button hidden id="back">Back</button>
    <script>
      let level=0
      const back=document.querySelector('#back')
      function show(n){
        level=n
        document.querySelectorAll('article').forEach((a,i)=>a.hidden=n!==i)
        back.hidden=n===0
      }
      document.querySelectorAll('article button').forEach(next=>next.onclick=()=>show(level+1))
      back.onclick=()=>show(${b?'0':'level-1'})
    </script>`),

  app('Supply shelf','Selecting Tools and then In stock shows sold-out tools and available paper.',(u,b)=>`
    <h1>Supply shelf</h1>
    ${u?'<p>Pick up your supplies at the front desk.</p>':''}
    <button>Tools</button> <button>In stock</button>
    <ul><li class="tool stock">Ruler</li><li class="tool">Chisel</li><li class="stock">Paper</li></ul>
    <script>
      const [tools,stock]=document.querySelectorAll('button')
      tools.onclick=stock.onclick=function(){
        this.classList.toggle('on')
        this.setAttribute('aria-pressed',String(this.matches('.on')))
        const filters=['tool','stock'].filter((_,i)=>[tools,stock][i].matches('.on'))
        for(const row of document.querySelectorAll('li'))
          row.hidden=filters.length>0&&!filters.${b?'some':'every'}(f=>row.classList.contains(f))
      }
    </script>`),

  app('Travel notes','After opening Packing and then Tickets, Packing cannot be reopened.',(u,b)=>`
    <style>button{display:block;padding:${u?'14px':'6px'};margin:4px}</style>
    <h1>Travel notes</h1>
    <button>Packing</button><div hidden>Raincoat and torch</div>
    <button>Tickets</button><div hidden>Train departs at noon</div>
    <script>
      const sections=document.querySelectorAll('button')
      for(const button of sections)button.onclick=()=>{
        for(const item of sections)item.nextElementSibling.hidden=item!==button
        ${b?'if(button===sections[1])sections[0].disabled=true':''}
      }
    </script>`),

  app('Gallery','Open a print, close it, then open the other print. Its description still belongs to the first.',(u,b)=>`
    <h1>Prints</h1>
    <main><button>Harbor</button><button>Forest</button></main>
    <section hidden><h2></h2><p></p><button>Close</button></section>
    <footer>${u?'Printed on recycled paper':'Studio collection'}</footer>
    <script>
      const main=document.querySelector('main'),detail=document.querySelector('section')
      main.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>{
        main.hidden=true
        detail.hidden=false
        detail.querySelector('h2').textContent=btn.textContent
        detail.querySelector('p').textContent ${b?'||=':'='} ['Sailboats at dawn','A grove of pine trees'][i]
      })
      detail.querySelector('button').onclick=()=>{detail.hidden=true;main.hidden=false}
    </script>`)
]

