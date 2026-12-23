// Game generation never imports a module from the project into Node. The
// solver sees Vela's own rules. The isolated renderer checks the actual app.
import {readFileSync} from 'node:fs'
import {normalize,basicDesign} from './spec.js'
import {auditControls} from './audit.js'
import {playtest} from './playtest.js'
import * as quest from './runtime/quest.js'
import * as race from './runtime/race.js'
import * as platform from './runtime/platform.js'
import * as arena from './runtime/arena.js'
import {appSnapshot} from '../app-snapshot.mjs'

const modes={quest,race,platform,arena}
const main='index.html',design='game-design.json'
const text=file=>readFileSync(new URL('./runtime/'+file,import.meta.url),'utf8').replaceAll('\r\n','\n')
const shell=`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Play</title>
  <link rel="stylesheet" href="game.css">
</head>
<body>
  <canvas id="world" aria-label="Game world"></canvas>
  <main id="panel"></main>
  <script type="module" src="game.js"></script>
</body>
</html>
`
export function gameFiles(spec){
  if(!Object.hasOwn(modes,spec.mode))throw Error('Choose a supported game.')
  const files={
    [main]:shell,
    [design]:JSON.stringify(spec,null,2)+'\n',
    'game.js':"import design from './"+design+"'\nimport * as mode from './"+spec.mode+".js'\nimport {play} from './play.js'\nplay(design,mode)\n"
  }
  for(const name of ['actors.js','sky.js','render.js','game.css','hud.js','play.js',spec.mode+'.js'])files[name]=text(name)
  return files
}

function previous(w){
  let spec
  try{
    const raw=w.inspect(design)
    if(typeof raw!=='string'||raw.length>8192)return
    spec=normalize(raw)
    for(const [file,expected] of Object.entries(gameFiles(spec))){
      if(w.inspect(file)?.replaceAll('\r\n','\n')!==expected)return
    }
  }catch{return}
  return spec
}

export function customizedGame(w){
  try{
    const source=w.inspect(design)
    if(typeof source!=='string'||source.length>8192)return
    const spec=normalize(source)
    const stock=gameFiles(spec)
    // Only the known entry wiring establishes which rule file drives Play.
    for(const file of [design,'game.js','play.js'])
      if(w.inspect(file)?.replaceAll('\r\n','\n')!==stock[file])return
    if(!w.has(spec.mode+'.js'))return
    return {action:'compare',spec}
  }catch{}
}

async function reviewGame({workspace,plan,tool,tryPage,signal,retain}){
  if(!tryPage)return 'Use the Windows desktop app to playtest a customized game.'
  const {spec}=plan
  if(JSON.stringify(customizedGame(workspace))!==JSON.stringify(plan))
    throw Error('The active game changed. Run the playtest again.')
  const input=await appSnapshot(workspace,main,signal)
  const stock=gameFiles(spec)
  for(const name of [design,'game.js','play.js'])if(input.files[name]?.replaceAll('\r\n','\n')!==stock[name])
    throw Error('The active game changed. Run the playtest again.')
  input.validate()
  retain?.(input.validate)
  const result=await tool('Playtest','Replaying the original routes on your current rules',async()=>{
    const mode=modes[spec.mode]
    const proof=playtest(mode,spec)
    const audit=await auditControls(input,spec,mode,proof,tryPage,signal)
    if(!audit)return {ok:true,unchecked:1,detail:'I couldn’t compare the game rules to the original design.'}
    return {ok:true,...(audit.match?{checked:1}:{unchecked:1}),detail:audit.detail}
  })
  const live=await tool('Try game','Testing Play, movement, pause and restart',async()=>{
    for(const width of [390,1040]){
      input.validate()
      const tested=await tryPage(input.files,[],signal,{startup:true,probe:'game',width,preview:input.preview,timeoutMs:6500})
      signal.throwIfAborted()
      input.validate()
      if(tested?.tested!=='played'||tested.reason||tested.count!==0)return {ok:false,detail:'I couldn’t confirm the controls at '+width+' px. Try the game in Preview before saving.'}
    }
    return {ok:true,detail:'Play, movement, pause, resume and restart worked in both preview sizes.'}
  })
  input.validate()
  return result.detail+' '+live.detail
}

