// Each variant changes a single observable rule of the playable platformer.
const bug=(name,change)=>({name,wrap:mode=>({...mode,step(s,k,dt){
  if(s.phase==='playing')change(s,k,keys=>mode.step(s,keys,dt))
}})})

export default [
  bug('Airborne right steering drifts left',(s,k,step)=>{
    step(s.on<0&&k.right&&!k.left?{...k,left:true,right:false}:k)
  }),
  bug('Cannot walk backward on the ground',(s,k,step)=>{
    step(s.on>=0&&k.down?{...k,down:false}:k)
  }),
  bug('Holding jump spends the second jump automatically',(s,k,step)=>{
    if(s.on<0&&s.lift&&s.player.vy<=0)s.held=false
    step(k)
  }),
  bug('Taking off from a moving island loses the double jump',(s,k,step)=>{
    const moving=s.pads[s.on]?.travel
    step(k)
    if(moving&&s.on<0&&s.player.vy>0)s.lift=false
  }),
  bug('Dash can be chained before its cooldown ends',(s,k,step)=>{
    if(k.act&&!s.down&&!s.dash)s.cool=0
    step(k)
  }),
  bug('Simultaneous dash and jump drops the jump input',(s,k,step)=>{
    step(k.act&&k.jump&&!s.cool&&!s.down&&s.spec.dash?{...k,jump:false}:k)
  }),
  bug('A leap pressed just after walking off the edge spends the double jump',(s,k,step)=>{
    if(s.on<0&&s.grace&&k.jump)s.grace=0
    step(k)
  }),
  bug('Activated checkpoints fail to save the respawn location',(s,k,step)=>{
    const last=s.checkpoint
    step(k)
    s.checkpoint=last
  })
]

