// Independent gameplay mutations. Run each against a fresh quest state.
function mutation(name,change){
  return {name,wrap:mode=>({...mode,step(s,k,dt){
    if(s.phase==='playing')change(s,k,dt,mode.step)
  }})}
}

export default [
  mutation('Backward diagonals ignore horizontal steering',(s,k,dt,step)=>{
    step(s,k.down?{...k,left:false,right:false}:k,dt)
  }),
  mutation('Left and right are swapped on stage two',(s,k,dt,step)=>{
    step(s,s.level===2?{...k,left:k.right,right:k.left}:k,dt)
  }),
  mutation('Jump consumes a heart even away from enemies',(s,k,dt,step)=>{
    const jumped=k.jump&&!s.jumpHeld&&s.player.y===0
    step(s,k,dt)
    if(jumped&&s.hp>1)s.hp--
  }),
  mutation('Dash cooldown pauses while walking',(s,k,dt,step)=>{
    const before=s.cool
    step(s,k,dt)
    if(before&&!s.dash&&(k.up||k.down||k.left||k.right))s.cool=before
  }),
  mutation('Holding jump automatically bounces on landing',(s,k,dt,step)=>{
    if(!s.player.y)s.jumpHeld=false
    step(s,k,dt)
  }),
  mutation('Dashing cancels an ascending jump',(s,k,dt,step)=>{
    const previous=s.dash
    step(s,k,dt)
    if(!previous&&s.dash&&s.player.vy>0)s.player.vy=0
  }),
  mutation('Sentry hits have no recovery immunity',(s,k,dt,step)=>{
    s.flash=0
    step(s,k,dt)
  }),
  mutation('Sentries stop moving whenever the player stands still',(s,k,dt,step)=>{
    if(k.left||k.right||k.up||k.down||s.dash)return step(s,k,dt)
    const poses=s.sentries.map(bot=>({...bot}))
    step(s,k,dt)
    s.sentries=poses
  })
]

