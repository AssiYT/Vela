// The baseline always comes from a bundled Vela mode. Compare a local edit
// inside the same isolated preview used for page checks. Project source is
// passed to the compiler as data, never imported by the desktop service.
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {bundle} from '../bundle.mjs'
import {planRoutes,replay,observations,styles} from './explore.js'

export async function auditControls(input,spec,mode,proof,tryPage,signal){
  if(!tryPage||!proof.ok||!['arena','race','platform','quest'].includes(spec.mode))return
  signal.throwIfAborted()
  input.validate()
  const levels=planRoutes(mode,spec,proof.levels)
  const reference=replay(mode,spec,levels)
  const id='audit'+randomUUID().replaceAll('-','')
  const entry=id+'.js',probe=id+'-probe.js'
  const run=`import * as actual from './${spec.mode}.js'
import {replay,compare} from './${probe}'
const rows=replay(actual,${JSON.stringify(spec)},${JSON.stringify(levels)})
const diff=compare(${JSON.stringify(reference)},rows)
document.documentElement.dataset.velaAudit=String(diff?1+diff.index*16+diff.field:0)`
  // Only dependencies captured by the actual game entry are available here.
  const source=await bundle({read(path){
    if(path===entry)return run
    if(path===probe)return readFileSync(new URL('./explore.js',import.meta.url),'utf8')
    if(!Object.hasOwn(input.files,path))throw Error('Missing local game code.')
    return input.files[path]
  }},entry)
  input.validate()
  const files={'index.html':'<!doctype html><body><script type="module" src="'+entry+'"></script>',[entry]:' '}
  const preview={entry:'index.html',bundles:{[entry]:source}}
  const result=await tryPage(files,[],signal,{startup:true,probe:'game-audit',width:390,preview,timeoutMs:5600})
  signal.throwIfAborted()
  input.validate()
  if(result?.count!==0||result.reason||!Number.isSafeInteger(result.code)||result.code<0)return
  if(result.code===0){
    const runs=levels.reduce((n,stage)=>n+stage.probes.length,0)
    return {match:true,detail:'The game rules matched the original design on recorded routes, control checks and '+
      runs+' extra '+(runs===1?'run':'runs')+' for this game.'}
  }
  const index=Math.floor((result.code-1)/16),field=(result.code-1)%16
  if(!reference[index]||field>observations.length)return
  const [level,style,tick]=reference[index]
  const group=field===0?'duration':observations[field-1]
  return {match:false,level,style,tick,group,detail:'Stage '+level+' · '+styles[style]+' · '+group+
    ' differed from the original design within '+(Math.ceil(tick/6)/10)+' s. Check that this change was intended.'}
}

