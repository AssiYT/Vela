// Sky islands. Platform centres are at walking height. Riding a moving
// island carries the player by its exact displacement, even while idle.
export const controls='WASD / arrows · Space jump · Collect every pickup and enter the ring'
const {sin,cos,abs,min,max,hypot}=Math
const drift=(a,t)=>a.home+a.travel*sin(t*a.rate+a.offset)
const clamp=(v,n)=>max(-n,min(n,v))
const pad=(a,p)=>abs(p.x-a.x)<=a.w+.12&&abs(p.z-a.z)<=a.r+.12
const reach=(a,p)=>hypot(a.x-p.x,a.z-p.z)
const enemyX=(a,b,t)=>a.x+b.side*(1.77+(b.sentry?.19:.45)*sin(2.4*t+b.phase))
const enemyZ=(a,b,t)=>a.z+b.dz+(b.sentry?.69*cos(3*t+b.phase):0)

export function create(spec,level){
  let seed=(spec.seed+Math.imul(level,796197))>>>0
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const v=6.4*spec.speed
  const challenge=({easy:0,normal:.45,hard:.85})[spec.difficulty]+.035*(level-1)
  const pads=[],scenery=[],bots=[]
  let home=0,y=0,z=0
  for(let i=0;i<=spec.target+1;i++){
    const end=i===spec.target+1,flag=!!i&&i%3===0&&!end
    if(i){
      z+=1.46+v*(.8+.06*challenge+.07*rand())
      home=clamp(home+(rand()<.5?-1:1)*(.7+rand()*(.65+challenge)),4.6)
      y=clamp(y+(rand()-.34)*(.68+.42*challenge),2.6)
    }
    const travel=i>=2&&!end&&!flag&&!pads[i-1].travel&&(i%4===2||rand()<.38*challenge)?min(.72+challenge*.7,v*.21):0
    const a={home,y,z,travel,rate:.9+rand()*.65,offset:rand()*6.28,flag,end,
      w:!i||end?3.7:3.05-.52*challenge+.36*rand(),r:1.9+.25*(v-4.8)+(end?.35:0),
      token:!!i&&!end,side:rand()<.5?-1:1}
    a.x=drift(a,0)
    pads.push(a)
    for(const side of [-1,1])scenery.push({x:home+side*(9+rand()*11),
      y:y-5+rand()*7,z:z+rand()*5,scale:.6+rand()*1.25,spin:rand()*6.28})
  }
  for(let i=0;i<spec.enemies;i++){
    const index=1+Math.floor(i*spec.target/spec.enemies)
    const slot=bots.filter(b=>b.index===index).length
    bots.push({index,side:pads[index].side*(slot===1?-1:1),dz:slot===0?-.63:slot===1?.2:1,
      phase:rand()*6.28,sentry:i%2===1&&slot!==2})
  }
  return {spec,level,player:{x:0,y:0,z:0,yaw:0,vy:0},t:0,phase:'playing',
    hp:spec.health,score:0,count:0,goal:spec.target,unit:spec.collectible,note:'',
    pads,scenery,bots,v,on:0,last:0,checkpoint:0,vx:0,vz:0,grace:.12,buffer:0,
    lift:spec.doubleJump,dash:0,cool:0,shield:0,flash:0,down:false,held:false,camY:0,camX:0,reverse:0}
}

function message(s,note){
  s.note=note
  s.flash=1.5
}

function hurt(s){
  if(--s.hp<=0){s.phase='lost';return}
  const a=s.pads[s.checkpoint]
  Object.assign(s.player,{x:a.x,y:a.y,z:a.z,vy:0,yaw:0})
  s.camX=a.x;s.camY=a.y
  s.on=s.last=s.checkpoint;s.lift=s.spec.doubleJump
  s.vx=s.vz=s.dash=s.buffer=0
  s.shield=1.4
  message(s,s.checkpoint?'Back at checkpoint':'Try that leap again')
}

