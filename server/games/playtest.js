// Only built-in modes are passed here. Never load a project's game scripts.
import {checkControls} from './controls.js'
const buttons=['left','right','up','down','jump','act']
const dt=1/60, limit=120*60
const finite=Number.isFinite
const ensure=(ok,message)=>{if(!ok)throw Error(message)}
export function unpack(mask){
  return {left:!!(mask&1),right:!!(mask&2),up:!!(mask&4),down:!!(mask&8),jump:!!(mask&16),act:!!(mask&32)}
}
function pack(keys){
  ensure(keys && typeof keys==='object'&&!Array.isArray(keys),'Invalid pilot input')
  let mask=0
  for(const name in keys){
    const i=buttons.indexOf(name)
    ensure(i>=0&&typeof keys[name]==='boolean','Invalid pilot key: '+name)
    if(keys[name])mask|=1<<i
  }
  return mask
}
function snapshot(s){
  return JSON.stringify(s,(_,value)=>{
    const t=typeof value
    ensure(value===null||t==='object'||t==='string'||t==='boolean'||finite(value),'Invalid state value')
    return value
  })
}
function state(s,level,tick,spec){
  const p=s.player
  ensure(p&&finite(p.x)&&finite(p.y)&&finite(p.z)&&finite(p.yaw)&&finite(p.vy),'Invalid player pose')
  ensure(s.level===level&&finite(s.t)&&Math.abs(s.t-tick*dt)<1e-6,'Invalid level or clock')
  ensure(s.phase==='playing'||(tick>0&&(s.phase==='won'||s.phase==='lost')),'Invalid game phase')
  ensure(finite(s.hp)&&finite(s.score)&&finite(s.count)&&s.count>=0&&finite(s.goal)&&s.goal>0,'Invalid game counters')
  if(spec.target!==undefined)ensure(s.goal===spec.target,'Goal changed from design')
  ensure(Number.isInteger(s.count)&&s.count<=s.goal,'Invalid objective count')
  if(s.phase==='won'){
    ensure(s.count===s.goal&&s.hp>0,'Won before completing the objective')
    const p=s.player
    if(spec.mode==='race')ensure(s.gates.length===s.goal&&p.z>=s.gates.at(-1).z&&
      s.place===1&&s.rivals.every(r=>p.z>=r.z),'Race won without finishing first')
    if(spec.mode==='platform')ensure(s.pads[s.on]?.end&&s.pads.every(a=>!a.token),'Finish before collecting all pickups')
    if(spec.mode==='quest')ensure(s.treasures.length===s.goal&&s.treasures.every(i=>i.taken)&&
      Math.hypot(p.x,p.z-11)<1.45,'Quest escaped without the items and portal')
    if(spec.mode==='arena')ensure(s.foes.every(f=>f.hp<=0)&&s.score>=s.goal*100,'Drone wave still active')
  }
}

// f finite, p positive, r nonnegative radius, s polygon sides, c color.
const shapes={
  box:'fffpppc',ball:'fffpppc',tube:'fffrrpsc',gem:'fffpc',
  ring:'fffppc',shadow:'fffpp',hero:'fffff',car:'ffffc',bot:'ffffc',
  tree:'fffp',rock:'fffp',pickup:'ffff'
}
const palette=Object.fromEntries('ground grass path rock dark light trim water leaf bark sky haze sun danger gold'.split(' ').map(k=>[k,'#778899']))
function frame(mode,s){
  const {eye,look,fov}=mode.view(s)
  const point=v=>Array.isArray(v)&&v.length===3&&v.every(finite)
  ensure(point(eye)&&point(look)&&eye.some((x,i)=>x!==look[i])&&finite(fov)&&fov>0&&fov<180,'Invalid camera')
  let calls=0
  const d={p:{...palette}}
  for(const [name,format] of Object.entries(shapes))d[name]=(...args)=>{
    calls++
    for(let i=0;i<Math.max(args.length,format.length);i++){
      const tag=format[i],v=args[i]
      const ok=tag==='c'?typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v):
        !tag&&v===undefined||finite(v)&&(tag==='p'?v>0:tag==='r'?v>=0:tag==='s'?Number.isInteger(v)&&v>=3&&v<=12:true)
      if(!ok)throw Error('Invalid '+name+' argument '+(i+1))
    }
    if(name==='tube')ensure(args[3]+args[4]>0,'Empty tube')
  }
  mode.paint(s,d)
  ensure(calls>0,'Empty scene')
}

