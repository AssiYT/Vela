import test from 'node:test'
import assert from 'node:assert/strict'
import {basicDesign,hasEdit,intent,normalize,gameAction,fitsGame} from '../server/games/spec.js'

test('only explicit supported 3D game build prompts match',()=>{
  assert.equal(intent('Can u pls build me a 3-D kart racing game?'),'race')
  assert.equal(intent('Give me a 3D rainy race with four rivals'),'race')
  assert.equal(intent('create a 3d forest gmae where I collect stars'),'quest')
  assert.equal(intent("I’d like a three-dimensional platformer"),'platform')
  assert.equal(intent('make a neon survival arena game in 3D'),'arena')
  for(const p of ['explain how to build a 3d arena game','3d race game','make a website about 3D racing games',
    'create a 3D platform for writers','give me advice for a 3D quest game','make a 2D racer',
    'design a 3D game','build a 3d logo for my platformer','create a 3D chess game'])assert.equal(intent(p),null,p)
})

test('ordinary adjustments change only the requested fields in an existing game',()=>{
  for(const [mode,prompt,patch] of [
    ['race','4 rivals',{enemies:4}],['race','Make the car faster',{speed:1.15}],
    ['platform','Make it a little harder',{difficulty:'hard'}],
    ['quest','Make the fox blue',{color:'#3693ff'}],
    ['arena','Set the timer to 90 seconds',{time:90}],
    ['race','Give me a rainy race',{weather:'rain'}],
    ['race','Remove all opponents',{enemies:0}],['race','Add eight gates',{target:8}]
  ]){
    const prev=normalize({mode})
    const action=gameAction(prompt,'auto')
    assert.equal(action,'edit',prompt)
    assert.equal(fitsGame(action,[]),false)
    assert.deepEqual(basicDesign(prompt,prev),{...prev,...patch},prompt)
  }
})

test('reject unsupported features, unsafe negations and unrelated requests',()=>{
  for(const p of ['create a 3D race game with split screen','make a 3D racing game with 3 laps',
    'make a 3D arena game without enemies','make a 3D quest game without a robot',
    'remove blue','give me a rainy race report','4 rivals in a spreadsheet','make the car faster in my video']){
    assert.equal(gameAction(p,'auto'),undefined,p)
  }
  const prompt='Make a 3D racing game with no rivals and no rain'
  assert.equal(gameAction(prompt,'auto'),'new')
  assert.equal(basicDesign(prompt).enemies,0)
  assert.equal(basicDesign(prompt).weather,'clear')
})

test('closed, bounded JSON design with no executable markup',()=>{
  const s=normalize(JSON.stringify({mode:'arena',enemies:-10,seed:1e12,speed:5,levels:1.9,time:2,health:0,target:22,
    title:'<script>hello</script>',color:'#FF0088',theme:'constructor',dash:false,sound:'no',bogus:true}))
  assert.deepEqual(s,{mode:'arena',enemies:1,seed:2147483647,speed:1.4,levels:2,time:30,health:1,target:12,
    title:'scripthelloscript',color:'#ff0088',theme:'grove',dash:false,sound:true,doubleJump:false,
    avatar:'fox',collectible:'stars',difficulty:'normal',weather:'clear'})
  assert.throws(()=>normalize(null))
  assert.throws(()=>normalize('[]'))
  assert.deepEqual(normalize(s),s)
})

test('names do not influence weather or difficulty, natural quantities map to the contract',()=>{
  const p='Build a 3D platformer named "Hard Rain" in the desert with a robot, four levels, eight gems, no enemies, double jump, 5 lives, a 2 minute timer and seed 84'
  const s=basicDesign(p)
  assert.deepEqual(s,normalize({mode:'platform',theme:'dunes',title:'Hard Rain',avatar:'robot',levels:4,
    target:8,collectible:'gems',enemies:0,doubleJump:true,health:5,time:120,seed:84}))
  assert.deepEqual(basicDesign(p),s)
  assert.notEqual(basicDesign('make a 3d race game').seed,basicDesign('make a 3d race game on the moon').seed)
})

test('followup keeps all unrelated fields, unsupported and advisory text do not claim edits',()=>{
  const prev=Object.freeze(basicDesign('make a 3d snowy quest game with 3 enemies, 90 seconds and double jump'))
  const edit='Make it faster and harder, switch the theme to neon and disable double jump'
  assert.equal(hasEdit(edit),true)
  assert.deepEqual(basicDesign(edit,prev),{...prev,difficulty:'hard',speed:1.15,theme:'neon',doubleJump:false})
  assert.deepEqual(basicDesign('Remove the timer and turn off sound',prev),{...prev,time:0,sound:false})
  assert.deepEqual(basicDesign('rename it "Fox and Robot"',prev),{...prev,title:'Fox and Robot'})
  assert.deepEqual(basicDesign('improve graphics',prev),prev)
  for(const p of ['Make it faster?','how do I disable sound','add multiplayer and double jump','make the robot fly','add a neon sword'])
    assert.equal(hasEdit(p),false,p)
})