export function step(s,k,dt){
  if(s.phase!=='playing')return
  s.t+=dt
  if(s.spec.time&&s.t>=s.spec.time){s.phase='lost';return}
  for(const key of ['flash','shield','dash','cool','buffer'])s[key]=max(0,s[key]-dt)
  if(!s.flash)s.note=''
  const p=s.player
  s.pads.forEach((a,i)=>{
    const x=drift(a,s.t)
    if(s.on===i)p.x+=x-a.x
    a.x=x
    if(a.burst)a.burst=max(0,a.burst-dt)
  })
  if(k.jump&&!s.held)s.buffer=.16
  s.held=!!k.jump
  s.grace=s.on>=0?.13:max(0,s.grace-dt)
  if(s.buffer&&(s.grace||s.lift)){
    if(!s.grace)s.lift=false
    p.vy=9.6;s.on=-1;s.grace=s.buffer=0
  }
  const dx=(k.right?1:0)-(k.left?1:0),dz=(k.up?1:0)-(k.down?1:0)
  const len=hypot(dx,dz)
  if(k.act&&!s.down&&s.spec.dash&&!s.cool){
    s.dash=.15;s.cool=.85
    s.vx=(len?dx/len:sin(p.yaw))*s.v*1.95
    s.vz=(len?dz/len:cos(p.yaw))*s.v*1.95
  }
  s.down=!!k.act
  if(len)p.yaw=Math.atan2(dx,dz)
  if(!s.dash){
    const rate=s.v*dt*(len?10:15)
    s.vx+=clamp(s.v*dx/(len||1)-s.vx,rate)
    s.vz+=clamp(s.v*dz/(len||1)-s.vz,rate)
  }
  p.x+=s.vx*dt;p.z+=s.vz*dt
  const before=p.y
  p.vy-=20*dt;p.y+=p.vy*dt
  s.on=s.pads.findIndex(a=>p.vy<=0&&before>=a.y&&p.y<=a.y&&pad(a,p))
  if(s.on>=0){
    const a=s.pads[s.on]
    p.y=a.y;p.vy=0;s.last=s.on;s.lift=s.spec.doubleJump
    if(a.token&&reach(a,p)<1.17){
      a.token=false;a.burst=.46;s.count++;s.score+=100
      if(s.count===s.goal)message(s,'Ring unlocked!')
    }
    if(a.flag&&s.on>s.checkpoint&&s.pads.slice(1,s.on+1).every(b=>!b.token)){
      s.checkpoint=s.on
      if(s.count<s.goal)message(s,'Checkpoint')
    }
    if(a.end&&reach(a,p)<1.4){
      if(s.count===s.goal){s.phase='won';s.score+=250;return}
      message(s,'Missing '+s.unit+' · go back')
    }
  }
  if(p.y<s.pads[s.last].y-4.6){hurt(s);return}
  for(const b of s.bots){
    const a=s.pads[b.index]
    if(b.gone||s.shield||p.y<a.y-.1||p.y>a.y+1.15||
       hypot(p.x-enemyX(a,b,s.t),p.z-enemyZ(a,b,s.t))>.87)continue
    if(s.dash||p.y>a.y+.7&&p.vy<0){
      b.gone=true;s.score+=50
      if(!s.dash)p.vy=6
    }else{hurt(s);return}
  }
  s.camX+=(p.x-s.camX)*dt*6
  s.camY+=(s.pads[s.last].y+max(0,p.y-s.pads[s.last].y)*.38-s.camY)*dt*6
  if(dz)s.reverse+=((dz<0?1:0)-s.reverse)*dt*4
}

// Play with the same acceleration, jumping and landing rules as a person.
export function pilot(s){
  const p=s.player,a=s.pads[s.last],takeoff=s.on>=0&&!a.token&&!a.end
  const b=takeoff||s.on<0?s.pads[s.last+1]||a:a
  const flight=(p.vy+Math.sqrt(max(0,p.vy*p.vy+40*(p.y-b.y))))/20
  const tx=s.on>=0?a.x:drift(b,s.t+flight)
  const x=tx-p.x-s.vx*.028
  const z=b.z-p.z-s.vz*.028
  return {left:x<-.09,right:x>.09,up:z>.09,down:z<-.09,jump:takeoff&&p.z>=a.z+a.r*.63}
}

export function view(s){
  const {camX:x,camY:y,player:p,reverse:r}=s
  return {eye:[x-1.15,y+5.9+4*r,p.z-8-6*r],look:[x+.2,y+.46,p.z+4.8-8*r],fov:54}
}

