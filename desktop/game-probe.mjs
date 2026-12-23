// Serialized into the isolated game iframe. Only fixed result codes leave it.
export async function probeGame(){
  const end=performance.now()+2200
  const frameUntil=test=>new Promise(resolve=>{
    let id
    const timer=setTimeout(()=>{cancelAnimationFrame(id);resolve(false)},Math.max(0,end-performance.now()))
    function frame(){
      try{
        if(performance.now()<end){
          if(test()){clearTimeout(timer);resolve(true);return}
          id=requestAnimationFrame(frame)
          return
        }
      }catch{}
      clearTimeout(timer)
      resolve(false)
    }
    id=requestAnimationFrame(frame)
  })
  const key=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{
    code,key:code.startsWith('Key')?code.slice(3).toLowerCase():code,bubbles:true,cancelable:true
  }))
  const tap=code=>{key('keydown',code);key('keyup',code)}
  function visible(el){
    if(!el?.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false
    const r=el.getBoundingClientRect()
    return Math.min(innerWidth,r.right)>Math.max(0,r.left)&&Math.min(innerHeight,r.bottom)>Math.max(0,r.top)
  }
  try{
    const panel=document.querySelector('#panel'),canvas=document.querySelector('#world')
    const play=panel?.querySelector('button.play')
    if(!visible(play)||play.disabled||!/\bPlay\b/i.test(play.querySelector('b')?.textContent||play.textContent))return 'play'
    const r=play.getBoundingClientRect()
    if(!play.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))return 'play'
    if(!visible(canvas)||!canvas.width||!canvas.height)return 'canvas'
    const state=panel.dataset,ticks=()=>Number(state.tick)
    const position=()=>state.position?.split(',').map(Number)
    const start=position()
    if(state.screen!=='intro'||ticks()!==0||start?.length!==3||!start.every(Number.isFinite))return 'boot'
    const sample=document.createElement('canvas')
    sample.width=32;sample.height=24
    const ctx=sample.getContext('2d',{willReadFrequently:true})
    // Sample in the frame callback, before WebGL can discard the back buffer.
    if(!await frameUntil(()=>{
      if(!(Number(state.triangles)>0))return false
      ctx.clearRect(0,0,32,24)
      ctx.drawImage(canvas,0,0,32,24)
      const pixels=ctx.getImageData(0,0,32,24).data
      for(let i=3;i<pixels.length;i+=4)if(pixels[i])return true
      return false
    }))return 'pixels'
    play.click()
    if(state.screen!=='playing')return 'play'
    try{
      key('keydown','KeyW')
      key('keydown','ArrowRight')
      if(!await frameUntil(()=>{
        const now=position()
        return state.screen==='playing'&&ticks()>=8&&now?.length===3&&
          now.every(Number.isFinite)&&now.some((v,i)=>v!==start[i])
      }))return 'move'
    }finally{
      key('keyup','KeyW')
      key('keyup','ArrowRight')
    }
    tap('KeyP')
    const paused=ticks(),since=performance.now()
    if(state.screen!=='paused'||!await frameUntil(()=>performance.now()-since>=135)||
       state.screen!=='paused'||ticks()!==paused)return 'pause'
    tap('KeyP')
    if(!await frameUntil(()=>state.screen==='playing'&&ticks()>=paused+5))return 'resume'
    const before=ticks(),stage=state.stage
    tap('KeyR')
    // One animation frame advances by at most 125 ms (eight ticks).
    if(!await frameUntil(()=>state.screen==='playing'&&state.stage===stage&&
       ticks()>=0&&ticks()<=8&&ticks()<before))return 'restart'
    return 'ok'
  }catch{return 'error'}
}
