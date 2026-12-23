// The Relay. Stay inside the lit deck. Your high shots clear the low cover.
export const controls='WASD / arrows move · Hold Space to fire (auto-aim) · Shift / E dash'
const tau=Math.PI*2
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const polar=(a,r)=>({x:r*Math.sin(a),z:r*Math.cos(a)})
function random(s){
  s.seed=s.seed*16807%2147483647
  return s.seed/2147483647
}

export function create(spec,level){
  const s={spec,level,seed:(spec.seed+level*1129)%2147483646+1,
    player:{x:0,y:0,z:-2,yaw:0,vy:0},t:0,phase:'playing',
    hp:spec.health,score:0,count:0,goal:spec.target,unit:'drones',note:'',until:0,
    heat:0,shield:0,boost:0,cool:0,held:false,walking:false,wave:0,wait:0,
    foes:[],shots:[],packs:[],sparks:[],posts:[],ridge:[],
    rank:({easy:0,normal:1,hard:2})[spec.difficulty]}
  const offset=random(s)*tau,n=4+level%3
  for(let i=0;i<n;i++)s.posts.push(polar(offset+tau*i/n,6+random(s)))
  for(let i=0;i<38;i++){
    const a=offset+i*2.4
    s.ridge.push({...polar(a,17+9*random(s)),size:1+3*random(s)})
  }
  wave(s)
  return s
}

function message(s,note){
  s.note=note
  s.until=s.t+1.4
}

function wave(s){
  const n=Math.min(s.spec.enemies,s.goal-s.count,2+s.wave+s.level)
  const angle=Math.atan2(-s.player.x,-s.player.z)+random(s)*.7-.35
  s.wave++
  for(let i=0;i<n;i++){
    const a=angle+tau*i/n
    const dir=(s.wave+i)%2?1:-1
    const heavy=s.count+i===s.goal-1||((s.count+i+1)%4===0)
    const f={id:s.count+i,a,dir,heavy,hp:heavy?4:2,blink:0,
      phase:random(s)*tau,spin:dir*(.25+.13*random(s)+s.rank*.035),
      fire:1.04+.28*i+.26*random(s),aim:0}
    position(f,s.t)
    s.foes.push(f)
  }
  if(s.wave>1)message(s,'Wave '+s.wave)
}

function position(f,t){
  const r=8.6+(f.heavy?1.1:2.6)*Math.sin(t*1.35+f.phase)
  Object.assign(f,polar(f.a,r))
  f.y=1.38+.24*Math.cos(f.phase+t*3)
}

function burst(s,p,color,n){
  for(let i=0;i<n;i++){
    const a=i*2.4+s.t
    s.sparks.push({x:p.x,z:p.z,y:p.y+.65,color,dx:Math.cos(a)*3,dz:Math.sin(a)*3,life:.36})
  }
}

function move(s,k,dt){
  const p=s.player
  let dx=+!!k.right-!!k.left,dz=+!!k.up-!!k.down
  const d=Math.hypot(dx,dz)||1
  dx/=d
  dz/=d
  s.shield=Math.max(0,s.shield-dt)
  s.cool=Math.max(0,s.cool-dt)
  if(k.act&&!s.held&&s.spec.dash&&!s.cool){
    p.dx=dx||dz?dx:Math.sin(p.yaw)
    p.dz=dx||dz?dz:Math.cos(p.yaw)
    s.boost=.145
    s.shield=Math.max(s.shield,.32)
    s.cool=1.6
  }
  s.held=!!k.act
  const fast=s.boost>0
  s.walking=!!(dx||dz)
  const speed=7*s.spec.speed
  p.x+=(fast?p.dx*23:dx*speed)*dt
  p.z+=(fast?p.dz*23:dz*speed)*dt
  if(fast){
    s.boost-=dt
    burst(s,p,s.spec.color,1)
  }
  for(const post of s.posts){
    const r=distance(p,post)
    if(r<1.46){
      p.x=post.x+(p.x-post.x)*1.46/r
      p.z=post.z+(p.z-post.z)*1.46/r
    }
  }
  const scale=Math.max(1,Math.hypot(p.x,p.z)/12)
  p.x/=scale
  p.z/=scale
  if(s.walking)p.yaw=Math.atan2(dx,dz)
  if(s.hp<s.spec.health){
    const i=s.packs.findIndex(a=>distance(a,p)<1.1)
    if(i>=0){
      s.hp++
      s.packs.splice(i,1)
      burst(s,p,'#69ffbb',10)
      message(s,'Hull repaired')
    }
  }
}

