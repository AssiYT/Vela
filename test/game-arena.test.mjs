import test from 'node:test'
import assert from 'node:assert/strict'
import {create,step,pilot,paint,view} from '../server/games/runtime/arena.js'

const spec={mode:'arena',levels:5,time:30,seed:1234,target:12,enemies:8,
  speed:1,difficulty:'normal',health:3,color:'#ffca65',dash:true}
const dt=1/60

test('arena pilot survives five levels, one hit, low and high speed, without dash',()=>{
  for(const difficulty of ['easy','normal','hard'])for(let i=1;i<=50;i++){
    const s=create({...spec,difficulty,seed:i*478991,health:1,dash:false,
      speed:[.75,1,1.4][i%3],enemies:i%8+1},i%5+1)
    const initial=structuredClone(s)
    pilot(s)
    assert.deepEqual(s,initial)
    for(let n=0;n<1800&&s.phase==='playing';n++)step(s,pilot(s),dt)
    assert.equal(s.phase,'won',difficulty+' seed '+s.spec.seed)
    assert.equal(s.count,s.goal)
    assert.ok(s.score>0&&s.wave>1)
    const end=structuredClone(s)
    step(s,{jump:true},dt)
    assert.deepEqual(s,end)
  }
})

test('arena cover stops incoming fire, dash dodges, pickups repair and time expires',()=>{
  const s=create(spec,1)
  const hit=p=>s.shots.push({x:p.x,z:p.z,y:1,dx:0,dz:1,id:-1})
  hit(s.posts[0])
  hit(s.player)
  step(s,{act:true,right:true},dt)
  assert.equal(s.shots.length,0)
  assert.equal(s.hp,3)
  for(let i=0;i<20;i++)step(s,{act:true},dt)
  assert.ok(s.player.x>3&&s.cool>0)
  hit(s.player)
  step(s,{},dt)
  assert.equal(s.hp,2)
  s.packs.push({...s.player})
  step(s,{},dt)
  assert.equal(s.hp,3)
  s.t=29.999
  step(s,{},dt)
  assert.equal(s.phase,'lost')
})

test('arena serialization and drawing preserve the simulation',()=>{
  const s=create(spec,5)
  for(let i=0;i<95;i++)step(s,{left:true,jump:true},dt)
  const copy=JSON.parse(JSON.stringify(s))
  const calls=[]
  const d=new Proxy({p:{}},{get:(target,k)=>target[k]||((...args)=>calls.push(args))})
  paint(s,d)
  assert.ok(calls.length>100&&calls.length<600)
  assert.ok(calls.flat().concat(view(s).eye).every(v=>typeof v!=='number'||Number.isFinite(v)))
  for(const state of [s,copy])for(let i=0;i<60;i++)step(state,pilot(state),dt)
  assert.deepEqual(s,copy)
})