export function gameBuild(w,prompt,action){
  const before=action==='new'?null:previous(w)
  if(action==='new'?w.list().length:!before)return
  return {action,before,spec:action==='test'?before:basicDesign(prompt,before)}
}
function label(spec){
  return ({quest:'collection adventure',platform:'island platformer',arena:'drone arena',race:'hover race'})[spec.mode]
}
export async function makeGame({workspace,plan,tool,tryPage,signal,retain}){
  if(plan.action==='compare')return reviewGame({workspace,plan,tool,tryPage,signal,retain})
  let spec=plan.spec
  const editing=plan.action==='edit',test=plan.action==='test'
  const expected=editing?workspace.originalSnapshot(design):undefined
  if(plan.before&&JSON.stringify(previous(workspace))!==JSON.stringify(plan.before))
    throw Error('The game changed. Send your request again.')
  let retries=0
  const report=await tool('Playtest','Trying every stage with a simulated player',async()=>{
    let report
    for(;;){
      signal.throwIfAborted()
      report=playtest(modes[spec.mode],spec)
      if(report.ok||retries>=3||editing||test)break
      // Only a new layout may change. Do not remove a requested feature,
      // grant extra lives or weaken difficulty to make a test pass.
      retries++
      spec={...spec,seed:1+(Math.imul(spec.seed,48271)>>>0)%2147483647}
    }
    const detail=[report.detail,...report.checks,...report.levels.map(l=>
      'Stage '+l.level+' · '+(l.ticks/60).toFixed(1)+' s · '+(l.ok?'finished':l.reason))]
    if(retries)detail.push('Retried '+retries+' alternate layouts.')
    return {...report,detail:detail.join('\n')}
  })
  if(!report.ok)return 'I couldn’t verify a route through every stage. '+report.detail+' Your draft is unchanged. Try a longer timer or a lower difficulty.'
  const files=gameFiles(spec)
  if(!test){
    await tool('Build game',editing?'Updating your game':'Assembling your 3D game',async()=>{
      if(editing){
        if(JSON.stringify(previous(workspace))!==JSON.stringify(plan.before))
          throw Error('The game changed during playtesting. Send your request again.')
        workspace.stage(design,files[design],false,expected)
      }else{
        if(workspace.list().length)throw Error('Files appeared before the game could be staged. Use a new project.')
        workspace.stageBatch(Object.entries(files).map(([path,content])=>({path,content,createOnly:true})))
      }
      return {ok:true,detail:editing?'Updated the game design.':'Created an editable '+label(spec)+' with a local 3D renderer, keyboard and touch controls.'}
    })
  }
  const input=await appSnapshot(workspace,main,signal)
  for(const [file,value] of Object.entries(files)){
    if(input.files[file]?.replaceAll('\r\n','\n')!==value)throw Error('The game source changed. Check the draft before trying again.')
  }
  retain?.(input.validate)
  let tested=false
  if(tryPage){
    await tool('Try game','Opening the game and testing its controls',async()=>{
      for(const width of [390,1040]){
        input.validate()
        const result=await tryPage(input.files,[],signal,{startup:true,probe:'game',width,preview:input.preview,timeoutMs:6500})
        signal.throwIfAborted()
        if(result?.tested!=='played'||result.reason||result.count!==0)
          throw Error('The game did not pass the '+width+' px preview check'+(result?.reason?' ('+result.reason+')':'')+'.')
      }
      input.validate()
      tested=true
      return {ok:true,detail:'Checked the 3D canvas, Play, movement, pause, resume and restart at 390 and 1040 px.'}
    })
  }
  input.validate()
  const summary=(test?'I retested':editing?'I updated':'I built')+' **'+spec.title+'**, a '+spec.levels+'-stage '+label(spec)+'.'
  const passed='A simulated player finished '+(spec.levels===1?'the stage':'all '+spec.levels+' stages')+' and repeated the run from the recorded inputs.'
  const visual=tested?'I also tried the controls in narrow and wide previews.':'I couldn’t check the live screen here.'
  return [summary+' '+passed+' '+visual,
    '**Play** in Preview or use **Watch** to see a route. Move to take over. '+modes[spec.mode].controls+'.',
    'Use **Save app** to make a Windows app or a browser file.'].join('\n\n')
}