function weapons(s,k,dt){
  const p=s.player
  let nearest=null
  for(const f of s.foes){
    f.a+=f.spin*dt
    position(f,s.t)
    if(!nearest||distance(f,p)<distance(nearest,p))nearest=f
    const towards=Math.atan2(p.x-f.x,p.z-f.z)
    if(f.fire>.32)f.aim=towards
    f.fire-=dt
    if(f.fire<=0){
      const speed=5.1+s.rank*1.35+.18*s.level
      for(const a of f.heavy?[-.31,0,.31]:[0]){
        const v=polar(f.aim+a,speed)
        s.shots.push({x:f.x,z:f.z,y:.88,dx:v.x,dz:v.z,id:-1})
      }
      f.fire=2.4-.31*s.rank-.07*s.level
    }
  }
  s.heat=Math.max(0,s.heat-dt)
  if(nearest&&(k.jump||!s.walking)){
    p.yaw=Math.atan2(nearest.x-p.x,nearest.z-p.z)
    if(k.jump&&!s.heat){
      s.shots.push({x:p.x,z:p.z,y:1.54,id:nearest.id})
      s.heat=.16
    }
  }
  s.shots=s.shots.filter(q=>{
    if(q.id>=0){
      const f=s.foes.find(v=>v.id===q.id&&v.hp>0)
      if(!f)return false
      const r=distance(q,f)
      if(r<=.61+dt*26){
        f.blink=s.t+.09
        if(--f.hp===0){
          s.count++
          s.score+=f.heavy?200:100
          burst(s,f,'#ffb457',14)
          if(f.heavy||s.count%3===0){
            s.packs.push({x:f.x*.39,z:f.z*.39})
            if(s.packs.length>3)s.packs.shift()
          }
        }
        return false
      }
      q.x+=(f.x-q.x)*26*dt/r
      q.z+=(f.z-q.z)*26*dt/r
      q.y+=(f.y+.5-q.y)*26*dt/r
    }else{
      q.x+=q.dx*dt
      q.z+=q.dz*dt
      if(Math.hypot(q.x,q.z)>13||s.posts.some(c=>distance(q,c)<1.18))return false
      if(distance(p,q)<.67){
        if(!s.shield){
          s.hp--
          s.shield=1.2
          message(s,'Hull hit')
          burst(s,p,'#ff5a47',8)
        }
        return false
      }
    }
    return true
  })
  s.foes=s.foes.filter(f=>f.hp>0)
}

export function step(s,k,dt){
  if(s.phase!=='playing')return
  s.t+=dt
  if(s.t>=s.until)s.note=''
  for(const b of s.sparks){
    b.life-=dt
    b.x+=b.dx*dt
    b.z+=b.dz*dt
    b.y+=(b.life*16-3)*dt
  }
  s.sparks=s.sparks.filter(b=>b.life>0)
  move(s,k,dt)
  if(!s.foes.length&&(s.wait-=dt)<=0)wave(s)
  weapons(s,k,dt)
  if(s.foes.length)s.wait=.7
  if(s.hp<=0||s.spec.time&&s.t>=s.spec.time)s.phase='lost'
  else if(s.count===s.goal)s.phase='won'
}

export function pilot(s){
  // Strafe inside the cover ring, keeping the guns trained on the nearest drone.
  const {x,z}=s.player
  const inward=.85*(Math.hypot(x,z)-2.65)
  const a=Math.atan2(-z-inward*x,x-inward*z)
  let dx,dz,best=Infinity
  for(let i=0;i<8;i++){
    const b=i*tau/8,vx=Math.sin(b),vz=Math.cos(b)
    let cost=1-Math.cos(b-a)
    for(let j=1;j<=9;j++){
      const t=j*.065
      const px=x+vx*7*s.spec.speed*t,pz=z+vz*7*s.spec.speed*t
      cost+=.14*Math.max(0,px*px+pz*pz-13)/j
      if(px*px+pz*pz>18&&j<5){
        for(const c of s.posts)if((px-c.x)**2+(pz-c.z)**2<2.6)cost+=26/j
      }
      for(const q of s.shots)if(q.id<0){
        const r=(px-q.x-q.dx*t)**2+(pz-q.z-q.dz*t)**2
        if(r<3)cost+=15*(3-r)**2/j
      }
    }
    if(cost<best){best=cost;dx=vx;dz=vz}
  }
  return {left:dx<-.38,right:dx>.38,up:dz>.38,down:dz<-.38,jump:true}
}

