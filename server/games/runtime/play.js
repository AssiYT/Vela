// The demo player and a person use the same fixed-step simulation. Taking
// over a demonstration keeps the level state, but never awards a best score.
import {mount} from './hud.js'
import {renderer} from './render.js'
const mappings={
  KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',
  KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',
  Space:'jump',KeyE:'act',ShiftLeft:'act',ShiftRight:'act'
}
const actions={intro:'start',paused:'resume',won:'next',complete:'restart',lost:'restart'}
const badges={ready:'intro',won:'won',lost:'lost'}
export function play(spec,mode){
  const panel=document.querySelector('#panel'),canvas=document.querySelector('#world')
  const hud=mount(panel,spec,mode.controls)
  const render=renderer(canvas,spec)
  document.title=spec.title
  const prefix=['record',spec.mode,spec.seed,spec.difficulty,spec.target,spec.speed].join('.')
  const held=new Set()
  let s,screen,muted=!spec.sound,machine=false,assisted=false,best=0,audio
  let before=0,clock=0,bank=0,rendered=0
  function tone(frequency,seconds=.1,type='sine',delay=0){
    if(muted||!audio||audio.state!=='running')return
    const node=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime+delay
    node.type=type;node.frequency.value=frequency
    gain.gain.setValueAtTime(.0001,now)
    gain.gain.exponentialRampToValueAtTime(.045,now+.012)
    gain.gain.exponentialRampToValueAtTime(.0001,now+seconds)
    node.connect(gain);gain.connect(audio.destination)
    node.start(now);node.stop(now+seconds+.01)
  }
  function soundOn(){
    if(muted)return
    try{
      audio??=new AudioContext()
      if(audio.state==='suspended')audio.resume().catch(()=>{})
    }catch{}
  }
  function status(){
    hud.update(s,screen,best,muted,machine)
    panel.dataset.screen=screen
    panel.dataset.stage=s.level
  }
  function state(next){
    screen=next
    held.clear();hud.clear();bank=0
    status()
  }
  function start(level,initial=false,demo=false){
    s=mode.create({...spec},level)
    machine=assisted=demo
    best=0
    try{best=Number(localStorage.getItem(prefix+'.'+level))||0}catch{}
    state(initial?'intro':'playing')
    if(!initial)tone(440,.13,'triangle')
  }
  function command(cmd){
    if(cmd==='mute'){muted=!muted;soundOn();tone(660);status();return}
    soundOn()
    if(cmd==='start'&&screen==='intro')start(1)
    if(cmd==='watch'&&screen!=='playing')start(s.level,false,true)
    if(cmd==='pause'&&screen==='playing')state('paused')
    if(cmd==='resume'&&screen==='paused')state('playing')
    if(cmd==='next'&&screen==='won')start(s.level+1)
    if(cmd==='restart')start(screen==='complete'?1:s.level)
  }
  panel.addEventListener('gamecmd',e=>command(e.detail))
  addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return
    if(e.key==='Tab')return
    if(e.key==='Enter'&&e.target.matches?.('button:focus-visible'))return
    const key=e.code
    if(mappings[key]){
      e.preventDefault()
      if(screen==='playing')held.add(key)
      return
    }
    const choice=key==='Enter'?actions[screen]:key==='KeyP'||key==='Escape'?
      screen==='playing'?'pause':'resume':key==='KeyR'?'restart':key==='KeyM'?'mute':null
    if(choice&&!e.repeat){e.preventDefault();command(choice)}
  })
  addEventListener('keyup',e=>held.delete(e.code))
  function pause(){
    held.clear();hud.clear()
    if(screen==='playing')state('paused')
  }
  addEventListener('blur',pause)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
  function tick(){
    const keys={...hud.keys}
    for(const code of held)keys[mappings[code]]=true
    if(machine&&Object.keys(keys).length)machine=false
    const hp=s.hp,n=s.count,vy=s.player.vy
    mode.step(s,machine?mode.pilot(s):keys,1/60)
    if(s.phase!=='playing'){
      const won=s.phase==='won'
      if(won&&!assisted&&s.score>best){
        best=s.score
        try{localStorage.setItem(prefix+'.'+s.level,String(best))}catch{}
      }
      machine=false
      state(won&&s.level>=spec.levels?'complete':badges[s.phase])
      for(const [i,n] of (won?[523,659,784,1047]:[349,262,196]).entries())tone(n,.25,'sine',i*.11)
      return
    }
    if(s.hp<hp)tone(120,.23,'triangle')
    else if(s.count>n){tone(784);tone(1047,.14,'sine',.065)}
    else if(s.player.vy>vy+2)tone(392,.11,'triangle')
  }
  function draw(){
    const triangles=render(mode,s,clock)
    if(!Number.isFinite(triangles)||triangles<1)throw Error('Missing game geometry.')
    panel.dataset.triangles=triangles
    panel.dataset.tick=Math.round(s.t*60)
    panel.dataset.position=[s.player.x,s.player.y,s.player.z].map(x=>x.toFixed(2)).join()
    status()
  }
  function frame(now){
    const elapsed=before?Math.max(0,Math.min(.125,(now-before)/1000)):0
    before=now;clock+=elapsed
    const wasPlaying=screen==='playing'
    if(wasPlaying){
      bank+=elapsed
      while(bank>=1/60&&screen==='playing'){
        bank-=1/60
        tick()
      }
    }
    if(wasPlaying||now-rendered>90){rendered=now;draw()}
    requestAnimationFrame(frame)
  }
  start(1,true)
  draw()
  requestAnimationFrame(frame)
}