function stage(mode,spec,row){
  const {level,tape}=row
  const start=()=>{
    const s=mode.create({...spec},level)
    state(s,level,0,spec)
    return s
  }
  const s=start(),samples=new Map()
  function sample(){
    const before=snapshot(s)
    frame(mode,s)
    ensure(snapshot(s)===before,'Rendering changed the simulation')
    samples.set(row.ticks,before)
  }
  sample()
  while(s.phase==='playing'&&row.ticks<limit){
    const mask=pack(mode.pilot(s)),last=tape[tape.length-1]
    if(last&&last[0]===mask)last[1]++
    else tape.push([mask,1])
    mode.step(s,unpack(mask),dt)
    state(s,level,++row.ticks,spec)
    if(!(row.ticks%120)||s.phase!=='playing')sample()
  }
  ensure(s.phase==='won',s.phase==='lost'?'Pilot lost':'Pilot timed out after 120 seconds')

  const replay=start()
  let tick=0
  function match(){
    if(samples.has(tick))ensure(samples.get(tick)===snapshot(replay),'Replay diverged at tick '+tick)
  }
  match()
  for(const [mask,length] of tape)for(let i=0;i<length;i++){
    ensure(replay.phase==='playing','Replay ended early')
    mode.step(replay,unpack(mask),dt)
    state(replay,level,++tick,spec)
    match()
  }
  ensure(tick===row.ticks&&replay.phase==='won','Replay did not win')

  // Compare held movement with waiting, then exercise reversals, jump/action
  // edges and opposing keys independently of the winning route.
  const idle=start(),agent=start()
  let seed=(spec.seed^Math.imul(level,0x9e3779b9))>>>0
  let moved=false,mask=0
  for(let i=1;i<=360;i++){
    if(i===1)mask=4
    else if(i===31)mask=5
    else if(i===61)mask=63
    else if(i>61&&i%9===0){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      mask=seed>>>26
    }
    for(const a of [idle,agent])if(a.phase==='playing'){
      mode.step(a,unpack(a===idle?0:mask),dt)
      state(a,level,i,spec)
    }
    const a=idle.player,b=agent.player
    if(a.x!==b.x||a.y!==b.y||a.z!==b.z||a.yaw!==b.yaw||a.vy!==b.vy)moved=true
    if(idle.phase!=='playing'&&agent.phase!=='playing')break
  }
  for(const a of [idle,agent]){snapshot(a);frame(mode,a)}
  if(spec.mode)checkControls(mode,spec,level)
  ensure(moved,'Controls produced no movement compared with waiting')
}

export function playtest(mode,spec){
  const levels=[]
  for(let level=1;level<=spec.levels;level++){
    const row={level,ticks:0,ok:false,tape:[]}
    levels.push(row)
    try{stage(mode,spec,row);row.ok=true}
    catch(e){row.reason=String(e?.message||'Simulation failed').slice(0,160)}
  }
  const failed=levels.find(r=>!r.ok)
  const detail=failed?'Level '+failed.level+': '+failed.reason:
    'Won and replayed '+levels.length+' '+(levels.length===1?'level':'levels')+' at 60 Hz.'
  const checks=failed?[]:['Pilot win','Fresh replay at sampled states','Movement versus idle','Seeded input stress','Sampled camera and geometry',...(spec.mode?['Paired control checks']:[])]
  return {ok:!failed,detail,levels,checks}
}
