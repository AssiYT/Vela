// Offline fixed grid. No imports from generated or user projects.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {normalize} from '../../server/games/spec.js'
import {playtest} from '../../server/games/playtest.js'
import * as arena from '../../server/games/runtime/arena.js'
import * as platform from '../../server/games/runtime/platform.js'
import * as quest from '../../server/games/runtime/quest.js'
import * as race from '../../server/games/runtime/race.js'

const modes={quest,race,platform,arena}
const themes=['grove','dunes','frost','neon','coast','lunar']
const difficulties=['easy','normal','hard']
const rows=[],controls=[]
const tapes=createHash('sha256')
let seed=112
function nextSeed(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return (seed&0x7fffffff)||1
}
for(const [mode,game] of Object.entries(modes)){
  for(const theme of themes)for(const difficulty of difficulties){
    const spec=normalize({mode,theme,difficulty,levels:3,seed:nextSeed()})
    const start=performance.now()
    const result=playtest(game,spec)
    const ms=performance.now()-start
    const stages=result.levels.filter(l=>l.ok).length
    assert.deepEqual(result.levels.map(l=>l.level),[1,2,3])
    assert.equal(result.ok,stages===3)
    for(const level of result.levels){
      let ticks=0
      for(const [keys,held] of level.tape){
        assert.ok(Number.isInteger(keys)&&keys>=0&&keys<64)
        assert.ok(Number.isInteger(held)&&held>0)
        ticks+=held
      }
      assert.equal(ticks,level.ticks)
      assert.ok(ticks<=7200)
    }
    tapes.update(JSON.stringify([spec,result.levels])+'\n')
    rows.push({spec,ms,stages,ok:result.ok,errors:result.levels.filter(l=>!l.ok).map(l=>[l.level,l.reason])})
  }
}
assert.equal(new Set(rows.map(r=>r.spec.seed)).size,72)

for(const [mode,game] of Object.entries(modes)){
  // A positive control from the fixed grid must already pass at level one.
  const baseline=rows.find(r=>r.spec.mode===mode&&r.ok)
  assert.ok(baseline,'No passing control for '+mode)
  const spec={...baseline.spec,levels:1}
  function reject(fault,override,pattern){
    const start=performance.now()
    const result=playtest({...game,...override},spec)
    const reason=result.levels[0]?.reason??''
    const detected=!result.ok&&pattern.test(reason)
    controls.push({mode,seed:spec.seed,fault,reason,detected,ms:performance.now()-start})
  }
  reject('premature victory',{step(s,k,dt){game.step(s,k,dt);if(s.count===1)s.phase='won'}},/Won before completing/)
  reject('weaker objective',{create(s,i){const a=game.create(s,i);a.goal--;return a}},/Goal changed/)
  reject('fabricated progress',{step(s,k,dt){
    game.step(s,k,dt)
    if(s.count===1){s.count=s.goal;s.phase='won'}
  }},/without|Finish before|still active/)
  reject('disconnected inputs',{step(s,_keys,dt){game.step(s,{},dt)}},/Pilot lost|Pilot timed out|Controls produced no movement/)
  let starts=0
  reject('different restart',{create(...args){
    const state=game.create(...args)
    if(++starts===2)state.player.x+=1
    return state
  }},/Replay diverged at tick 0/)
  reject('empty drawing',{paint(){}},/Empty scene/)
  reject('corrupted camera',{view(s){return {...game.view(s),fov:NaN}}},/Invalid camera/)
  reject('negative geometry',{paint(s,d){game.paint(s,d);d.ball(0,0,0,1,-1,1,d.p.rock)}},/Invalid ball argument 5/)
  // Latch the simulation at the finish without allowing a win.
  let blocked=false
  reject('unreachable finish',{step(s,k,dt){
    if(blocked){s.t+=dt;return}
    game.step(s,k,dt)
    if(s.phase==='won'){blocked=true;s.phase='playing'}
  }},/Pilot timed out/)
}

const sum=(list,fn)=>list.reduce((v,r)=>v+fn(r),0)
const summarize=list=>{
  const times=list.map(r=>r.ms).sort((a,b)=>a-b)
  return {
    designs:list.length,passed:list.filter(r=>r.ok).length,
    stages:sum(list,r=>r.stages),totalStages:list.length*3,
    ms:Math.round(sum(list,r=>r.ms)),
    medianMs:+((times[times.length/2-1]+times[times.length/2])/2).toFixed(2),
    p95Ms:+times[Math.ceil(times.length*.95)-1].toFixed(2)
  }
}
console.table([...Object.keys(modes),'all'].map(mode=>({
  mode,...summarize(rows.filter(r=>mode==='all'||mode===r.spec.mode))
})))
console.log('Specs and pilot tapes SHA-256:',tapes.digest('hex'))
const rejected=controls.filter(r=>r.detected).length
console.log('Expected fault detections:',rejected+'/'+controls.length,'in',Math.round(sum(controls,r=>r.ms)),'ms')
for(const row of rows.filter(r=>!r.ok))console.error(JSON.stringify(row))
for(const row of controls.filter(r=>!r.detected))console.error(JSON.stringify(row))
if(process.argv.includes('--details'))console.log(JSON.stringify({rows,controls}))
if(rejected!==controls.length||rows.some(r=>!r.ok))process.exitCode=1
