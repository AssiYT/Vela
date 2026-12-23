import {parse} from 'acorn'
import {posix} from 'node:path'
import {build} from 'esbuild'
import {scriptCandidates} from './imports.mjs'
import {jsxOffset} from './preview-source.mjs'
import {quotedPhrases} from './workspace.mjs'

const loaders={'.js':'jsx','.jsx':'jsx','.mjs':'js','.ts':'ts','.mts':'ts','.tsx':'tsx'}
const script=file=>!/\.d\.m?ts$/.test(file)&&Object.hasOwn(loaders,posix.extname(file))
const trace=/\b(?:trace|follow|why|wrong|bug|fix|broken|implementations?|calculat\w+|helpers?|dependenc\w+|calls?|imports?|fails?|failing)\b/i

// An interaction report often names the visible label but not the binding.
// Resolve only a single literal label and a directly imported handler. This
// adds reading context. It never designates a file as an edit target.
const interaction=/\b(?:buttons?|click(?:ing|ed|s)?|tap(?:ping|ped|s)?|press(?:ing|ed)?|onClick|onPress)\b/i
const marker='__velaElement'
const relativeImport=/^(?:\.\/|(?:\.\.\/)+)(?:[^./][^/]*\/)*[^./][^/]*$/u
// Require a unique location among UI files, even if the same directory
// also contains many controllers. A matching button is checked separately.
export function screenMatch(prose,retrieved){
  const first=retrieved[0]
  if(!interaction.test(prose)||prose.length>1200||retrieved.length<2||!/[.][jt]sx$/i.test(first))return
  const words=new Set(prose.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}_-]+/gu))
  const score=p=>new Set(posix.dirname(p).normalize('NFC').toLowerCase().split('/').filter(d=>words.has(d))).size
  const best=score(first)
  if(best>=2&&retrieved.slice(1).every(p=>!/[.][jt]sx$/i.test(p)||score(p)<best))return first
}