function mesa(d,x,y,z,w,r,tint){
  const c=d.p
  d.tube(x,y-1.65,z,.52,w*.91,2.4,7,c.dark)
  d.box(x,y-.68,z,w*1.93,.89,r*1.92,c.rock)
  d.box(x,y-.22,z,2*w,.39,2*r,c.ground)
  d.box(x,y-.02,z,w*2.03,.12,r*2.03,tint)
}

export function paint(s,d){
  const c=d.p,p=s.player,t=s.t
  for(const a of s.scenery){
    if(a.z<p.z-2||a.z>p.z+46)continue
    const y=a.y+.38*sin(t*.52+a.spin),r=a.scale
    d.tube(a.x,y-r,a.z,.12,1.52*r,2*r,7,c.rock)
    d.tube(a.x,y,a.z,1.55*r,1.37*r,.36,7,c.grass)
    d.tree(a.x,y+.15,a.z,r*.76)
    d.rock(a.x+r*.78,y+.15,a.z-.34,r*.64)
  }
  for(const [i,a] of s.pads.entries()){
    const {x,y,z,w,r,side}=a
    if(z<p.z-5-9*s.reverse||z>p.z+42-13*s.reverse)continue
    const tint=a.travel?c.trim:c.grass
    mesa(d,x,y,z,w,r,tint)
    d.box(x,y+.045,z,w*1.17,.029,r*1.83,c.path)
    d.box(x,y-.18,z-r-.02,w*1.56,.12,.08,a.flag?c.gold:c.light)
    for(const dir of [-1,1]){
      d.box(x+dir*.28,y+.073,z+r*.72,.16,.03,.81,c.light,-dir*.78)
      if(a.travel)d.box(x+dir*(w-.2),y+.08,z,.12,.08,2*r-.5,c.light)
    }
    if(a.flag){
      const fx=x-side*(w-.35)
      d.tube(fx,y+1.35,z,.068,.058,2.7,7,c.light)
      d.box(fx-side*.47,y+2.28,z,.98,.59,.09,s.checkpoint>=i?c.gold:c.trim,.18*sin(5*t))
      d.ball(fx,y+2.75,z,.12,.12,.12,c.gold)
    }else if(!a.travel&&!a.end){
      d.rock(x+side*(w-.45),y,z+r*.55,.56)
      if(!i)d.tree(x-side*(w-.6),y,z+.4,.79)
    }
    if(a.token){
      d.shadow(x,y+.075,z,.42,.29)
      d.pickup(x,y+1+.13*sin(t*3+i),z,t*2+i)
    }
    if(a.burst)for(let j=0;j<8;j++){
      const q=1-a.burst/.46,b=j*.785
      d.ball(x+sin(b)*q*1.52,y+.9+3*q-2*q*q,z+cos(b)*q*1.52,.07,.14,.07,c.gold)
    }
    if(a.end){
      d.ring(x,y+1.65,z,1.68,.22,s.count===s.goal?c.gold:c.dark)
      for(const dir of [-1,1]){
        d.box(x+dir*2.46,y+.78,z,.72,1.53,.72,c.rock)
        d.gem(x+dir*2.46,y+2+.16*sin(4*t),z,.46,c.trim,t)
      }
    }
    if(pad(a,p)&&p.y>=y)d.shadow(p.x,y+.09,p.z,.52,.38)
  }
  for(const b of s.bots){
    const a=s.pads[b.index]
    if(b.gone||abs(a.z-p.z)>24)continue
    const x=enemyX(a,b,t),z=enemyZ(a,b,t)
    d.shadow(x,a.y+.077,z,.52,.35)
    d.bot(x,a.y+.08*sin(4*t),z,Math.PI+.34*sin(3*t),b.sentry?c.dark:c.danger)
  }
  if(s.dash||s.shield)for(let j=0;j<6;j++){
    const angle=j*1.047+t*5
    d.ball(p.x+.77*cos(angle),p.y+.8+.43*sin(angle*2),p.z+.77*sin(angle),.08,.08,.08,c.light)
  }
  d.hero(p.x,p.y+.065,p.z,p.yaw,s.on<0?.85:hypot(s.vx,s.vz)>.2?t*12:0)
}
