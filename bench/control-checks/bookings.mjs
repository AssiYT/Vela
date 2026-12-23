function sample(name,bug,draw){
  const render=(update,error)=>'<!doctype html><html lang="en"><meta charset="utf-8"><title>'+name+'</title><body>'+draw(update,error)+'</body></html>'
  return {name,bug,before:render(false,false),good:render(true,false),bad:render(true,true)}
}

export default [
  sample('Lake ferry','Add a cyclist, then remove one. The bicycle fee remains on the total.',(u,b)=>`
    <h1>Crossing estimate</h1>
    <button>Add cyclist</button><button>Remove cyclist</button>
    ${u?'<button>Return trip</button>':''}
    <p></p>
    <script>
      const [add,remove,round]=document.querySelectorAll('button')
      let riders=0,legs=1,bikes=0
      function show(){
        const total=(riders*8+bikes*3)*legs
        document.querySelector('p').textContent=riders+' riders · '+legs+' crossings · $'+total
      }
      add.onclick=()=>{riders++;bikes++;show()}
      remove.onclick=()=>{if(riders){riders--;${b?'':'bikes--'}}show()}
      ${u?'round.onclick=()=>{legs=3-legs;round.textContent=legs===2?"One way":"Return trip";show()}':''}
      show()
    </script>`),

  sample('Study rooms','Reserve the last room. A second reservation is still accepted.',(u,b)=>`
    <h1>Study rooms at noon</h1><p></p>
    <button>Reserve room</button><button>Cancel booking</button>
    ${u?'<button>Join waitlist</button><output></output>':''}
    <script>
      let available=1
      const [reserve,cancel,wait]=document.querySelectorAll('button')
      function refresh(){
        document.querySelector('p').textContent=available+' rooms available'
        reserve.disabled=available${b?'<':'==='}0
        cancel.disabled=available===1
        ${u?'wait.disabled=available>0':''}
      }
      reserve.onclick=()=>{available--;refresh()}
      cancel.onclick=()=>{available++;refresh()}
      ${u?'wait.onclick=()=>document.querySelector("output").textContent="On the waitlist"':''}
      refresh()
    </script>`),

  sample('Walk planner','Select Hill trail then Review route. The review shows the lake path.',(u,b)=>`
    <h1>Sunday walk</h1>
    <button>Lake path</button><button>Hill trail</button>
    <p></p><button>Review route</button><article></article>
    <script>
      const [lake,hill,review]=document.querySelectorAll('button')
      let choice=lake
      function choose(button){
        choice=button
        document.querySelector('p').textContent='Selected: '+button.textContent
        document.querySelector('article').textContent=''
      }
      lake.onclick=()=>choose(lake)
      hill.onclick=()=>choose(hill)
      review.onclick=()=>{
        const route=${b?'lake':'choice'}
        document.querySelector('article').textContent='Itinerary: '+route.textContent${u?'+(route===hill?" · 2 hours":" · 45 minutes")':''}
      }
      choose(lake)
    </script>`)
]

