import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {JSDOM,VirtualConsole} from 'jsdom'
import {createCanvas} from '@napi-rs/canvas'
import {samples,modes} from './samples.mjs'
import {playtest,unpack} from '../../server/games/playtest.js'

// Only this build's four trusted, self-contained files. Fail closed if changed.
const pinned={
 'Acorn Run':'8252367E8085014E4DFFA6AA118F075094C27FE6BA4C52972FC47C8D3B89E403',
 'Orbit Patrol':'0ACDEE58C1033D3BB1637424DE94A3AF9EFC1A6A4D5E63D02B8F9958B3C7F342',
 'Pulse Circuit':'C866EE4A998CE0F33AF5FD06EBF88610298FFBC6535033D40483A20652116AA7',
 'Tidebound':'D34D4C526BF0CC40A90ED49AF0A7F8C51EEA5D0D6AF3B037A7CFB63F4691FB0D'
}
const base=process.argv[2]
assert.ok(base,'Supply the directory containing the four release games.')
const codes=['KeyA','KeyD','KeyW','KeyS','Space','KeyE']
const location=s=>[s.player.x,s.player.y,s.player.z].map(x=>x.toFixed(2)).join()
const results=[]
function verify(html,spec,mode,proof,w,h){
 const begin=performance.now(),errors=[],vc=new VirtualConsole()
 vc.on('jsdomError',e=>errors.push(String(e)))
 const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'https://vela.invalid/',virtualConsole:vc})
 const win=dom.window,doc=win.document
 try{
  assert.equal(doc.querySelectorAll('script').length,1)
  assert.equal(doc.querySelectorAll('[src],link,iframe,object,embed,[srcset]').length,0)
  const js=doc.querySelector('script[type="module"]').textContent
  assert.match(js,/^\s*\(\(\)=>\{/)
  assert.doesNotMatch(js,/fetch\(|XMLHttpRequest|new Worker|WebSocket|import\s*\(|eval\(/)
  const frames=[],backings=new WeakMap()
  let webglRefusals=0, contexts=0, frameCount=0, lowest=Infinity, now=1000, keyEvents=0
  win.requestAnimationFrame=fn=>frames.push(fn)
  for(const name of ['fetch','XMLHttpRequest','WebSocket','Worker','AudioContext','WebGLRenderingContext','WebGL2RenderingContext'])win[name]=undefined
  Object.defineProperties(win,{innerWidth:{value:w},innerHeight:{value:h}})
  const proto=win.HTMLCanvasElement.prototype
  Object.defineProperties(proto,{clientWidth:{get:()=>w},clientHeight:{get:()=>h}})
  for(const prop of ['width','height']){
   const attr=Object.getOwnPropertyDescriptor(proto,prop)
   Object.defineProperty(proto,prop,{...attr,set(value){
    attr.set.call(this,value)
    const b=backings.get(this)
    if(b)b[prop]=this[prop]
   }})
  }
  proto.getContext=function(type,opts){
   if(type==='webgl2'){webglRefusals++;return null}
   assert.equal(type,'2d')
   if(!backings.has(this)){backings.set(this,createCanvas(this.width,this.height));contexts++}
   return backings.get(this).getContext('2d',opts)
  }
  // jsdom does not load ES modules. Execute the exact inline IIFE as strict
  // JS in the isolated DOM realm. No network loader or original app imports.
  win.eval('"use strict";\n'+js)
  const panel=doc.querySelector('#panel'),state=panel.dataset,world=doc.querySelector('#world')
  assert.equal(doc.title,spec.title)
  assert.equal(webglRefusals,1)
  assert(contexts>=2)
  const scale=Math.min(1,760/w,550/h)
  assert.deepEqual([world.width,world.height],[Math.round(w*scale),Math.round(h*scale)])
  function pixels(){
   const b=backings.get(world)
   assert.equal(b.width,world.width);assert.equal(b.height,world.height)
   const image=b.getContext('2d').getImageData(0,0,b.width,b.height).data
   let solid=0
   for(let i=3;i<image.length;i+=4)if(image[i])solid++
   assert(solid>b.width*b.height*.01)
   return createHash('sha256').update(image).digest('hex').slice(0,16)
  }
  function advance(ticks){
   now+=ticks*1000/60+.0001
   assert.equal(frames.length,1)
   frames.shift()(now)
   frameCount++
   assert(+state.triangles>10)
   lowest=Math.min(lowest,+state.triangles)
   assert.deepEqual(errors,[])
  }
  function send(code,pressed){
   const key=code.startsWith('Key')?code.slice(-1).toLowerCase():code==='Space'?' ':code
   win.dispatchEvent(new win.KeyboardEvent(pressed?'keydown':'keyup',{code,key,bubbles:true,cancelable:true}))
   keyEvents++
  }
  function tap(code){send(code,true);send(code,false)}
  function verifyScreen(screen,stage,tick){
   assert.equal(state.screen,screen)
   assert.equal(+state.stage,stage)
   assert.equal(+state.tick,tick)
  }
  advance(0);verifyScreen('intro',1,0)
  const intro=pixels()
  const primary=panel.querySelector('button.play')
  primary.click();verifyScreen('playing',1,0)
  tap('KeyP');advance(6);verifyScreen('paused',1,0)
  tap('KeyP');advance(4);verifyScreen('playing',1,4)
  panel.querySelector('button[title="Pause (P)"]').click();advance(7);verifyScreen('paused',1,4)
  primary.click();advance(3);verifyScreen('playing',1,7)
  tap('KeyR');advance(0);verifyScreen('playing',1,0)
  const stages=[]
  for(const {level,tape,ticks} of proof.levels){
   const sim=mode.create({...spec},level)
   let previous=0,tick=0
   verifyScreen('playing',level,0)
   const hold=mask=>{
    codes.forEach((code,i)=>{const bit=1<<i;if((previous^mask)&bit)send(code,!!(mask&bit))})
    previous=mask
   }
   for(const [mask,n] of tape){
    hold(mask)
    for(let i=0;i<n;i+=7){
     const count=Math.min(7,n-i)
     for(let j=0;j<count;j++)mode.step(sim,unpack(mask),1/60)
     advance(count)
     tick+=count
     assert.equal(+state.tick,tick)
     assert.equal(state.position,location(sim))
     if(tick<ticks)assert.equal(state.screen,'playing')
    }
   }
   hold(0)
   assert.equal(tick,ticks)
   assert.equal(sim.phase,'won')
   verifyScreen(level<spec.levels?'won':'complete',level,ticks)
   const score=panel.querySelector('.results').textContent
   assert(score.includes('Score '+sim.score+' · '+sim.goal+' / '+sim.goal))
   const fingerprint=pixels()
   assert.notEqual(fingerprint,intro)
   stages.push({level,ticks,score:sim.score,fingerprint})
   tap('Enter');advance(0)
  }
  advance(2);verifyScreen('playing',1,2)
  assert.equal(win.localStorage.length,spec.levels)
  assert.equal(webglRefusals,1)
  assert.deepEqual(errors,[])
  return {title:spec.title,sha256:pinned[spec.title],width:w,height:h,raster:[world.width,world.height],stages,frameCount,lowest,keyEvents,webglRefusals,contexts,elapsedMs:Math.round(performance.now()-begin)}
 }finally{win.close()}
}
for(const {spec} of samples){
 assert(Object.hasOwn(pinned,spec.title))
 const bytes=readFileSync(join(base,spec.title,'index.html'))
 assert.equal(createHash('sha256').update(bytes).digest('hex').toUpperCase(),pinned[spec.title])
 const mode=modes[spec.mode],proof=playtest(mode,spec)
 assert(proof.ok,proof.detail)

 for(const [w,h] of [[390,780],[1040,620]]){
  const r=verify(bytes.toString('utf8'),spec,mode,proof,w,h)
  results.push(r)
  console.log(r.title,r.width,r.stages.map(s=>s.ticks),r.frameCount,'frames',r.elapsedMs+' ms')

 }
}
assert.equal(results.length,8)
console.log('PASS',results.reduce((n,r)=>n+r.stages.length,0),'stages',results.reduce((n,r)=>n+r.frameCount,0),'frame callbacks')
