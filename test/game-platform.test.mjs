import {test} from 'node:test'
import assert from 'node:assert/strict'
import {create,step,pilot,paint,view} from '../server/games/runtime/platform.js'
import {addActors} from '../server/games/runtime/actors.js'
const spec={seed:42,speed:1,target:7,enemies:4,difficulty:'normal',health:3,collectible:'orbs',time:0,doubleJump:false,dash:false}
const dt=1/60

test('ordinary input reaches the portal across seed, pace and difficulty extremes',()=>{
  const fails=[]
  let worst=0
  for(let i=0;i<Number(process.env.PLATFORM_SEEDS||360);i++){
    const seed=1+i*73961
    const options={...spec,seed,difficulty:['easy','normal','hard'][i%3],target:i%4?12:3+(i%11)%10,
      speed:[.75,1,1.4,.75+.65*((i*71)%257)/257][Math.floor(i/3)%4],time:30,enemies:8,health:1}
    const s=create(options,1+(i%5))
    for(let j=0;j<1802&&s.phase==='playing';j++)step(s,pilot(s),dt)
    if(s.phase!=='won')fails.push([i,s.last,s.count,s.t.toFixed(1),s.player.x.toFixed(2),s.player.z.toFixed(2)])
    worst=Math.max(worst,s.t)
  }
  assert.equal(fails.length,0,JSON.stringify(fails.slice(0,8)))
  assert.ok(worst<30)
})

test('coyote jump, edge-triggered extra lift and buffered jump',()=>{
  const s=create({...spec,doubleJump:true,dash:true},1)
  for(let i=0;i<80&&s.on===0;i++)step(s,{up:true},dt)
  assert.equal(s.on,-1)
  step(s,{jump:true,act:true},dt)
  assert.ok(s.player.vy>9&&s.dash>0)
  for(let i=0;i<10;i++)step(s,{jump:true},dt)
  assert.ok(s.player.vy<7)
  step(s,{},dt)
  step(s,{jump:true},dt)
  assert.ok(s.player.vy>9&&!s.lift)
  const b=create(spec,1)
  step(b,{jump:true},dt)
  for(let i=0;i<52;i++)step(b,{},dt)
  for(let i=0;i<8;i++)step(b,{jump:true},dt)
  assert.ok(b.player.vy>7)
})

test('a fall returns to the last activated flag and preserves pickups',()=>{
  const s=create({...spec,enemies:0},2)
  for(let i=0;i<400&&!s.checkpoint;i++)step(s,pilot(s),dt)
  assert.equal(s.checkpoint,3)
  for(let i=0;i<200&&s.hp===spec.health;i++)step(s,{right:true},dt)
  assert.equal(s.hp,spec.health-1)
  assert.equal(s.on,3)
  assert.equal(s.count,3)
})

test('pilot, camera and draw are read-only and actor geometry stays bounded on a busy stage',()=>{
  for(const theme of ['grove','dunes','frost','lunar','coast','neon']){
    const s=create({...spec,theme,avatar:'fox',color:'#afbaaf',enemies:8,speed:.75,target:12},4)
    let primitives=0
    const part=(...args)=>{
      primitives++
      assert.ok(args.every(a=>Number.isFinite(a)||typeof a==='string'))
    }
    const d={p:new Proxy({},{get:()=>'#aabbcc'}),box:part,ball:part,ring:part,shadow:part,gem:part,tube:part}
    addActors(d,s.spec)
    for(let i=0;i<640;i++){
      if(i%60===0){
        const snapshot=JSON.stringify(s),{eye,look,fov}=view(s)
        assert.ok([...eye,...look,fov].every(Number.isFinite))
        primitives=0;d.t=s.t
        paint(s,d);pilot(s)
        assert.equal(JSON.stringify(s),snapshot)
        assert.ok(primitives>50&&primitives<=600,String(primitives))
      }
      step(s,pilot(s),dt)
    }
  }
})
