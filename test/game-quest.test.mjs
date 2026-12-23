import test from 'node:test'
import assert from 'node:assert/strict'
import {create,step,pilot,paint,view} from '../server/games/runtime/quest.js'

const spec={mode:'quest',seed:2027,levels:5,theme:'grove',avatar:'fox',collectible:'stars',
  health:1,target:8,enemies:8,time:30,difficulty:'normal',speed:1,dash:true}
const dt=1/60

test('quest pilot wins at 60 Hz with one heart and no dash across 1,800 seeded courses',()=>{
  let longest=0
  for(let i=1;i<=1800;i++){
    const s=create({...spec,seed:i*1191111,target:i%10+3,speed:[.75,1,1.4][i%3],
      difficulty:['easy','normal','hard'][Math.floor(i/3)%3],dash:false},1+Math.floor(i/10)%5)
    if(i===1){
      const state=JSON.stringify(s)
      pilot(s)
      assert.equal(JSON.stringify(s),state)
      assert.deepEqual(JSON.parse(state),s)
    }
    for(let n=0;n<1801&&s.phase==='playing';n++)step(s,pilot(s),dt)
    assert.equal(s.phase,'won','course '+i)
    assert.equal(s.count,s.goal)
    assert.ok(s.treasures.every(o=>o.taken))
    longest=Math.max(longest,s.t)
  }
  assert.ok(longest<30)
})

test('the locked portal cannot bypass pickups, timeout freezes the world',()=>{
  const s=create({...spec,enemies:0},1)
  s.player.z=11
  step(s,{},dt)
  assert.equal(s.phase,'playing')
  assert.match(s.note,/stars/)
  for(let n=1;n<1800;n++)step(s,{},dt)
  assert.equal(s.phase,'lost')
  const frozen=JSON.stringify(s)
  step(s,{jump:true},dt)
  assert.equal(JSON.stringify(s),frozen)
})

test('dash evades sentries, respects cooldown and cannot retrigger when held',()=>{
  for(const dash of [false,true]){
    const s=create({...spec,enemies:1,dash,time:0},1)
    Object.assign(s.player,{x:s.sentries[0].x,z:s.sentries[0].z})
    step(s,{act:true,up:true},dt)
    assert.equal(s.phase,dash?'playing':'lost')
    if(!dash)continue
    s.sentries=[]
    for(let n=0;n<120;n++)step(s,{act:true,up:true},dt)
    assert.equal(s.cool,0)
    assert.ok(Math.hypot(s.player.x,s.player.z)<=12.61)
  }
})

test('painting the island is deterministic and never changes gameplay',()=>{
  const s=create(spec,1)
  const before=JSON.stringify(s)
  const draw=()=>{
    const calls=[]
    paint(s,new Proxy({p:new Proxy({},{get:()=> '#112233'})},{get:(d,key)=>d[key]??((...args)=>calls.push([key,...args]))}))
    return calls
  }
  const calls=draw()
  assert.deepEqual(draw(),calls)
  assert.equal(calls.filter(([op])=>op==='pickup').length,s.goal)
  assert.equal(calls.filter(([op])=>op==='bot').length,s.spec.enemies)
  assert.ok(calls.flat().every(v=>typeof v==='string'||Number.isFinite(v)))
  assert.ok(view(s).eye[2]<s.player.z)
  assert.equal(JSON.stringify(s),before)
})