function eventImport(nodes,prompt,point){
  const words=text=>text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ')||''
  const phrase=' '+words(prompt)+' '
  const quotes=new Set(quotedPhrases(prompt).map(words))
  const match=node=>{
    if(node?.type!=='Literal'||typeof node.value!=='string'||node.value.length>140)return false
    const key=words(node.value)
    return !!key&&(quotes.has(key)||key.includes(' ')&&phrase.includes(' '+key+' '))
  }
  const element=n=>n?.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name===marker
  const key=p=>p.key.name??p.key.value
  const imports=new Map()
  for(const n of nodes)if(n.type==='ImportDeclaration')for(const s of n.specifiers)
    if(s.type!=='ImportNamespaceSpecifier')imports.set(s.local.name,n.source.value)
  const plain=props=>props?.type==='ObjectExpression'&&props.properties.every(p=>p.type==='Property'&&!p.computed)
  const stack=nodes.map(node=>({node}))
  let binding,owner,submit=false,left=4500
  while(stack.length){
    const {node,form,scope}=stack.pop()
    if(!node?.type)continue
    if(--left<0)return
    const here=/^(?:ArrowFunctionExpression|FunctionDeclaration|FunctionExpression)$/.test(node.type)?node:scope
    const jsx=element(node)
    const container=jsx&&node.arguments[0]?.value==='form'?node:form
    for(const child of Object.values(node)){
      if(Array.isArray(child)){
        for(const n of child)if(n?.type)stack.push({node:n,form:container,scope:here})
      }else if(child?.type)stack.push({node:child,form:container,scope:here})
    }
    if(!jsx)continue
    const [tag,props,...children]=node.arguments
    const propsList=props?.properties||[]
    const named=propsList.some(p=>p.type==='Property'&&!p.computed&&['label','aria-label','children'].includes(key(p))&&match(p.value))
    if(point){
      if(tag?.value!==point.tag||!propsList.some(p=>p.type==='Property'&&key(p)===marker))continue
    }else if(!named&&!children.some(c=>match(c)||element(c)&&c.arguments.slice(2).some(match)))continue
    if(props?.type!=='Literal'&&!plain(props))return
    let actions=propsList.filter(p=>['onClick','onPress'].includes(key(p)))
    if(actions.length&&form&&tag?.value==='button'&&
       !propsList.some(p=>key(p)==='type'&&p.value.value==='button')&&
       (!plain(form.arguments[1])||form.arguments[1].properties.some(p=>key(p)==='onSubmit')))return
    if(!actions.length&&form&&tag?.value==='button'){
      if(!plain(form.arguments[1])||propsList.some(p=>key(p)==='form'||key(p)==='type'&&p.value.value!=='submit'))return
      actions=form.arguments[1].properties.filter(p=>key(p)==='onSubmit')
      submit=true
    }
    if(!actions.length)continue
    if(binding||actions.length!==1)return
    let fn=actions[0].value
    if(fn.type==='ArrowFunctionExpression'){
      let call=fn.body
      if(call.type==='BlockStatement'&&call.body.length===1){
        const only=call.body[0]
        call=only.type==='ReturnStatement'?only.argument:only.expression
      }
      // In an identified callback, follow setRows(update(rows)) without
      // guessing about expression trees, shadowed names, or multiple calls.
      if(point&&call?.type==='CallExpression'&&!call.optional&&call.callee.type==='Identifier'&&
         /^set[A-Z]/.test(call.callee.name)&&!imports.has(call.callee.name)&&call.arguments.length===1){
        const inner=call.arguments[0]
        if(inner.type==='CallExpression'&&!inner.optional&&inner.callee.type==='Identifier'&&imports.has(inner.callee.name)){
          if(fn.params.length||here?.params.some(p=>p.type!=='Identifier'||p.name===inner.callee.name)||
             here?.body.type==='BlockStatement'&&here.body.body.some(n=>n.id?.name===inner.callee.name||
               n.declarations?.some(d=>d.id.type!=='Identifier'&&d.id.type!=='ArrayPattern'||d.id.name===inner.callee.name||
                 d.id.elements?.some(e=>e&&e.name===inner.callee.name))))return
          call=inner
        }
      }
      if(call?.type!=='CallExpression'||!call.arguments.every(a=>a.type==='Identifier'||a.type==='Literal'||
        a.type==='UnaryExpression'&&['+','-'].includes(a.operator)&&typeof a.argument.value==='number'))return
      fn=call.callee
    }
    if(fn.type!=='Identifier')return
    binding=fn.name
    owner=scope
  }
  if(!binding)return
  if(imports.has(binding))return {spec:imports.get(binding),binding}
  // A submit callback can come from an imported hook, for example
  // const submit = useForm(save). Include both imported sources as context.
  if(!submit||owner?.body.type!=='BlockStatement')return
  const declarations=owner.body.body.filter(n=>n.type==='VariableDeclaration'&&n.kind==='const')
    .flatMap(n=>n.declarations).filter(d=>d.id.name===binding)
  const init=declarations.length===1?declarations[0].init:null
  if(init?.type!=='CallExpression'||init.callee.type!=='Identifier'||!/^use[A-Z]/.test(init.callee.name)||
     init.arguments.length!==1||init.arguments[0].type!=='Identifier')return
  const hook=imports.get(init.callee.name),spec=imports.get(init.arguments[0].name)
  if(hook&&spec)return {spec,hook}
}

// Ask esbuild which external value imports survive after dropping unused
// exports. A caller and a re-exporting module may each have many imports.
// The virtual graph consists only of strings we have already read.
async function liveLinks(file,body,parent,focus) {
  // Resolve only the source already seen along this chain. Following the
  // original binding through every hop keeps a renamed re-export unambiguous.
  const sources=new Map([['target',{file,body}]]),next=new Map()
  let root='target',symbol=focus
  for(let caller=parent;caller;caller=caller.parent){
    const id='caller-'+sources.size
    sources.set(id,caller)
    next.set(id,root)
    root=id
    symbol=caller.focus
  }
  if(symbol)sources.set('selection',{file:'select.js',body:'export { '+symbol+' as selected } from "entry"'})
  const edges=new Map()
  const plugin={name:'context-only',setup(ctx){
    ctx.onResolve({filter:/.*/},({kind,path,importer})=>{
      const local=id=>({path:id,namespace:'memory'})
      if(kind==='entry-point')return local(symbol?'selection':root)
      if(importer==='selection')return local(root)
      if(kind==='import-statement'&&next.has(importer)&&path===sources.get(importer).spec)return local(next.get(importer))
      const id='out-'+edges.size
      if(kind==='import-statement'&&importer==='target')edges.set(id,path)
      else edges.set(id,null)
      return {path:id,external:true,sideEffects:false}
    })
    ctx.onLoad({filter:/.*/,namespace:'memory'},({path})=>{
      const text=sources.get(path)
      return {contents:text.body,loader:loaders[posix.extname(text.file)]}
    })
  }}
  const {metafile,warnings}=await build({entryPoints:['memory'],plugins:[plugin],
    tsconfigRaw:{},bundle:true,treeShaking:true,write:false,format:'esm',
    target:'esnext',metafile:true,logLevel:'silent'})
  if(warnings.length)return []
  return [...new Set(Object.values(metafile.outputs)[0].imports.map(e=>edges.get(e.path)).filter(Boolean))]
}

