// Compare player-facing behaviour by replaying the same legal controls on
// two games. No screen text or project source is part of the observations.
export const observations=['movement','health','progress','opponents','abilities','attacks','world']
const generic=['recorded route','waiting','steering','quick taps','changing direction','interrupted run']
const scenarios={
  edge:'jump just after leaving a ledge',fall:'late jump after a fall',
  recovery:'moving pads and checkpoints',combat:'approach an island guard',
  repair:'fight and collect repairs',cover:'dash around cover',
  patrol:'follow a sentry',portal:'early portal visit',
  hazard:'drive into mines',coast:'finish without boosting',resume:'wait, move and repeat taps'
}
export const styles=[...generic,...Object.values(scenarios)]
const keys=bits=>({left:!!(bits&1),right:!!(bits&2),up:!!(bits&4),down:!!(bits&8),jump:!!(bits&16),act:!!(bits&32)})
const steer=(x,z)=> (x<-.4*Math.abs(z)?1:x>.4*Math.abs(z)?2:0) | (z>.4*Math.abs(x)?4:z<-.4*Math.abs(x)?8:0)
const towards=(p,q)=>steer(q.x-p.x,q.z-p.z)

// Plan only with bundled physics. Each scenario starts from a real spawn.
// Send the resulting controls to the draft, never ask its pilot for moves.
export function planRoutes(mode,spec,levels){
  return levels.map(({level,tape})=>{
    const probes=[]
    function plan(name,limit,decide){
      const state=mode.create({...spec},level),moves=[]
      for(let i=0;i<limit&&state.phase==='playing';i++){
        const mask=decide(state,i),last=moves.at(-1)
        if(last&&last[0]===mask)last[1]++
        else moves.push([mask,1])
        mode.step(state,keys(mask),1/60)
      }
      probes.push({style:styles.indexOf(scenarios[name]),tape:moves})
    }
    // Resume from idle, then double tap each direction and action. The
    // continuous waiting run remains separate so it can reach a timeout.
    if(level===1){
      const taps=[[0,72],[4,6]]
      for(const bit of [1,2,16,32])taps.push([4|bit,4],[4,4],[4|bit,4],[4,4])
      probes.push({style:styles.indexOf(scenarios.resume),tape:taps})
    }
    if(spec.mode==='platform'){
      // Vary the delay across the grace window, then try another jump
      // in midair, steer back and tap jump before touching down.
      for(const delay of [2,12]){
        let edge,buffered=false
        plan(delay===2?'edge':'fall',170,(s,i)=>{
          if(s.on<0)edge??=i
          if(edge===undefined)return 2
          const age=i-edge-delay
          const landing=!buffered&&age>25&&s.player.vy<0&&s.player.y>0&&s.player.y<1
          if(landing)buffered=true
          const jump=age===0||age===20||age===42||landing
          return (age<0?2:s.player.x>.2?1:0)|(jump?16:0)
        })
      }
      // Leave the safe route when a checkpoint is reached. Stay on
      // moving pads for a while to exercise riding them without input.
      const path=tape.flatMap(([mask,n])=>Array(n).fill(mask))
      if(spec.enemies)plan('combat',180,(s,i)=>{
        const guard=s.bots[0],pad=s.pads[guard.index]
        if(!s.count)return path[i]??0
        const direction=steer(pad.x+guard.side*1.8-s.player.x,pad.z+guard.dz-s.player.z)
        return direction|(s.on===guard.index?32:0)
      })
      let pause=0,health,respawn
      plan('recovery',540,(s,i)=>{
        if(s.checkpoint){
          health??=s.hp
          if(s.hp===health)return 8
          respawn??=i
          return i===respawn?4|16|32:4
        }
        if(s.pads[s.on]?.travel&&pause<45){pause++;return 0}
        return path[i-pause]??0
      })
    }
    if(spec.mode==='arena'){
      plan('repair',720,s=>{
        // Get a drop, intercept incoming fire and seek the nearest repair
        // before firing again. A win can otherwise leave it unused.
        if(!s.packs.length)return 16
        const p=s.player,d=a=>Math.hypot(p.x-a.x,p.z-a.z)
        const targets=s.hp===spec.health?s.shots.filter(q=>q.id<0):s.packs
        return targets.length?towards(p,targets.reduce((a,b)=>d(a)<d(b)?a:b)):0
      })
      plan('cover',360,(s,i)=>towards(s.player,s.posts[Math.floor(i/90)%s.posts.length])|
        (i%90===30?32:0)|(i%90>15&&i%90<60?16:0))
    }
    if(spec.mode==='quest'){
      if(spec.enemies)plan('patrol',420,(s,i)=>towards(s.player,s.sentries[0])|
        (i%180===120?16:0)|(i%180===140?32:0))
      let visited=false
      plan('portal',420,(s,i)=>{
        if(s.near)visited=true
        const item=visited&&s.treasures.find(t=>!t.taken)
        return towards(s.player,item||{x:0,z:11})|(i%90===30?32:0)
      })
    }
    if(spec.mode==='race'){
      const aim=(s,lane)=>{
        const x=lane-s.lane-s.slide*.115
        return 4|(x<-.12?1:x>.12?2:0)
      }
      // Brake late approaching a hazard. Also try a delayed start and
      // collect fuel without spending it, including a possible loss.
      plan('hazard',840,s=>{
        const gate=s.gates[s.next]
        const brake=gate&&gate.zone-s.player.z<s.velocity*.4&&s.velocity>s.top*.65
        return aim(s,gate?.mines[0]??0)|(brake?8:32)
      })
      if(level===1)plan('coast',6300,(s,i)=>i<.3*60*s.finish/s.top?0:aim(s,s.gates[s.next]?.pickup??0))
    }
    return {level,tape,probes}
  })
}

