// The game loop owns progress and sound. This layer only sends commands
// and exposes held touch inputs for the next simulation tick.
export function mount(root,spec,controls){
  const keys={}, held=new Map(), race=spec.mode==='race'
  function add(parent,tag,cls,text=''){
    const el=document.createElement(tag)
    el.className=cls
    el.textContent=text
    parent.append(el)
    return el
  }
  const ui=add(root,'div','game')
  ui.style.setProperty('--color',spec.color)
  // Keep Tab + Enter available on every control. After activation, release
  // focus so Enter follows the current screen instead of repeating Mute.
  ui.addEventListener('click',e=>e.target.closest('button')?.blur())
  const send=detail=>root.dispatchEvent(new CustomEvent('gamecmd',{detail}))
  function button(parent,cls,text,command,label){
    const el=add(parent,'button',cls,text)
    el.type='button'
    if(label)el.setAttribute('aria-label',el.title=label)
    if(command)el.onclick=()=>send(command)
    return el
  }
  const tools=add(ui,'div','tools')
  const sound=button(tools,'','♪','mute','Sound (M)')
  const pause=button(tools,'','Ⅱ','pause','Pause (P)')
  const hud=add(ui,'div','hud')
  const objective=add(hud,'b','objective')
  const clock=add(hud,'b','clock')
  const meter=add(hud,'div','meter')
  const fill=add(meter,'div','')
  const stats=add(hud,'div','stats')
  const note=add(hud,'div','note')
  note.setAttribute('role','status')

  const menu=add(ui,'section','menu')
  const label=add(menu,'div','label')
  const title=add(menu,'h1','')
  const results=add(menu,'div','results')
  let guide=controls
  if(!race){
    if(!spec.dash)guide=guide.split(' · ').filter(part=>!(/dash/i.test(part))).join(' · ')
    if(spec.dash&&!/dash/i.test(guide))guide+=' · Shift / E dash'
    if(spec.doubleJump&&spec.mode==='platform')guide=guide.replace('Space jump','Space jump twice')
  }
  add(menu,'p','',guide)
  const actions=add(menu,'div','actions')
  const primary=button(actions,'play','',null)
  const caption=add(primary,'b','')
  add(primary,'kbd','','Enter')
  const watch=button(actions,'watch','Watch','watch','Watch a demo. Move to take over.')
  const retry=button(actions,'','↻','restart','Restart stage (R)')
  add(menu,'small','','P  Pause / resume     R  Restart     M  Sound')

  const touch=add(ui,'div','touch')
  const pad=add(touch,'div','pad')
  for(const arrow of ['▲','◀','▶','▼'])add(pad,'span','',arrow)
  const buttons=add(touch,'div','moves')
  if(!race&&spec.dash)button(buttons,'act','Dash')
  button(buttons,'jump',race?'Boost':spec.mode==='arena'?'Fire':'Jump')

  function sync(){
    for(const k of Object.keys(keys))delete keys[k]
    for(const names of held.values())for(const name of names)keys[name]=true
  }
  function clear(){held.clear();sync()}
  function press(e){
    const onPad=pad.contains(e.target)
    if(!onPad&&e.target.tagName!=='BUTTON')return
    if(e.type==='pointerdown')e.target.setPointerCapture(e.pointerId)
    else if(!held.has(e.pointerId))return
    if(onPad){
      // One thumb can steer diagonally while the other jumps or fires.
      const box=pad.getBoundingClientRect()
      const x=(e.clientX-box.left)/box.width-.5
      const y=(e.clientY-box.top)/box.height-.5
      const names=[]
      if(Math.abs(x)>.12)names.push(x<0?'left':'right')
      if(Math.abs(y)>.12)names.push(y<0?'up':'down')
      held.set(e.pointerId,names)
    }else held.set(e.pointerId,[e.target.className])
    sync()
  }
  touch.onpointerdown=touch.onpointermove=press
  touch.onpointerup=touch.onpointercancel=touch.onlostpointercapture=e=>{
    if(held.delete(e.pointerId))sync()
  }
  window.addEventListener('blur',clear)
  const screens={
    intro:[spec.title,'Play','start'], paused:['Paused','Resume','resume'],
    won:['Stage clear','Next stage','next'], lost:['Try again','Restart','restart'],
    complete:['Victory','Play again','restart']
  }
  const write=(el,text)=>{if(el.textContent!==text)el.textContent=text}
  let last
  function update(s,screen,best,muted,machine=false){
    const playing=screen==='playing'
    if(last!==screen){
      clear()
      if(ui.contains(document.activeElement))document.activeElement.blur()
      last=screen
      menu.hidden=playing
      hud.hidden=touch.hidden=pause.hidden=!playing
      retry.hidden=screen!=='paused'
      watch.hidden=!['intro','lost'].includes(screen)
      if(!playing){
        const [heading,action,cmd]=screens[screen]
        title.textContent=heading
        caption.textContent='▶  '+action
        primary.onclick=()=>send(cmd)
      }
    }
    if(sound.getAttribute('aria-pressed')!==String(!muted))
      sound.setAttribute('aria-pressed',String(!muted))
    const stage='Stage '+s.level+' / '+spec.levels
    const target=s.count+' / '+s.goal+' '+s.unit
    if(!playing){
      write(label,spec.mode+'   /   '+stage)
      write(results,(screen==='intro'?s.goal+' '+s.unit+(spec.time?' · '+spec.time+' s':''):'Score '+s.score+' · '+target)+(best?' · Best '+best:''))
      write(note,'')
      return
    }
    const t=spec.time?Math.max(0,Math.ceil(spec.time-s.t)):Math.floor(s.t)
    write(clock,Math.floor(t/60)+':'+String(t%60).padStart(2,'0'))
    write(objective,race?'Place '+s.place+' / '+(s.rivals.length+1)+' · '+Math.round(s.velocity*3.6)+' km/h':target)
    const ratio=race?s.fuel:s.count/s.goal
    fill.style.transform='scaleX('+Math.max(0,Math.min(1,ratio))+')'
    write(stats,stage+'   ·   '+(race?target+'   ·   Boost':'♥ '+s.hp+'   ·   '+s.score+' pts'))
    write(note,machine?'Demo · Move to take over':s.note||'')
  }
  return {update,keys,clear,destroy(){clear();window.removeEventListener('blur',clear);ui.remove()}}
}