// Start without resolving anything. Only disambiguate a branch when there
// is a caller or one explicitly named export to trace.
async function direct(file,body,parent,words,extra=false,gesture,requireEvent=false,point) {
  const button=gesture&&!parent&&!body.includes(marker)&&/\bon(?:Click|Press|Submit)\s*=/.test(body)
  // Mark the verified opening tag in a throwaway parse only. This survives
  // TypeScript lowering and distinguishes two expressions on the same line.
  let contents=body
  if(point){
    const offset=jsxOffset(body,point)
    if(!button||offset===undefined)return
    contents=body.slice(0,offset)+' '+marker+body.slice(offset)
  }
  const result=await build({stdin:{contents,loader:loaders[posix.extname(file)]},
    tsconfigRaw:{},...(button?{jsxFactory:marker}:{}),bundle:false,write:false,treeShaking:false,format:'esm',
    target:'esnext',metafile:true,logLevel:'silent'})
  if(result.warnings.length)return
  const output=Object.values(result.metafile.outputs)[0]
  if(output.imports.length>64)return
  let specs=new Set(output.imports.filter(e=>e.kind==='import-statement'&&
    scriptCandidates(file,e.path).length).map(e=>e.path))
  if(!specs.size)return
  const mentioned=output.exports.filter(n=>/^[a-zA-Z_$][\w$]{0,80}$/.test(n)&&n!=='default'&&words.has(n))
  const focus=mentioned.length===1?mentioned[0]:undefined
  const nodes=syntax(result.outputFiles[0].text)
  const forwarded=forwarding(nodes)
  if(extra&&!forwarded)return
  if(parent||specs.size>1&&focus){
    const live=await liveLinks(file,body,parent,focus)
    specs=new Set(live.filter(p=>specs.has(p)))
    // External star exports survive bundling. Only an explicit binding
    // requested by name is guaranteed to take precedence over them.
    const preferred=forwarded?.get(parent?parent.imported:focus)
    if(specs.size>1&&specs.has(preferred))specs=new Set([preferred])
  }
  const event=button?eventImport(nodes,gesture,point):undefined
  const matched=event&&specs.has(event.spec)
  const hook=matched&&specs.has(event.hook)?event.hook:undefined
  if(matched)specs=new Set([event.spec])
  else if(requireEvent)return
  if(specs.size!==1)return
  const [spec]=specs
  if(!relativeImport.test(spec))return
  return {file,body,spec,focus,parent,event:!!matched,hook,imported:singleImport(nodes,spec,point&&matched?event.binding:undefined),depth:1+(parent?.depth??0),named:parent?parent.named:!!focus}
}