export function explore(mode,spec,levels){
  return replay(mode,spec,planRoutes(mode,spec,levels))
}
export function replay(mode,spec,levels){
  const frames=[]
  function run(level,style,tape){
    const s=mode.create({...spec},level)
    const h=new Int32Array(observations.length)
    let held=0,tick=0,mask=0
    function put(i,v){
      // Round away subpixel noise, keeping NaN and infinity distinct from zero.
      const value=Math.round((v??0)*1000)
      h[i]=Math.imul(h[i]^(Number.isFinite(value)?value:0x7fffffff),16777619)
    }
    function direction(i,angle){
      // Physics and rendering use orientation, independent of how a
      // draft wraps angles around a full turn.
      put(i,Math.sin(angle));put(i,Math.cos(angle))
    }
    function record(){
      frames.push([level,style,tick,held,...h])
      h.fill(0);held=0
    }
    function button(bits){
      if(s.phase!=='playing')return
      mask=bits
      held|=bits
      mode.step(s,keys(bits),1/60)
      const p=s.player
      put(0,p.x);put(0,p.y);put(0,p.z);put(0,p.vy);direction(0,p.yaw);put(0,s.velocity)
      put(1,s.hp);put(1,s.shield);put(1,s.flash)
      put(2,s.t);put(2,s.goal);put(2,s.score);put(2,s.count);put(2,s.checkpoint);put(2,s.place)
      put(2,s.phase==='playing'?0:s.phase==='won'?1:s.phase==='lost'?2:3)
      put(3,s.wave);put(3,s.wait)
      for(const r of s.rivals||[]){put(3,r.lane);put(3,r.z)}
      for(const f of s.foes||[]){put(3,f.x);put(3,f.z);put(3,f.y);put(3,f.hp);put(3,f.heavy);direction(3,f.aim)}
      for(const sentry of s.sentries||[]){put(3,sentry.x);put(3,sentry.z)}
      for(const bot of s.bots||[]){put(3,bot.index);put(3,bot.side);put(3,bot.dz);put(3,bot.gone)}
      put(4,s.dash);put(4,s.cool);put(4,s.fuel);put(4,s.boost);put(4,s.grace);put(4,s.buffer);put(4,s.lift)
      put(4,s.trail);put(5,s.heat)
      for(const projectile of s.shots||[]){put(5,projectile.x);put(5,projectile.z);put(5,projectile.y);put(5,projectile.id)}
      put(6,s.on)
      for(const post of s.posts||[]){put(6,post.x);put(6,post.z)}
      for(const item of s.packs||s.treasures||[]){put(6,item.x);put(6,item.z);put(6,item.taken)}
      for(const pad of s.pads||[]){
        put(6,pad.x);put(6,pad.y);put(6,pad.z);put(6,pad.w);put(6,pad.r)
        put(6,pad.flag);put(6,pad.end);put(6,pad.token)
      }
      for(const gate of s.gates||[]){
        put(6,gate.z);put(6,gate.zone);put(6,gate.pickup);put(6,gate.taken);put(6,gate.hit)
        for(const lane of gate.mines||[])put(6,lane)
      }
      if(++tick%20===0)record()
    }
    if(style===0||style>=5){
      for(const [keys,duration] of tape)for(let i=0;i<duration;i++){
        const interrupt=style===5&&tick%173<32
        button(interrupt?tick%346<173?0:8:keys)
      }
      if(style===5)for(let i=0;i<260;i++)button(i%90<50?4:20)
    }else{
      let seed=(spec.seed^Math.imul(style,668265263))>>>0
      const limit=style===1&&spec.time?spec.time*60+2:840
      for(let i=0;i<limit&&s.phase==='playing';i++){
        if(style===1)mask=0
        if(style===2)mask=[4,5,4,6,0,8,2,1,16,32,20,36][Math.floor(i/35)%12]
        if(style===3)mask=[0,16,0,16,4,32,0,32,8,17,6,18,24,0,36,37][Math.floor(i/4)%16]
        if(style===4&&i%23===0){seed=(Math.imul(seed,1664525)+1013904223)>>>0;mask=seed>>>26}
        button(mask)
      }
    }
    if(tick%20!==0||!tick)record()
  }
  for(const entry of levels){
    run(entry.level,0,entry.tape)
    if(entry.level===1)for(let i=1;i<generic.length;i++)run(1,i,entry.tape)
    for(const probe of entry.probes)run(entry.level,probe.style,probe.tape)
  }
  return frames
}
export function compare(before,after){
  for(let i=0;i<before.length;i++){
    const [level,style,tick,keys,...a]=before[i],b=after[i]
    // Different span lengths change every rolling hash. Report the early
    // stop rather than assigning the difference to the first field.
    const sameSpan=b&&b[0]===level&&b[1]===style&&b[2]===tick&&b[3]===keys
    const group=sameSpan?a.findIndex((v,j)=>v!==b[4+j]):-1
    if(sameSpan&&group<0)continue
    return {index:i,field:group+1,level,run:styles[style],tick,group:group===-1?'duration':observations[group],keys}
  }
  if(before.length!==after.length)return {index:0,field:0,level:1,run:styles[0],tick:0,group:'duration',keys:0}
}

