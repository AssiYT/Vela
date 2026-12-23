// Single-rule mutations, applied independently to an unmodified arena.
const bug=(name,mutate)=>({name,wrap:mode=>({...mode,step(s,k,dt){
  if(s.phase==='playing')mutate(s,k,dt,mode.step)
}})})

export default [
  bug('Left strafe ignored while firing',(s,k,dt,step)=>{
    step(s,k.jump?{...k,left:false}:k,dt)
  }),
  bug('Down moves forward instead of back',(s,k,dt,step)=>{
    step(s,k.down?{...k,up:true,down:false}:k,dt)
  }),
  bug('Dash cooldown bypassed by releasing the key',(s,k,dt,step)=>{
    if(!k.act)s.cool=0
    step(s,k,dt)
  }),
  bug('Repair pack consumed without restoring health',(s,k,dt,step)=>{
    const hp=s.hp
    step(s,k,dt)
    if(s.hp>hp)s.hp=hp
  }),
  bug('Firing requires repeated taps instead of holding Space',(s,k,dt,step)=>{
    step(s,{...k,jump:k.jump&&!s.trigger},dt)
    s.trigger=!!k.jump
  }),
  bug('Enemy projectiles expire after one tick',(s,k,dt,step)=>{
    s.shots=s.shots.filter(q=>q.id>=0)
    step(s,k,dt)
  }),
  bug('Moving cancels damage protection immediately after a hit',(s,k,dt,step)=>{
    if(s.walking&&s.shield>.32)s.shield=0
    step(s,k,dt)
  }),
  bug('Holding fire keeps resetting the between-wave timer',(s,k,dt,step)=>{
    if(!s.foes.length&&k.jump)s.wait=.7
    step(s,k,dt)
  })
]

