import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize} from '../server/games/spec.js'
import {compare,explore,observations,planRoutes,replay,styles} from '../server/games/explore.js'
import * as arena from '../server/games/runtime/arena.js'
import * as platform from '../server/games/runtime/platform.js'
import * as quest from '../server/games/runtime/quest.js'
import * as race from '../server/games/runtime/race.js'

const modes={arena,platform,quest,race}
const buttons=['left','right','up','down','jump','act']
function route(mode,spec,level){
  const s=mode.create({...spec},level),tape=[]
  for(let i=0;i<7200&&s.phase==='playing';i++){
    const keys=mode.pilot(s)
    const mask=buttons.reduce((bits,key,index)=>keys[key]?bits|(1<<index):bits,0)
    const last=tape.at(-1)
    if(last&&mask===last[0])last[1]++
    else tape.push([mask,1])
    mode.step(s,keys,1/60)
  }
  assert.equal(s.phase,'won')
  return {level,tape}
}

function fixture(name,options={}){
  const mode=modes[name],spec=normalize({mode:name,levels:2,doubleJump:true,...options})
  const levels=Array.from({length:spec.levels},(_,i)=>route(mode,spec,i+1))
  const plan=planRoutes(mode,spec,levels)
  const reference=replay(mode,spec,plan)
  function diff(step){
    // The preview gets serialized controls. It only needs create and step.
    const trial={create:mode.create,step:(s,k,dt)=>step(s,k,()=>mode.step(s,k,dt))}
    return compare(reference,replay(trial,spec,JSON.parse(JSON.stringify(plan))))
  }
  return {mode,spec,levels,plan,reference,diff}
}

test('probes use bounded legal inputs and ignore pilot, text and cosmetic changes',()=>{
  for(const name of Object.keys(modes)){
    const {mode,spec,levels,plan,reference,diff}=fixture(name,{seed:93017})
    for(const entry of plan){
      assert.ok(entry.probes.length)
      for(const {style,tape} of entry.probes){
        assert.ok(styles[style])
        assert.ok(tape.length)
        assert.ok(tape.every(([mask,n])=>Number.isInteger(mask)&&mask>=0&&mask<=63&&Number.isInteger(n)&&n>0))
        assert.ok(tape.reduce((n,[,ticks])=>n+ticks,0)<=7200)
      }
    }
    assert.deepEqual(reference,explore(mode,spec,levels))
    assert.ok(reference.every(row=>row.length===4+observations.length&&row.every(Number.isSafeInteger)))
    assert.ok(reference.length*16<1e8&&observations.length<16)
    assert.equal(diff((s,k,step)=>{
      step()
      s.note='Different hint'
      s.player.color='#ff0044'
    }),undefined)
  }
})

test('replays reach recovery, unlocked abilities, hazards and alternate endings',()=>{
  for(const seed of [47,9031]){
    const jump=fixture('platform',{seed}).diff
    assert.equal(jump((s,k,step)=>{
      const late=s.on<0&&s.grace>0&&k.jump&&!s.held
      step()
      if(late&&s.player.vy>0)s.lift=false
    })?.group,'abilities')
    assert.equal(jump((s,k,step)=>{
      const hp=s.hp
      step()
      if(s.checkpoint&&s.hp<hp)s.player.z=0
    })?.group,'movement')
    const fight=fixture('arena',{seed}).diff
    assert.equal(fight((s,k,step)=>{
      const hp=s.hp
      step()
      if(s.hp>hp)s.hp=hp
    })?.group,'health')
    const collect=fixture('quest',{seed}).diff
    const earlyWin=collect((s,k,step)=>{
      step()
      if(s.near&&s.count<s.goal)s.phase='won'
    })
    assert.ok(['progress','duration'].includes(earlyWin?.group))
    const drive=fixture('race',{seed}).diff
    assert.equal(drive((s,k,step)=>{
      const hp=s.hp
      step()
      if(s.hp<hp)s.velocity=0
    })?.group,'movement')
    assert.equal(drive((s,k,step)=>{
      step()
      if(s.level===2&&s.trail)s.trail=false
    })?.group,'abilities')
  }
})

test('idle replay runs through the timer and invalid zero-valued poses are visible',()=>{
  const {diff}=fixture('quest',{time:30,enemies:0,levels:1})
  const timer=diff((s,k,step)=>{
    step()
    if(s.phase==='lost'&&s.hp>0)s.phase='playing'
  })
  assert.equal(timer?.run,'waiting')
  assert.equal(timer.group,'progress')
  assert.equal(diff((s,k,step)=>{
    step()
    if(!s.player.y)s.player.y=NaN
  })?.group,'movement')
})

test('equivalent headings match while changed aim and post-idle movement differ',()=>{
  const {diff}=fixture('arena',{levels:1,health:6})
  assert.equal(diff((s,k,step)=>{
    if(s.heading!==undefined)s.player.yaw=s.heading
    step()
    s.heading=s.player.yaw
    if(s.heading<0)s.player.yaw+=2*Math.PI
  }),undefined)
  assert.equal(diff((s,k,step)=>{
    step()
    if(s.foes.length)s.foes[0].aim+=.3
  })?.group,'opponents')
  const {diff:walk}=fixture('platform',{levels:1,health:1,dash:false,speed:1.4})
  assert.equal(walk((s,k,step)=>{
    const idle=s.idle??0
    s.idle=Object.values(k).some(Boolean)?0:idle+1
    step()
    if(idle>60&&k.up)s.player.z+=1
  })?.group,'movement')
})
