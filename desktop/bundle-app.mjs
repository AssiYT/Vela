import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {saveDesktopApp} from './save-app.mjs'

export function appRuntime(root,resources,format='windows'){
  const folder=resources?path.join(resources,'app-host'):path.join(root,'build','app-host')
  const launcher=path.join(folder,'App.exe'),notices=path.join(folder,'Notices.txt')
  try{
    const manifest=JSON.parse(fs.readFileSync(path.join(root,'build','app-host.json'),'utf8'))
    for(const file of format==='browser'?[notices]:[launcher,notices]){
      const info=fs.lstatSync(file)
      if(!info.isFile()||info.size<100||info.size>8*1024*1024)throw Error()
      const bytes=fs.readFileSync(file)
      if(file===launcher&&bytes.readUInt16LE(0)!==0x5a4d)throw Error()
      if(createHash('sha256').update(bytes).digest('hex')!==manifest[path.basename(file)])throw Error()
      if(format==='browser'){
        const all=bytes.toString('utf8')
        const start=all.indexOf('react (when bundled)')
        if(start<0||all.slice(start).includes('--'))throw Error()
        return {terms:all.slice(start)}
      }
    }
  }catch{throw Error('An export component is missing or damaged. Reinstall Vela before saving an app.')}
  return {launcher,notices}
}

// Only the hidden renderer constructs the document. Require the exact same
// export at both widths, and retain every source dependency through Save.
export const makeWindowsApp=options=>makeApp({...options,format:'windows'})

export async function makeApp({input,choose,tryPage,runtime,signal,format='windows'}){
  if(format!=='windows'&&format!=='browser')throw Error('Choose a supported export format.')
  let html
  const game=Object.hasOwn(input.files??{},'game-design.json')&&input.files['game.js']?.includes("import {play} from './play.js'")
  for(const width of [390,1040]){
    input.validate()
    const result=await tryPage(input.files,[],signal,{startup:true,standalone:true,...(game?{probe:'game'}:{}),width,preview:input.preview,timeoutMs:10000})
    signal.throwIfAborted()
    if(result?.reason==='blank')throw Error('The app opened to a blank screen at '+width+' px. Ask Vela to fix the first screen before saving.')
    if(result?.reason==='uncaught')throw Error('The app hit an error on startup at '+width+' px. Open Preview to see what went wrong.')
    if(!result||result.count!==0||result.reason||typeof result.html!=='string'||!result.html.startsWith('<!doctype html>'))
      throw Error('Could not verify the app at '+width+' px. Check Preview and try again.')
    if(html!==undefined&&html!==result.html)throw Error('The app changed while opening. Save again from the latest preview.')
    html=result.html
  }
  input.validate()
  const parent=await choose(input.name)
  if(!parent)return null
  signal.throwIfAborted()
  // An exported executable should never be mixed with project sources.
  const inside=path.relative(fs.realpathSync.native(input.root),fs.realpathSync.native(parent))
  if(!path.isAbsolute(inside)&&inside!=='..'&&!inside.startsWith('..'+path.sep))
    throw Error('Choose a folder outside the project, such as your Desktop.')
  const {launcher,notices,terms}=runtime(format)
  if(format==='browser'){
    if(typeof terms!=='string'||!terms.trim()||terms.includes('--'))throw Error('Missing browser notices.')
    html+='\n<!--\n'+terms+'\n-->\n'
  }
  signal.throwIfAborted()
  return saveDesktopApp({parent,name:input.name,launcher,notices,html,format,validate:input.validate})
}

