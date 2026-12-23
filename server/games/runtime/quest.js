// The outer causeway is safe. Cut through the patrolled court to save time.
export const controls='WASD / arrows move · Space jumps · Follow the gold compass'
const tau=Math.PI*2
const {sin,cos,hypot,atan2}=Math
const polar=(a,r)=>({x:sin(a)*r,z:cos(a)*r})
const distance=(p,q)=>hypot(p.x-q.x,p.z-q.z)
const gate={x:0,z:11}

export function create(spec,level){
  let seed=(spec.seed+level*9973)%2147483647||1
  const rand=()=> (seed=seed*16807%2147483647)/2147483647
  const count=spec.target
  const treasures=Array.from({length:count},(_,i)=>{
    const a=Math.PI+(i?(i+rand()*.28-.14)*tau/count:.17)
    return {...polar(a,8.5+rand()-.5),a,taken:false}
  })
  const sentries=Array.from({length:spec.enemies},(_,i)=>{
    const a=(i+rand()*.35)*tau/spec.enemies
    const r=3+rand()*2.2
    const speed=(i%2?-1:1)*(.52+rand()*.26)*(spec.difficulty==='easy'?.68:spec.difficulty==='hard'?1.36:1)*(1+.05*(level-1))
    return {...polar(a,r),a,r,speed}
  })
  const scenery=Array.from({length:24},(_,i)=>{
    const a=i*tau/24
    return {...polar(a,17+rand()*8),a,h:1.6+rand()*6,r:2.2+rand()*3.8}
  })
  return {spec,level,player:{x:0,y:0,z:-11.9,yaw:0,vy:0},t:0,phase:'playing',
    hp:spec.health,score:0,count:0,goal:count,unit:spec.collectible,note:'',
    treasures,sentries,scenery,walk:0,flash:0,cool:0,dash:0,notice:0,jumpHeld:false,actHeld:false}
}

function message(s,text){
  s.note=text
  s.notice=1.5
}

function target(s){
  let best=gate,range=Infinity
  for(const item of s.treasures){
    if(item.taken)continue
    const r=distance(item,s.player)
    if(r<range){best=item;range=r}
  }
  return best
}

export function step(s,k,dt){
  if(s.phase!=='playing')return
  s.t+=dt
  if(s.spec.time&&s.t>=s.spec.time-1e-8){
    s.phase='lost';s.note='Time ran out';return
  }
  const p=s.player
  for(const key of ['notice','flash','cool','dash'])s[key]=Math.max(0,s[key]-dt)
  if(!s.notice)s.note=''
  const x=+!!k.right-+!!k.left,z=+!!k.up-+!!k.down
  if(!s.dash&&(x||z))p.yaw=atan2(x,z)
  if(k.jump&&!s.jumpHeld&&p.y===0)p.vy=8.7
  if(s.spec.dash&&k.act&&!s.actHeld&&!s.cool){
    s.dash=.18;s.cool=1.3
  }
  s.actHeld=!!k.act;s.jumpHeld=!!k.jump
  p.vy-=22*dt
  p.y=Math.max(0,p.y+p.vy*dt)
  if(!p.y)p.vy=0
  const stride=(s.dash?17:x||z?6.6:0)*s.spec.speed*dt
  p.x+=sin(p.yaw)*stride;p.z+=cos(p.yaw)*stride
  const bound=Math.max(1,hypot(p.x,p.z)/12.6)
  p.x/=bound;p.z/=bound
  s.walk=stride&&!p.y?s.t*12:0
  for(const bot of s.sentries){
    bot.a+=bot.speed*dt
    const wave=sin(s.t*1.35+bot.r)*.72
    Object.assign(bot,polar(bot.a,bot.r+wave))
    if(!s.flash&&!s.dash&&p.y<1.12&&distance(bot,p)<1.07){
      s.hp--;s.flash=1.8
      if(s.hp<=0){s.phase='lost';s.note='Caught by a sentry';return}
      message(s,'Jump over the sentries!')
    }
  }
  for(const item of s.treasures){
    if(!item.taken&&distance(item,p)<1.25){
      item.taken=true;s.count++;s.score+=100
      message(s,s.count===s.goal?'Portal open! Follow the compass':'+100')
    }
  }
  const near=distance(p,gate)<1.45
  if(near&&s.count===s.goal){
    s.phase='won';s.score+=250;s.note='Through the portal!'
  }else if(near&&!s.near)message(s,'Collect all '+s.unit+' first')
  s.near=near
}

// Follow the outside curve instead of running a chord through the patrol.
export function pilot(s){
  const p=s.player,angle=atan2(p.x,p.z)
  let ahead=tau,goal=gate
  for(const item of s.treasures){
    if(item.taken)continue
    const delta=(item.a-angle+tau)%tau
    if(delta<ahead){ahead=delta;goal=item}
  }
  if(goal===gate)ahead=atan2(-sin(angle),cos(angle))
  const aim=Math.abs(ahead)>.38?polar(angle+Math.sign(ahead)*.34,8.65):goal
  const x=aim.x-p.x,z=aim.z-p.z
  return {up:z>Math.abs(x)*.4,down:-z>Math.abs(x)*.4,right:x>Math.abs(z)*.4,left:-x>Math.abs(z)*.4}
}

export function view(s){
  const {x,z}=s.player
  return {eye:[x,8,z-10.6],look:[x,.6,z+1.6],fov:54}
}