export function view(s){
  const x=s.player.x*.78,z=s.player.z*.78
  return {eye:[x,15,z-9],look:[x,0,z+.75],fov:57}
}

export function paint(s,d){
  const {p,box,tube,ball}=d
  const {player:h,t}=s,ice='#64fbff',hot='#ff405e'
  box(0,-3.3,0,90,.5,90,p.water)
  for(const a of s.ridge){
    if(distance(a,h)>28)continue
    tube(a.x,-2.5,a.z,a.size,1,a.size*2,6,p.rock,a.size)
    if(a.size>3)tube(a.x,a.size-2.46,a.z,1,1,.1,6,p.grass,a.size)
  }
  // Beveled deck, radial power lines and running lights around the perimeter.
  tube(0,-1.7,0,11,13.4,3.2,12,p.dark)
  tube(0,-.08,0,13.4,13.4,.15,12,p.trim)
  tube(0,-.03,0,13.1,13.1,.06,12,p.ground)
  for(let i=0;i<24;i++){
    const a=tau*i/24,v=polar(a,1)
    const mark=(r,y,w,l,c)=>box(v.x*r,y,v.z*r,w,.018,l,c,a)
    mark(11.98,.006,2.95,.11,p.path)
    mark(11.68,.006,.44,.28,p.trim)
    if(i%2)continue
    mark(7,.006,.1,8.5,p.path)
    mark(3.55,.006,1.56,.075,p.path)
    const x=v.x*13.8,z=v.z*13.8
    box(x,-.8,z,1.6,3,1.2,p.dark,a)
    box(x,.48,z,1.65,.14,1.25,Math.floor(t*4)%12===i/2?ice:p.trim,a)
    box(x,.83,z,1.22,.25,.93,p.rock,a)
  }
  tube(0,.01,0,2.6,2.6,.02,12,p.path)
  tube(0,.02,0,2.36,2.36,.02,12,p.ground)
  for(const i of [-1,1])box(i*.42,.032,0,.29,.02,1.76,p.path,i*.46)
  for(const {x,z} of s.posts){
    d.shadow(x,.03,z,1.28,1.28)
    tube(x,.23,z,1.12,.96,.46,8,p.dark)
    tube(x,.76,z,.93,.93,.62,8,p.rock)
    tube(x,1.14,z,.98,.98,.15,8,ice)
    tube(x,1.3,z,.99,.81,.2,8,p.dark)
    tube(x,1.44,z,.55,.49,.09,6,p.trim,t*.6)
  }
  for(const {x,z} of s.packs){
    const y=.73+.12*Math.sin(t*4)
    d.shadow(x,.05,z,.6,.6)
    box(x,y,z,1,.52,.9,'#18bd90')
    for(const a of [0,tau/4])box(x,y+.28,z,.2,.08,.68,'#ffffff',a)
  }
  for(const f of s.foes){
    const {x,y,z,aim}=f
    const color=t<f.blink?'#ffffff':f.heavy?'#ff9e32':f.dir===1?hot:'#b863fc'
    d.shadow(x,.05,z,.78,.62)
    d.bot(x,y,z,aim,color)
    if(f.heavy)tube(x,y+1.12,z,.87,.7,.14,6,color,t*2)
    if(f.fire<.32){
      const v=polar(aim,1.7)
      box(x+v.x,.86,z+v.z,.055,.055,3.4,hot,aim)
      d.gem(x,y+1.55,z,.31,p.gold,t*8)
    }
  }
  for(const q of s.shots){
    const enemy=q.id<0,r=enemy?.255:.19
    ball(q.x,q.y,q.z,r,r,r,enemy?hot:ice)
    ball(q.x,q.y+r*.66,q.z,r*.66,r*.66,r*.66,enemy?'#ffe87e':'#ffffff')
  }
  for(const b of s.sparks)box(b.x,b.y,b.z,.11,.14,.12,b.color,t*7,t*4)
  d.shadow(h.x,.057,h.z,.62,.48)
  d.hero(h.x,h.y,h.z,h.yaw,s.walking?t*12:0)
  if(s.shield||s.spec.dash&&!s.cool){
    for(let i=0;i<6;i++){
      const a=i*tau/6+t*(s.shield?5:1),v=polar(a,.82)
      box(h.x+v.x,s.shield?.72:.08,h.z+v.z,.42,.06,.115,s.shield?ice:s.spec.color,a)
    }
  }
}
