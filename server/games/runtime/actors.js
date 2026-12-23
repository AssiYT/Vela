// All model coordinates are measured from the feet, facing local +Z.
export function addActors(d,spec){
  const {p}=d, paint=spec.color
  const ink='#172337',glass='#244560',ice='#75f4ff',cream='#fff0ce',ember='#ed6031'
  const half=Math.PI/2, sides=[-1,1]
  function rig(x,y,z,yaw){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    return {
      box(a,b,f,w,h,l,color,pitch=0,roll=0){
        d.box(x+c*a+s*f,y+b,z+c*f-s*a,w,h,l,color,yaw,pitch,roll)
      },
      ball(a,b,f,w,h,l,color,pitch=0,roll=0){
        d.ball(x+c*a+s*f,y+b,z+c*f-s*a,w,h,l,color,yaw,pitch,roll)
      },
      tube(a,b,f,r,t,h,n,color,pitch=0,roll=0){
        d.tube(x+c*a+s*f,y+b,z+c*f-s*a,r,t,h,n,color,yaw,pitch,roll)
      }
    }
  }

  d.hero=(x,y,z,yaw,walk=0)=>{
    const {box,ball,tube}=rig(x,y,z,yaw)
    const stride=Math.sin(walk),bob=walk ? .048*Math.abs(stride) : .012*Math.sin(3*d.t)
    const fox=spec.avatar==='fox',robot=spec.avatar==='robot'
    if(spec.avatar==='rover'){
      // Wide wheels, raised camera mast and a pair of folding solar panels.
      box(0,.35,0,.78,.28,1.08,ink)
      box(0,.57,0,.84,.29,.98,paint)
      for(const i of sides){
        for(const j of [-1,0,1]){
          tube(i*.45,.195,j*.41,.196,.196,.2,9,ink,0,half)
          tube(i*.55,.195,j*.41,.11,.11,.035,6,cream,0,half)
        }
        box(i*.38,.76,-.15,.42,.055,.59,glass,0,i*.22)
        box(i*.23,.57,-.5,.18,.1,.04,p.danger)
      }
      tube(0,1+bob,.15,.07,.07,.62,6,ink)
      box(0,1.35+bob,.15,.6,.34,.32,cream)
      box(0,1.35+bob,.31,.52,.24,.065,ink)
      for(const i of sides)ball(i*.14,1.36+bob,.36,.078,.078,.04,ice)
      box(0,1.36+bob,-.02,.35,.08,.04,paint)
      return
    }

    // Alternate foot lift and shoulder swing. Let the pack follow the torso.
    const h=.68+bob,head=h+.51
    for(const i of sides){
      const step=i*stride
      box(i*.15,.3+bob,.075*step,.18,.4,.21,ink,-.4*step)
      box(i*.15,.11+.105*Math.max(0,step),.045+.19*step,.215,.21,.33,fox?ink:cream)
      box(i*.345,h,-.09*step,.17,.42,.22,fox?ember:paint,.5*step, i*.14)
      ball(i*.38,h-.21,-.19*step,.11,.13,.12,ink)
    }
    tube(0,h,0,.29,.34,.54,8,paint)
    box(0,h,-.29,.43,.42,.22,ink)
    box(0,h,-.408,.32,.28,.05,fox?'#a8502e':cream)
    box(0,h+.04,-.44,.21,.075,.035,fox?p.gold:ice)
    if(fox){
      ball(0,head,0,.43,.34,.36,ember)
      for(const i of sides){
        tube(i*.24,head+.265,0,.165,.025,.36,4,ember,0,-i*.21)
        ball(i*.158,head+.02,.32,.048,.077,.04,ink)
        ball(i*.096,head-.1,.32,.16,.11,.12,cream)
      }
      ball(0,head-.05,.436,.075,.052,.04,ink)
      tube(0,h+.245,0,.4,.36,.115,9,paint)
      const swish=.14*Math.sin(d.t*4)
      ball(swish,.39,-.61,.18,.17,.41,ember,.39)
      ball(swish,.56,-.92,.13,.13,.19,cream,.52)
    }else{
      if(robot){
        box(0,head,0,.78,.54,.6,cream)
        box(0,head,.29,.69,.38,.09,ink)
        tube(.2,head+.36,-.09,.025,.025,.23,5,ink)
        ball(.2,head+.49,-.09,.077,.077,.077,p.gold)
        for(const i of sides)box(i*.14,head,.343,.08,.163,.03,ice)
      }else{
        ball(0,head,0,.435,.42,.408,cream)
        ball(0,head,.115,.45,.315,.385,glass)
        box(.12,head+.1,.445,.18,.047,.05,ice)
        box(0,head,-.367,.12,.32,.09,paint)
      }
      for(const i of sides)tube(i*.41,head,0,.125,.125,.075,8,paint,0,half)
    }
  }

  d.car=(x,y,z,yaw,color=paint)=>{
    const {box,ball,tube}=rig(x,y,z,yaw)
    box(0,.33,0,1.48,.29,3.38,ink)
    box(0,.57,.03,1.56,.36,3.18,color)
    box(0,.73,1.1,1.48,.14,1.05,color,.11)
    ball(0,.77,-.12,.68,.46,1.03,glass)
    box(0,1.148,-.16,.85,.1,.72,color)
    for(const i of sides){
      for(const j of sides){
        tube(.76*i,.34,j*1.04,.34,.34,.28,10,ink,0,half)
        tube(.9*i,.34,j*1.04,.185,.185,.034,8,cream,0,half)
      }
      box(.48*i,.575,1.642,.42,.12,.064,ice)
      box(.48*i,.575,-1.59,.48,.125,.084,'#ff314e')
      box(.44*i,.83,-1.34,.075,.38,.18,ink)
      box(.73*i,.43,0,.17,.11,1.32,cream)
      box(.215*i,.765,1.1,.105,.102,1.035,cream,.11)
    }
    box(0,1,-1.36,1.78,.09,.38,ink,-.12)
    box(0,.995,-1.55,1.76,.055,.042,color)
  }

  d.bot=(x,y,z,yaw,color=p.danger)=>{
    const {box,ball,tube}=rig(x,y+.05*Math.sin(5*d.t+x),z,yaw)
    ball(0,.65,0,.47,.38,.41,ink)
    tube(0,.904,0,.465,.26,.23,6,color)
    box(0,.64,.34,.55,.205,.152,glass)
    box(0,.64,.422,.37,.075,.034,'#ffed9c')
    for(const i of sides){
      tube(.47*i,.62,0,.17,.212,.31,6,color)
      tube(.47*i,.424,0,.086,.152,.108,6,ice)
      box(.47*i,.8,0,.11,.08,.36,ink)
    }
  }

  d.tree=(x,y,z,scale=1)=>{
    const turn=x*1.37+z*2.9
    const {tube,ball}=rig(x,y,z,turn),s=scale*(1+.1*Math.sin(turn))
    if(spec.theme==='dunes'){
      tube(0,2.1*s,0,.44*s,.32*s,4.2*s,7,p.leaf)
      for(const i of sides){
        const h=(2+.44*i)*s
        tube(i*.56*s,h,0,.24*s,.24*s,1.23*s,6,p.leaf,0,half)
        tube(i*1.08*s,h+.66*s,0,.25*s,.18*s,1.67*s,6,p.leaf)
      }
      ball(0,4.22*s,0,.34*s,.24*s,.34*s,ember)
    }else if(spec.theme==='coast'){
      tube(0,2*s,0,.31*s,.15*s,4.2*s,7,p.bark)
      for(let i=0;i<5;i++){
        const a=turn+i*2*Math.PI/5
        d.ball(x+s*Math.sin(a),y+3.99*s,z+s*Math.cos(a),.58*s,.28*s,1.57*s,
          i%2?p.grass:p.leaf,a,.34)
      }
    }else if(spec.theme==='lunar'){
      for(const i of [-1,0,1]){
        const h=i?2.45+i*.4:4.7
        tube(i*.91*s,h*s*.43,0,.7*s,.08*s,h*s,5,i?p.light:p.trim,0,-i*.45)
      }
      ball(0,.42*s,0,1.35*s,.62*s,1.15*s,p.rock)
    }else{
      tube(0,1.35*s,0,.34*s,.2*s,2.7*s,7,p.bark)
      if(spec.theme==='grove'){
        ball(0,3.86*s,0,1.4*s,1.68*s,1.46*s,p.leaf)
        ball(-s,3.28*s,0,s,1.29*s,s,p.grass)
        ball(.97*s,3.33*s,.4*s,1.12*s,1.16*s,.97*s,p.leaf)
      }else{
        for(let i=0;i<3;i++)tube(0,(2.43+i*.97)*s,0,(1.59-.32*i)*s,.045*s,2.24*s,7,
          i===2?(spec.theme==='frost'?'#f4fcff':p.trim):i?p.leaf:p.dark)
      }
    }
  }
  d.rock=(x,y,z,s=1)=>{
    const a=2*x-z
    d.ball(x,y+.3*s,z,.89*s,(.75+.16*Math.cos(a))*s,.7*s,p.rock,a)
    d.ball(x+.54*s,y+.18*s,z+.31*s,.46*s,.5*s,.42*s,p.dark,a+1)
  }

  const item=spec.collectible.toLowerCase()
  d.pickup=(x,y,z,a=0)=>{
    const {tube,box,ball}=rig(x,y,z,a)
    if(/star|sun/.test(item)){
      for(let i=0;i<5;i++){
        const t=i*2*Math.PI/5
        tube(-.25*Math.sin(t),.25*Math.cos(t),0,.19,.018,.4,4,p.gold,0,t)
      }
      ball(0,0,0,.207,.207,.18,cream)
    }else if(/coin|token|medal|disc/.test(item)){
      tube(0,0,0,.41,.41,.124,10,p.gold,half)
      tube(0,0,0,.29,.29,.14,10,cream,half)
      box(0,0,0,.174,.174,.16,p.gold,0,.79)
    }else if(/heart/.test(item)){
      for(const i of sides)ball(i*.124,0,0,.22,.38,.15,'#ff4464',0,-i*.56)
    }else if(/key/.test(item)){
      tube(0,.205,0,.215,.215,.135,6,p.gold,half)
      box(0,-.17,0,.11,.47,.105,p.gold)
      box(.1,-.34,0,.22,.102,.105,p.gold)
    }else{
      d.gem(x,y,z,.42,p.gold,a)
      tube(0,0,0,.26,.26,.058,6,cream)
    }
  }
}