function compass(s,d){
  // Keep the marker close to the hero, visible on narrow screens. Draw
  // its points in the camera plane so it also reads when heading south.
  const p=s.player,q=target(s),a=atan2(q.x-p.x,q.z-p.z)
  const rise=.7+.06*sin(s.t*4)
  for(let i=-3;i<=3;i++){
    const side=i*.13,fwd=rise-Math.abs(i)*.12
    const x=p.x+cos(a)*side+sin(a)*fwd
    const h=cos(a)*fwd-sin(a)*side
    const y=p.y+2.55+h*.85,z=p.z+h*.52
    d.ball(x,y-.05,z,.135,.135,.135,d.p.dark)
    d.ball(x,y+.045,z-.07,.108,.108,.108,d.p.gold)
  }
}

export function paint(s,d){
  const {p}=d,t=s.t,hero=s.player
  const open=s.count===s.goal
  const near=(o,r)=>o.z>hero.z-5&&distance(hero,o)<r
  // Layered basalt coast, distant spires and drifting ripples.
  d.box(0,-2.16,0,120,.35,120,p.water)
  for(const o of s.scenery){
    if(!near(o,38))continue
    d.tube(o.x,-2,o.z,o.r*1.5,o.r*.65,o.h*2,6,p.rock,o.a)
    d.tube(o.x,o.h-2,o.z,o.r*.7,o.r*.4,.65,6,p.grass,o.a)
    if(o.h<4.8&&o.z>=hero.z+1&&distance(hero,o)<28)d.tree(o.x,o.h-1.7,o.z,o.r*.24)
    const v=polar(o.a,15+.38*sin(t+o.h))
    d.box(v.x,-1.94,v.z,1.3,.04,.12,p.light,o.a)
  }
  d.tube(0,-1.25,0,15,13.7,2.1,12,p.rock)
  d.tube(0,-.18,0,13.8,13.8,.36,12,p.grass)
  // Concentric rings of paving stones, with compass marks at the center.
  for(let i=0;i<36;i++){
    const a=tau*i/36
    const v=polar(a,8.5)
    if(near(v,24))d.box(v.x,.009,v.z,1.57,.026,2.75,i%3?p.path:p.ground,a)
    const rim=polar(a,12.96)
    if(!near(rim,24)||i===0)continue
    if(i%3===0&&rim.z>hero.z+.6)d.tree(rim.x,-.14,rim.z,.64+.13*sin(i))
    else {
      d.rock(rim.x,-.13,rim.z,.44)
      const tuft=polar(a+.05,12.68)
      d.tube(tuft.x,.21,tuft.z,.24,.05,.51,5,p.leaf,a)
    }
  }
  d.tube(0,.01,0,2.2,2.2,.03,12,p.path)
  for(let i=0;i<8;i++){
    const a=tau*i/8
    const ray=polar(a,1.25)
    d.box(ray.x,.035,ray.z,.22,.025,i%2?1.35:2.8,p.trim,a)
  }
  // The gate fills with light as the last relic is recovered.
  const z=gate.z
  for(const side of [-1,1]){
    const x=side*2.15
    d.tube(x,1.6,z,.6,.35,3.2,6,p.rock)
    d.tube(x,3.18,z,.54,.54,.2,6,p.trim)
    d.gem(x,3.84+.1*sin(t*3),z,.46,open?p.gold:p.dark,t)
  }
  d.ring(0,1.96,z,1.96,.28,p.dark)
  d.ring(0,1.96,z-.13,1.93,.11,open?p.gold:p.trim)
  if(open)d.ball(0,1.96,z,1.82,1.82,.12,p.light)
  for(let i=0;i<s.goal;i++){
    const a=(i-(s.goal-1)/2)*Math.PI/s.goal
    d.ball(2.01*sin(a),1.96+2.01*cos(a),z-.29,.15,.15,.15,i<s.count?p.gold:p.dark)
  }
  for(const o of s.treasures){
    if(!near(o,24))continue
    d.tube(o.x,.04,o.z,.71,.64,.06,8,o.taken?p.trim:p.dark)
    if(o.taken)continue
    d.tube(o.x,.08,o.z,.48,.42,.055,8,p.gold)
    d.pickup(o.x,1.05+.14*sin(t*3+o.a),o.z,t*2+o.a)
    for(let i=0;i<3;i++){
      const a=i*tau/3+t*2
      d.ball(o.x+.63*cos(a),.8+.41*sin(a*2),o.z+.63*sin(a),.075,.075,.075,p.gold)
    }
  }
  for(const bot of s.sentries){
    if(!near(bot,20))continue
    d.shadow(bot.x,.05,bot.z,.85,.85)
    for(let i=0;i<4;i++){
      const a=t*3+i*tau/4
      d.box(bot.x+sin(a),.055,bot.z+cos(a),.54,.06,.12,p.danger,a)
    }
    d.bot(bot.x,.25+.13*sin(bot.a+t*4),bot.z,bot.a+Math.sign(bot.speed)*Math.PI/2,p.danger)
  }
  const {x,y,yaw}=hero
  d.shadow(x,.095,hero.z,.56,.45)
  if(!s.flash||Math.floor(t*12)%2===0)d.hero(x,y,hero.z,yaw,s.walk)
  if(s.dash)for(let i=1;i<=5;i++)
    d.ball(x-i*.37*sin(yaw),y+.69,hero.z-i*.37*cos(yaw),.4/i,.5/i,.4/i,p.light)
  if(s.phase==='playing')compass(s,d)
}
