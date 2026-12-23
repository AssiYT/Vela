// Pair two legal action sequences from the same spawn. A successful speedrun
// can completely miss a broken optional move. These tests run without a model.
export function checkControls(mode,spec,level=1){
  const checks=[]
  const verify=(condition,detail)=>{
    if(!condition)throw Error('Control check failed · '+detail)
    checks.push(detail)
  }
  const action=(n,key={},next)=>{
    const state=mode.create({...spec},level)
    const advance=k=>{
      if(state.phase!=='playing')throw Error('The game ended before the control check.')
      mode.step(state,k,1/60)
    }
    if(spec.mode==='race')for(let i=0;i<20;i++)advance({up:true})
    for(let i=0;i<n;i++)advance(next?.(i)||key)
    return state
  }
  const coast=action(6)
  const straight=action(6,{up:true})
  const throttle=spec.mode==='race'
  const left=action(6,{left:true,up:throttle})
  const right=action(6,{right:true,up:throttle})
  const center=throttle?straight:coast
  verify(left.player.x<center.player.x,'left')
  verify(right.player.x>center.player.x,'right')
  verify(straight.player.z>coast.player.z,'forward')
  if(throttle){
    const braking=action(6,{down:true})
    const boost=action(6,{jump:true})
    verify(straight.velocity>coast.velocity,'accelerate')
    verify(braking.velocity<coast.velocity&&braking.velocity>=0,'brake')
    verify(boost.velocity>straight.velocity,'boost')
    verify(boost.fuel<coast.fuel&&boost.fuel>=0,'boost fuel')
    return checks
  }
  verify(action(6,{down:true}).player.z<coast.player.z,'backward')
  const dash=action(6,{up:true,act:true})
  if(spec.dash){
    verify(dash.player.z>straight.player.z,'dash distance')
    verify(dash.cool>straight.cool,'dash cooldown')
    if(spec.mode==='arena')verify(dash.shield>straight.shield,'dash shield')
  }else verify(dash.player.z===straight.player.z&&dash.cool===straight.cool,'dash disabled')
  if(spec.mode==='arena'){
    const fire=action(3,{jump:true})
    verify(fire.shots.some(s=>s.id>=0)&&!coast.shots.some(s=>s.id>=0),'fire')
  }else{
    const first=action(23,{jump:true})
    const second=action(23,{},i=>({jump:i===0||i===15}))
    verify(first.player.y>coast.player.y,'jump')
    if(spec.mode==='platform'&&spec.doubleJump)verify(second.player.y>first.player.y,'second jump')
    else verify(second.player.y===first.player.y,'no extra jump')
    const landed=action(65,{},i=>({jump:i===0}))
    verify(landed.player.y===coast.player.y&&landed.player.vy===0,'landing')
  }
  return checks
}

