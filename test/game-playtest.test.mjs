import test from 'node:test'
import assert from 'node:assert/strict'
import {playtest,unpack} from '../server/games/playtest.js'

const spec={levels:2,seed:42}
function step(s,k,dt){
  s.t+=dt
  if(k.up)s.player.z++
  if(k.act)s.count++
  if(s.count===s.goal)s.phase='won'
}
const mode={
  create:(spec,level)=>({spec,level,t:0,phase:'playing',player:{x:0,y:0,z:0,yaw:0,vy:0},hp:2,score:0,count:0,goal:level+1}),
  pilot:s=>s.player.z<3?{up:true}:{act:true},
  step,
  view:()=>({eye:[0,1,-1],look:[0,0,1],fov:60}),
  paint(s,d){
    d.box(0,0,0,2,.1,3,d.p.ground)
    d.tube(1,1,1,.5,0,2,6,'#aBc123')
    d.hero(0,0,s.player.z,0,0)
  }
}
test('bit order, repeatable tapes and distinct levels',()=>{
  const keys=['left','right','up','down','jump','act']
  keys.forEach((name,i)=>assert.deepEqual(keys.filter(k=>unpack(1<<i)[k]),[name]))
  const result=playtest(mode,spec)
  assert.ok(result.ok,result.detail)
  assert.deepEqual(result,playtest(mode,spec))
  assert.deepEqual(result.levels.map(l=>l.tape),[[[4,3],[32,2]],[[4,3],[32,3]]])
  assert.deepEqual(result.levels.map(l=>l.ticks),[5,6])
})
test('unwinnable, idle and unresponsive control failures are bounded',()=>{
  const timeout=playtest({...mode,pilot:()=>({})},spec)
  assert.equal(timeout.ok,false)
  assert.deepEqual(timeout.levels[0].tape,[[0,7200]])
  const loss=playtest({...mode,step(s,k,dt){step(s,k,dt);if(s.level===1)s.phase='lost'}},spec)
  assert.match(loss.levels[0].reason,/lost/)
  assert.equal(loss.levels[1].ok,true)
  const frozen=playtest({...mode,pilot:()=>({act:true}),step:(s,k,dt)=>step(s,{act:k.act},dt)},spec)
  assert.match(frozen.detail,/movement/)
})
test('fresh replay catches a pilot that edits state',()=>{
  const result=playtest({...mode,pilot(s){s.player.x++;return mode.pilot(s)}},spec)
  assert.match(result.detail,/Replay/)
})
test('bad input, state, rendering and stress-only faults are reported',()=>{
  for(const [changes,reason] of [
    [{pilot:()=>({up:1})},/key/],
    [{step(s,k,dt){step(s,k,dt);if(k.left&&k.right)s.player.vy=NaN}},/pose/],
    [{step(s,k,dt){step(s,k,dt);s.stats=[Infinity]}},/state/],
    [{view:()=>({eye:[1,2,3],look:[1,2,3],fov:60})},/camera/],
    [{paint(s,d){d.ball(0,0,0,1,-1,1,d.p.rock)}},/ball/],
    [{paint(s,d){d.gem(0,0,0,1,'red')}},/gem/],
    [{paint(s,d){mode.paint(s,d);s.hp++}},/Rendering/]
  ]){
    const r=playtest({...mode,...changes},spec)
    assert.equal(r.ok,false)
    assert.match(r.detail,reason)
  }
})