// Analyze the ESM esbuild has already emitted. Types have been removed,
// and named re-exports become an import followed by an export list.
function syntax(code){
  try{return parse(code,{sourceType:'module',ecmaVersion:'latest'}).body}
  catch{return []}
}
function singleImport(nodes,spec,binding){
  const uses=nodes.filter(n=>n.source?.value===spec)
  if(uses.length!==1||uses[0].type!=='ImportDeclaration')return
  const refs=uses[0].specifiers.filter(s=>!binding||s.local.name===binding)
  if(refs.length!==1)return
  const [ref]=refs
  if(ref.type==='ImportSpecifier')return ref.imported.name
  if(ref.type==='ImportDefaultSpecifier')return 'default'
}
function forwarding(nodes){
  if(!nodes.length)return
  const imports=new Map(),explicit=new Map()
  for(const n of nodes){
    if(n.attributes?.length)return
    if(n.type==='ImportDeclaration'&&n.specifiers.length){
      for(const ref of n.specifiers)imports.set(ref.local.name,n.source.value)
    }else if(n.type!=='EmptyStatement'&&n.type!=='ExportAllDeclaration'&&
      !(n.type==='ExportNamedDeclaration'&&n.specifiers.length&&!n.declaration))return
  }
  for(const n of nodes)if(n.type==='ExportNamedDeclaration'){
    for(const ref of n.specifiers){
      const path=n.source?.value??imports.get(ref.local.name)
      if(!path)return
      if(ref.exported.name)explicit.set(ref.exported.name,path)
    }
  }
  return explicit
}

export function contextLinks({workspace,paths,pins,exact,point,retrieved,prose,stop,onEvent}){
  const anchors=new Set([...pins,...exact].filter(p=>typeof p==='string'&&paths.has(p)&&script(p)))
  if(point&&script(point.path)&&paths.has(point.path))anchors.add(point.path)
  const gesture=interaction.test(prose)&&prose.length<=1200?prose:null
  const implicit=!anchors.size&&!pins.length&&retrieved[0]&&script(retrieved[0])
  const tracing=trace.test(prose)
  if(implicit&&(tracing||gesture))anchors.add(retrieved[0])
  const requireEvent=implicit&&!tracing
  if(!anchors.size)return
  const parents=new Map(),words=new Set(prose.match(/[a-zA-Z_$][\w$]*/g))
  // An explicit trace or named export can continue through small forwarding
  // modules. Stay inside the eight-file prompt and preserve the ordinary limit.
  const requested=/\b(?:trace|follow)\b/i.test(prose)
  let left=2,forwards=3,parses=7
  return async (queue,index,body)=>{
    const file=queue[index].path
    if(!(left||forwards)||!parses||index>=7||!anchors.has(file)||Buffer.byteLength(body)>65536||
      !/\b(?:import|from)\b/.test(body))return
    const parent=parents.get(file)
    const extra=!left&&parent?.depth>=2&&(requested||parent.named)&&Buffer.byteLength(body)<=8192
    if(!left&&!extra)return
    const rest=queue.slice(index+1)
    const priority=rest.filter(f=>f.score>=15500)
    if(index+1+priority.length>=8)return
    parses--
    try{
      const source=point?.path===file&&!parent?point:undefined
      const edge=await direct(file,body,parent,words,extra,source?'selected':gesture,!!source||requireEvent&&!parent,source)
      stop()
      if(!edge)return
      const resolve=spec=>{
        if(!spec||!relativeImport.test(spec))return
        const hits=scriptCandidates(file,spec).filter(p=>
          !/(?:^|\/)(?:private|appdata)\//i.test(p)&&(paths.has(p)||workspace.indexStamp?.(p)))
        if(hits.length===1)return hits[0]
      }
      const path=resolve(edge.spec)
      if(!path)return
      const hook=resolve(edge.hook)
      const focused=edge.event&&onEvent?.(path,file)
      if(queue.slice(0,index+1).some(f=>f.path===path))return
      if(extra)forwards--
      else left--
      parents.set(path,edge)
      anchors.add(path)
      if(priority.some(f=>f.path===path))return
      const base=posix.basename(file).toLowerCase()
      const related=hook&&hook!==path&&!queue.slice(0,index+1).concat(priority).some(f=>f.path===hook)?
        [{path:hook,score:14500}]:[]
      const tail=focused?[]:rest.filter(f=>f.score<15500&&f.path!==path&&f.path!==hook&&
        (f.score>=9000||posix.basename(f.path).toLowerCase()!==base))
      const next=[...priority,{path,score:15000},...related,...tail].slice(0,7-index)
      queue.splice(index+1,rest.length,...next)
    }catch{stop()} // Missing, protected or ambiguous files are optional.
  }
}
