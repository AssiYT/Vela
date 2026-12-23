// Each variant changes one live driving mechanic.
function variant(name, drive) {
  return {name, wrap: mode => ({
    ...mode,
    step(s,k,dt) {
      if (s.phase !== 'playing') return
      drive(s,k,(keys=k)=>mode.step(s,keys,dt))
    }
  })}
}

export default [
  variant('Left steering cuts out at cruising speed', (s,k,step) => {
    step(s.velocity >= .8*s.top ? {...k,left:false} : k)
  }),
  variant('Steering stays locked after releasing a turn', (s,k,step) => {
    if (!k.left && !k.right && Math.abs(s.slide)>6)
      step({...k,left:s.slide<0,right:s.slide>0})
    else step()
  }),
  variant('Braking with throttle held keeps accelerating', (s,k,step) => {
    step(k.up ? {...k,down:false} : k)
  }),
  variant('Boost burns fuel without raising top speed', (s,k,step) => {
    step()
    if (s.boost) s.velocity=Math.min(s.velocity,s.top)
  }),
  variant('Boost pickups fail to refill the tank', (s,k,step) => {
    const fuel=s.fuel, gate=s.gates[s.next]
    step()
    if (gate?.taken) s.fuel=Math.min(fuel,s.fuel)
  }),
  variant('A rail strike permanently disables boost', (s,k,step) => {
    step(s.jammed ? {...k,jump:false,act:false} : k)
    if (s.note==='Rail strike') s.jammed=true
  }),
  variant('Mines drain two hull points per hit', (s,k,step) => {
    const hp=s.hp
    step()
    if (s.hp<hp && s.hp>0 && --s.hp===0) s.phase='lost'
  }),
  variant('Stage two rivals jump forward when you cross a checkpoint', (s,k,step) => {
    const passed=s.count
    step()
    if (s.level===2 && s.count>passed && s.phase==='playing')
      for (const r of s.rivals) r.z+=s.gap*.25
  })
]

