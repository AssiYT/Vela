import { createHash, randomUUID } from 'node:crypto'
import {parse} from 'acorn'

// Only remember digests for files actually bundled in this workspace. The
// iframe is untrusted, even when it repeats a genuine compiler coordinate.
const compiled = new WeakMap()
const digest = text => createHash('sha256').update(text).digest('hex')

// Read coordinates from actual host-element calls in the finished bundle.
// Source text alone can also contain JSX inside comments and string literals.
// A change in the compiler's output format disables only this optional hint.
function emitted(code,id,sources) {
  const calls=[]
  let name
  if(code.length>5*1024*1024||!code.includes('fileName:'))return []
  const stack=[parse(code,{ecmaVersion:'latest',sourceType:'module'})]
  while(stack.length){
    const node=stack.pop()
    if(node.type==='FunctionDeclaration'&&node.params.length===5&&node.end-node.start<768&&
       code.slice(node.start,node.end).includes(id))name=node.id?.name
    if(node.type==='CallExpression'&&node.callee.type==='Identifier'&&node.arguments.length===6&&
       node.arguments[4]?.type==='ObjectExpression')calls.push(node)
    for(const child of Object.values(node)){
      if(Array.isArray(child)){
        for(const n of child)if(n?.type)stack.push(n)
      }else if(child?.type)stack.push(child)
    }
  }
  const sites=[]
  for(const node of calls){
    if(node.callee.name!==name)continue
    const tag=node.arguments[0]?.value
    if(typeof tag!=='string'||!/^[a-z][\w-]{0,80}$/.test(tag))continue
    const props=node.arguments[4].properties
    if(props.length!==3||props.some(p=>p.computed||p.value?.type!=='Literal'))continue
    const {fileName,lineNumber:line,columnNumber:column}=Object.fromEntries(props.map(p=>[p.key.name,p.value.value]))
    if(typeof fileName!=='string'||!fileName.startsWith('project:'))continue
    const path=fileName.slice(8)
    if(!sources.has(path)||!Number.isSafeInteger(line)||!Number.isSafeInteger(column))continue
    sites.push({path,line,column,tag})
    if(sites.length>=16384)break
  }
  return sites
}

export function previewTrace(workspace) {
  const id = randomUUID()
  // Keep the installed production React runtime. Never modify the DOM, clone
  // an element, attach a ref or add props that could leak into user code.
  const adapter = `
    import {jsx,jsxs,Fragment} from 'react/jsx-runtime'
    export {Fragment}
    export function jsxDEV(type,props,key,many,location) {
      const node = (many ? jsxs : jsx)(type,props,key)
      if (typeof type === 'string' && location) {
        try {
          globalThis[Symbol.for('vela.jsx')]?.(node.props,'${id}',location)
        } catch {}
      }
      return node
    }`
  // A byte-identical rebuild can use the same immutable coordinates under
  // a fresh preview id. Keep the existing per-workspace access checks.
  function register(record) {
    if(!record)return
    const cache = compiled.get(workspace) ?? new Map()
    cache.set(id,record)
    if (cache.size > 24) cache.delete(cache.keys().next().value)
    compiled.set(workspace,cache)
    return record
  }
  return { id, adapter, register, remember(sources,code) {
    let points
    try { points=emitted(code,id,sources) } catch { return }
    if(!points.length)return
    const files = new Map()
    for (const [file,body] of sources)
      if (/\.[jt]sx?$/.test(file)) files.set(file,digest(body))
    return register({files,points})
  }}
}

// esbuild reports 1-based UTF-16 coordinates. Check the original spelling,
// including the tag boundary, before using it as a static JSX anchor.
export function jsxOffset(body,{line,column,tag}) {
  if (!Number.isSafeInteger(line) || line < 1 || line > body.length ||
      !Number.isSafeInteger(column) || column < 1 || column > body.length ||
      !/^[a-z][\w-]{0,80}$/.test(tag)) return
  let start=0
  for (let i=1;i<line;i++) {
    start=body.indexOf('\n',start)+1
    if (!start) return
  }
  const pos=start+column-1
  if (pos>=body.length || /[\r\n]/.test(body.slice(start,pos)) || !body.startsWith('<'+tag,pos)) return
  const end=pos+1+tag.length
  if (/[\s/>]/.test(body[end]||'')) return end
}

export function previewOrigin(workspace,source,tag) {
  if (!source) return
  const {id,file,line,column} = source
  const record=compiled.get(workspace)?.get(id)
  const expected = record?.files.get(file)
  if (!expected||!record.points.some(p=>p.path===file&&p.line===line&&p.column===column&&p.tag===tag)) return
  let body
  try { body = workspace.inspect(file) } catch { return }
  if (typeof body !== 'string' || digest(body) !== expected) return
  const point = {path:file,line,column,tag}
  if (jsxOffset(body,point) === undefined) return
  return {point,body}
}
