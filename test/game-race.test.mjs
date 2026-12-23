import test from 'node:test'
import assert from 'node:assert/strict'
import {create,step,pilot,paint,view} from '../server/games/runtime/race.js'

const spec={mode:'race',title:'Kite Passage',theme:'coast',seed:123,levels:5,difficulty:'normal',
  target:6,enemies:8,speed:1,health:1,time:0,color:'#ffaa55',collectible:'stars',
  avatar:'pilot',weather:'clear',sound:true,dash:true,doubleJump:false}
const dt=1/60
function finish(s){
  while(s.phase==='playing'&&s.t<90)step(s,pilot(s),dt)
  return s.phase
}

test('race pilot steers past rivals and clears mines across 180 seed and course combinations',()=>{
  for(const difficulty of ['easy','normal','hard'])for(let i=0;i<60;i++){
    const seed=1+i*84123+10000000*difficulty.charCodeAt(0)
    const s=create({...spec,seed,difficulty,target:3+i%10,time:i<30?30:0,
      speed:[.75,1,1.4][i%3],enemies:i%4?8:i%9},1+(i*3%5))
    assert.equal(s.place,s.spec.enemies+1)
    assert.equal(finish(s),'won',JSON.stringify(s.spec))
    assert.equal(s.place,1)
    assert.equal(s.count,s.spec.target)
    assert.ok(s.gates.every(g=>g.taken&&!g.hit))
  }
})

test('race pilot, camera and drawing preserve serializable state',()=>{
  const s=create(spec,1)
  for(let i=0;i<160;i++)step(s,pilot(s),dt)
  const copy=JSON.parse(JSON.stringify(s))
  const {eye,look,fov}=view(s)
  assert.ok([...eye,...look,fov].every(Number.isFinite))
  const draw=(...args)=>assert.ok(args.every(a=>Number.isFinite(a)||/^#[0-9a-f]{6}$/i.test(a)))
  paint(s,new Proxy({p:new Proxy({},{get:()=>'#ffffff'})},{get:(t,k)=>t[k]??draw}))
  pilot(s)
  assert.deepEqual(s,copy)
  finish(s)
  finish(copy)
  assert.deepEqual(s,copy)
})

test('a driver can recover from a rail strike and brake before boosting again',()=>{
  const s=create(spec,1)
  for(let i=0;i<120&&!s.flash;i++)step(s,{up:true,right:true},dt)
  assert.ok(s.flash>0&&s.velocity>0)
  const v=s.velocity
  step(s,{down:true,jump:true},dt)
  assert.ok(s.velocity<v&&!s.boost)
  step(s,{jump:true},dt)
  assert.ok(s.boost&&s.fuel<1)
  assert.equal(finish(s),'won')
})

test('mines, timeouts and finishing behind rivals each lose a race',()=>{
  const s=create(spec,1)
  while(s.t<6&&s.phase==='playing'){
    const e=s.gates[0].mines[0]-s.lane-s.slide*.115
    step(s,{up:true,left:e<-.12,right:e>.12},dt)
  }
  assert.ok(s.gates[0].hit&&s.hp===0)
  assert.equal(s.phase,'lost')
  const end=s.t
  step(s,pilot(s),dt)
  assert.equal(s.t,end)
  const timed=create({...spec,time:30,enemies:0},1)
  for(let i=0;i<1801;i++)step(timed,{},dt)
  assert.equal(timed.phase,'lost')
  const late=create(spec,1)
  for(let i=0;i<900;i++)step(late,{},dt)
  assert.equal(finish(late),'lost')
  assert.ok(late.place>1)
})
