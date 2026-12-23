// A point-to-point race. The road is sampled in world space, while steering
// uses the signed distance from its centre so the skimmer follows gentle bends.
export const controls='Finish first · W accelerate · A/D steer · S brake · Space boost · Pickups refill'

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const road=(s,z)=>12*Math.sin(s.a+z/34)+8*Math.sin(s.b+z/49)
const heading=(s,z)=>Math.atan2(road(s,z+1)-road(s,z-1),2)
const colors=['#fc5473','#36e4d7','#9781fa','#ff983d','#4db6ff','#fede6b','#c0f478','#ef79e3']

export function create(spec,level){
  let seed=(spec.seed^Math.imul(level,0x632be5ab))>>>0
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const rank=['easy','normal','hard'].indexOf(spec.difficulty)
  const top=30*spec.speed
  const gap=Math.min(138,spec.time?top*spec.time*.76/spec.target:Infinity)
  const s={spec,level,player:{x:0,y:.21,z:0,yaw:0,vy:0},t:0,phase:'playing',
    hp:spec.health,score:0,count:0,goal:spec.target,unit:'gates',note:'',until:0,
    a:random()*6.28,b:random()*6.28,gap,top,finish:spec.target*gap,
    gates:[],rivals:[],place:spec.enemies+1,velocity:0,slide:0,lane:0,fuel:1,
    boost:false,trail:false,next:0,flash:0,rank}
  s.player.x=road(s,0)
  s.player.yaw=heading(s,0)
  for(let i=0;i<spec.target;i++){
    const side=random()<.5?-4:4
    const pickup=random()<.25?0:side
    const mines=[-side]
    if(rank>0&&i>0&&random()<.2*rank+.04*level)mines.push(pickup===0?side:0)
    s.gates.push({z:(i+1)*gap,zone:(i+.62)*gap,pickup,mines,taken:false,hit:false})
  }
  for(let i=0;i<spec.enemies;i++){
    // Stagger the grid and keep speed increasing towards the front so
    // even a single open lane at a minefield cannot stack two opponents.
    const pace=.75+rank*.088+level*.006+i*.007+random()*.006
    const lane=i%3===0?-3.8:i%3===1?3.8:0
    s.rivals.push({z:6+i*5,lane,pace,velocity:0,id:i})
  }
  return s
}

function feedback(s,text){
  s.note=text
  s.until=s.t+1.35
}

function driveRival(s,r,dt){
  // Stream through the open lanes, with a different line for each driver.
  const idx=Math.min(s.goal-1,Math.floor(r.z/s.gap))
  const g=s.gates[idx]
  const lanes=[-4,0,4].filter(x=>!g.mines.includes(x))
  const path=lanes[r.id%lanes.length]
  const z=r.z-s.player.z
  let aim=path+.45*Math.sin(s.t*1.5+r.id)
  if(Math.abs(z)<8&&Math.abs(aim-s.lane)<2){
    aim=s.lane+(s.lane>0?-2.4:2.4)
  }
  r.lane+=clamp(aim-r.lane,-10*dt,10*dt)
  r.velocity=Math.min(s.top*r.pace,r.velocity+s.top*.8*dt)
  r.z+=r.velocity*dt
}

export function step(s,k,dt){
  if(s.phase!=='playing')return
  s.t+=dt
  if(s.t>=s.until)s.note=''
  const p=s.player
  s.flash=Math.max(0,s.flash-dt)
  s.trail=s.rivals.some(r=>r.z>p.z+3&&r.z<p.z+12&&Math.abs(r.lane-s.lane)<1.9)
  s.boost=!!(k.jump||k.act)&&!k.down&&s.fuel>0
  if(s.boost)s.fuel=Math.max(0,s.fuel-dt*.24)
  const max=s.top*(s.boost?1.4:s.trail?1.09:1)
  const go=k.up||s.boost
  const accel=k.down?-1.7:!go?-.39:s.velocity>max?-.67:s.boost?1.45:.88
  s.velocity=clamp(s.velocity+s.top*accel*dt,0,accel>0?max:s.top*1.4)
  const before=road(s,p.z)
  p.z+=s.velocity*dt
  const turn=(k.right?1:0)-(k.left?1:0)
  s.slide+=(turn*16*Math.min(1,s.velocity/9)-s.slide)*Math.min(1,8*dt)
  s.lane+=s.slide*dt-(road(s,p.z)-before)*.37
  if(Math.abs(s.lane)>6.35){
    const side=Math.sign(s.lane)
    s.lane=side*6.28
    s.slide=-side*7
    s.velocity*=.74
    s.flash=.18
    feedback(s,'Rail strike')
  }
  const g=s.gates[s.next]
  if(g&&p.z>=g.zone){
    s.next++
    if(Math.abs(g.pickup-s.lane)<1.75){
      g.taken=true
      s.fuel=Math.min(1,s.fuel+.58)
      s.score+=150
      feedback(s,'Boost charged')
    }else if(g.mines.some(x=>Math.abs(x-s.lane)<1.75)){
      g.hit=true
      s.hp--
      s.flash=.5
      s.velocity*=.42
      feedback(s,'Mine hit · '+s.hp+' HP')
    }
  }
  p.x=road(s,p.z)+s.lane
  p.y=.21+.055*Math.sin(s.t*5)
  p.yaw=heading(s,p.z)+s.slide*.022
  for(const r of s.rivals)driveRival(s,r,dt)
  s.place=1+s.rivals.filter(r=>r.z>p.z).length
  if(s.hp<=0||s.spec.time&&s.t>=s.spec.time){s.phase='lost';return}
  if(p.z>=s.gates[s.count].z){
    s.count++
    s.score+=250
    feedback(s,'Checkpoint')
    if(s.count===s.goal){
      s.phase=s.place===1?'won':'lost'
      s.score+=s.place===1?500+s.hp*50:0
      s.note=s.place===1?'First place':'Finished #'+s.place
    }
  }
}

