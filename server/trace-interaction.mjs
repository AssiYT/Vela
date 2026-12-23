import {createHash} from 'node:crypto'
import {SourceMap} from 'node:module'
import {bundle} from './bundle.mjs'
import {componentPath} from './preview-entry.mjs'

// The diagnostic replay uses unchanged production JavaScript. Maps, source
// paths and line data are kept on the host. Include only functions actually
// entered after the chosen action. This is a ranking hint, never edit scope.
function program(code,raw){
  const starts=[0],escapes=[]
  for(let i=0;i<code.length;i++)if(code.charCodeAt(i)===10)starts.push(i+1)
  const expected=code.replace(/<\/script/gi,(_,pos)=>{
    escapes.push(pos+1+escapes.length)
    return '<\\/script'
  })
  const signature={hash:createHash('sha256').update(expected).digest('hex'),size:expected.length}
  const map=new SourceMap(raw)
  const count=(table,offset)=>{
    let a=0,b=table.length
    while(a<b){
      const m=(a+b)>>>1
      if(table[m]<=offset)a=m+1
      else b=m
    }
    return a
  }
  function locate(start,end){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>expected.length)return
    if(start===0&&end===expected.length)return
    start-=count(escapes,start)
    end-=count(escapes,end-1)
    const row=count(starts,start)-1
    const entry=map.findEntry(row,start-starts[row])
    if(entry.generatedLine!==row||entry.generatedColumn!==start-starts[row]||
       !entry.originalSource?.startsWith('project:')||end<=start)return
    const path=entry.originalSource.slice(8)
    return {path,line:entry.originalLine+1,column:entry.originalColumn+1}
  }
  return {signature,locate}
}

const action=new Set(['click','check','choose','fill'])
export async function traceInteraction(compiled,steps,tryPage,signal){
  const {failure,files,preview,validate}=compiled
  if(!failure||Object.values(files).some(s=>s.includes('sourceMappingURL=')))return []
  const at=steps.findLastIndex((s,i)=>i<failure.count&&action.has(s.op))
  if(at<0)return []
  try{
    validate()
    const programs=[]
    for(const [path,original] of Object.entries(preview.bundles)){
      const {code,map}=await bundle({read:p=>files[p]},path,{mount:preview.entry===path&&componentPath.test(path),withMap:true})
      signal.throwIfAborted()
      if(!map||original.code!==code)return []
      programs.push(program(code,map))
    }
    const coverage={at,scripts:programs.map(p=>p.signature)}
    const replay=await tryPage(files,steps,signal,{width:failure.width,preview,coverage})
    validate()
    if(replay?.reason!==failure.reason||replay.count!==failure.count||
       !Array.isArray(replay.ranges)||replay.ranges.length>4096)return []
    const selected=new Map(),sources=new Map()
    for(const [index,start,end] of replay.ranges){
      if(!Number.isInteger(index))continue
      const point=programs[index]?.locate(start,end)
      if(!point||!Object.hasOwn(files,point.path))continue
      const {path,line,column}=point
      if(!Number.isSafeInteger(line)||!Number.isSafeInteger(column)||line<1||column<1)continue
      if(!selected.has(path)&&selected.size>=16)continue
      if(!sources.has(path))sources.set(path,files[path].split('\n'))
      const original=sources.get(path)[line-1]
      if(!original||column>original.length)continue
      if(!selected.has(path))selected.set(path,new Map())
      const hits=selected.get(path)
      if(hits.size<6&&!hits.has(line))hits.set(line,column)
    }
    return [...selected].map(([path,lines])=>({path,lines:[...lines.keys()],columns:[...lines.values()]}))
  }catch{signal.throwIfAborted();return []}
}
