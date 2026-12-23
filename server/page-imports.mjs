import {parse,tokenizer} from 'acorn'
import {posix} from 'node:path'
import {mentionedPaths} from './workspace.mjs'

const options={ecmaVersion:'latest',sourceType:'module'}
const label=path=>'\n\nRead-only import '+path

// Match a specifier only to a unique edge already resolved by the preview.
// Never open a path from source text, the walkthrough or the coverage trace.
function edge(graph,path,spec){
  const base=spec.startsWith('@/')?posix.join('src',spec.slice(2)):
    /^\.\.?\//.test(spec)?posix.join(posix.dirname(path),spec):null
  if(!base)return
  const hits=[...graph.get(path)].filter(p=>{
    const stem=p.slice(0,-posix.extname(p).length)
    return p===base||stem===base||stem===base+'/index'
  })
  if(hits.length===1)return hits[0]
}

// Read just leading import declarations. A TS annotation or JSX expression
// later in the file need not be parseable as JavaScript.
function bindings(graph,path,body){
  const names=new Map()
  try{
    let start
    for(const token of tokenizer(body.slice(0,16384),options)){
      const type=token.type.label
      if(start===undefined){
        if(type===';'||type==='string')continue
        if(type!=='import')break
        start=token.start
      }else if(type==='string'){
        const declaration=body.slice(start,token.end)
        start=undefined
        if(/^import\s+type\b/.test(declaration))continue
        const [node]=parse(declaration,options).body
        if(node?.type!=='ImportDeclaration')break
        const child=edge(graph,path,node.source.value)
        if(!child)continue
        if(!names.has(child))names.set(child,new Set())
        for(const s of node.specifiers)if(s.imported?.name)names.get(child).add(s.imported.name)
      }
    }
  }catch{ /* Unsupported syntax does not justify another dependency. */ }
  return names
}

// Imported policy values may be initialized before the measured interaction.
// Keep small leaf modules, or only the requested exports of a larger module.
// A single named re-export may supply those values through a public alias.
export function pageImports({files,imports:graph},selected,room){
  if(room<=0||!graph)return {paths:[],text:''}
  room=Math.min(room,2600)
  const pending=new Map(),parts=[],paths=[]
  let parseBudget=128*1024
  const statements=body=>{
    if(body.length>parseBudget)return []
    parseBudget-=body.length
    try{return parse(body,options).body}catch{return []}
  }
  const allowed=p=>p&&!selected.has(p)&&/\.(?:m?[jt]s|json)$/.test(p)&&
    Object.hasOwn(files,p)&&typeof files[p]==='string'&&mentionedPaths(JSON.stringify(p)).has(p)
  const add=(path,names,via)=>{
    if(!pending.has(path))pending.set(path,{names:new Set(),via:new Set()})
    const row=pending.get(path)
    for(const name of names||[])row.names.add(name)
    if(via)row.via.add(via)
  }
  for(const path of selected){
    const imports=graph.get(path)
    if(!imports||imports.size>6||!Object.hasOwn(files,path))continue
    let header
    for(const child of imports){
      if(!allowed(child))continue
      const body=files[child]
      if(!graph.has(child)&&Buffer.byteLength(body)+Buffer.byteLength(label(child)+':\n')<=1250){
        add(child)
        continue
      }
      if(child.endsWith('.json')||body.length>32768)continue
      header??=bindings(graph,path,files[path])
      const wanted=header.get(child)
      if(!wanted?.size)continue
      if(!graph.has(child)){add(child,wanted);continue}
      if(body.length>4096)continue
      for(const node of statements(body)){
        if(node.type!=='ExportNamedDeclaration'||!node.source)continue
        const target=edge(graph,child,node.source.value)
        if(!allowed(target)||graph.has(target))continue
        for(const {local,exported} of node.specifiers)if(local.name&&wanted.has(exported.name))
          add(target,[local.name],child+' exports '+local.name+' as '+exported.name)
      }
    }
  }
  for(const [path,{names,via}] of pending){
    if(paths.length===4)break
    const header=label(path)+(via.size?' (via '+[...via].join(', ')+')':'')
    const body=files[path]
    let part=header+':\n'+body
    if(Buffer.byteLength(part)>1250){
      if(!names.size||path.endsWith('.json')||body.length>32768)continue
      const lines=[]
      for(const node of statements(body)){
        const d=node.declaration
        if(node.type==='ExportNamedDeclaration'&&d?.type==='VariableDeclaration'&&d.kind==='const'&&
           d.declarations.length===1&&names.has(d.declarations[0].id.name))
          lines.push(body.slice(node.start,node.end))
      }
      if(!lines.length)continue
      part=header+' (selected declarations):\n'+lines.join('\n')
    }
    const size=Buffer.byteLength(part)
    if(size>1250||size>room)continue
    paths.push(path)
    parts.push(part)
    room-=size
  }
  return {paths,text:parts.join('')}
}