export function pilot(s){
  const aim=s.gates[s.next]?.pickup??0
  const error=aim-s.lane-s.slide*.115
  return {up:true,jump:true,left:error<-.12,right:error>.12}
}

export function view(s){
  const z=s.player.z,x=s.lane
  return {eye:[road(s,z-10)+x*.87,5.4+s.flash*.32,z-10],
    look:[road(s,z+11)+x*.4,.65,z+11],fov:58+s.velocity/s.top*5}
}

function gate(s,d,g){
  const {p}=d,z=g.z,x=road(s,z),a=heading(s,z)
  const finish=z===s.finish
  const tone=finish?p.gold:p.trim
  for(const side of [-1,1]){
    d.box(x+side*7.65,2.9,z,.54,6,.86,p.dark,a)
    d.box(x+side*7.31,3,z,.18,4,.65,tone,a)
    d.box(x+side*7.65,6.6,z,.13,2,.13,p.light)
    d.box(x+side*8.46,7.15,z,1.65,.9,.13,tone)
  }
  d.box(x,5.86,z,16,.91,1.1,p.dark)
  d.box(x,5.38,z,15,.13,.95,tone)
  if(finish){
    for(let i=0;i<18;i++)d.box(x+(i-8.5)*.8,5.86+(i%2-.5)*.4,z-.56,.8,.42,.08,p.light)
  }else{
    for(let i=-1;i<=1;i++)d.box(x+1.3*i,5.9,z-.56,.8,.38,.1,tone,0,0,.26)
  }
  d.box(x,.042,z,14,.02,.38,tone)
}

function zone(s,d,g){
  const {p}=d,z=g.zone,x=road(s,z),a=heading(s,z)
  if(!g.taken){
    for(let i=0;i<3;i++){
      const at=z-1.6*i
      d.box(road(s,at)+g.pickup,.048,at,2.6,.02,.55,p.gold,a)
    }
    d.pickup(x+g.pickup,1.22+.16*Math.sin(s.t*4),z,s.t*2)
  }
  if(!g.hit)for(const lane of g.mines){
    const y=.86+.15*Math.sin(5*s.t+lane)
    d.shadow(x+lane,.06,z,1.1,1.1)
    d.ball(x+lane,y,z,.94,.76,.94,p.dark)
    d.tube(x+lane,y,z,1.05,1.05,.23,8,p.danger,s.t)
    d.tube(x+lane,y+.73,z,.35,.28,.33,6,p.danger)
    d.box(x+lane,.049,z-1.88,2.4,.02,.2,p.danger,a)
  }
}

export function paint(s,d){
  const {p}=d,z=s.player.z
  d.box(0,-2.36,z+54,350,.4,250,p.water)
  const start=Math.floor(z/6)-2
  for(let i=start;i<start+19;i++){
    const at=i*6,x=road(s,at),a=heading(s,at)
    const depth=6/Math.cos(a)+.85
    d.box(x,-.48+(i%2)*.002,at,15,.96,depth,p.path,a)
    for(const side of [-1,1]){
      d.box(x+7*side,.02,at,.52,.025,depth,i%2?p.light:p.trim,a)
      d.box(x+7.61*side,.13,at,.49,.42,depth,p.dark,a)
      if(i%3===0){
        d.box(x+7.6*side,.8,at,.24,1.54,.24,p.trim)
        d.box(x+7.6*side,1.57,at,.38,.24,.38,p.light)
      }
    }
    if(i%2===0){
      for(const lane of [-2,2])d.box(x+lane,.025,at,.1,.02,2.4,p.light,a)
      d.box(x,-1.47,at,9,2,2,p.rock,a)
    }
    const side=i%2?1:-1
    const scale=1.2+.65*Math.sin(i*17+s.a)
    const edge=x+side*(14+scale*3)
    d.tube(edge,-1.8,at,8,6,3.8,7,p.ground,a)
    if(i%3===0)d.tree(edge,0,at,scale)
    else d.rock(edge,0,at,scale*2.7)
    if(i%5===0){
      // Wind beacons mark the outside islands.
      const hub=12*scale
      d.tube(edge,hub/2,at,.65,.25,hub,6,p.light)
      for(let j=0;j<3;j++){
        const angle=s.t+i+j*Math.PI*2/3
        d.box(edge-2*Math.sin(angle),hub+2*Math.cos(angle),at-.55,.42,4,.23,p.light,0,0,angle)
      }
      d.ball(edge,hub,at-.75,.66,.66,.66,p.trim)
    }
  }
  for(const g of s.gates){
    if(g.z>z-9&&g.z<z+91)gate(s,d,g)
    if(g.zone>z-8&&g.zone<z+91)zone(s,d,g)
  }
  for(const r of s.rivals)if(r.z>z-5&&r.z<z+90){
    const x=road(s,r.z)+r.lane
    d.shadow(x,.06,r.z,1.1,1.95)
    d.car(x,.17,r.z,heading(s,r.z),colors[r.id])
  }
  const h=s.player
  d.shadow(h.x,.06,z,1.18,2.1)
  d.car(h.x,h.y,z,h.yaw,s.flash>0?p.danger:s.spec.color)
  if(s.boost||s.trail)for(const side of [-1,1]){
    const a=h.yaw
    d.ball(h.x-2*Math.sin(a)+side*.6*Math.cos(a),.58,z-2*Math.cos(a)-side*.6*Math.sin(a),
      .17,.16,s.boost?1.2:.67,s.boost?p.gold:p.trim,a)
  }
}
