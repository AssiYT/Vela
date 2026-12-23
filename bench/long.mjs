// A controlled repository trace. Moving the route rotates three real modules
// across fixed slots, keeping the query, answer and distractors identical.
const positions = ['early','middle','end']
const actions = ['preview','publish','schedule','duplicate']
const kinds = ['Page','Menu','Request']

function randomFor(seed) {
  // Stable fixture labels and shuffle only. No randomness at evaluation time.
  let state = seed + 41721
  return limit => {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0
    return Math.floor((state / 4294967296) * limit)
  }
}

function file(kind, data, tag) {
  const name = kinds[kind]
  return '// FILE src/studio/'+name.toLowerCase()+'s/'+tag+'.ts\n' +
    "import { define"+name+" } from '@studio/registry'\n\n" +
    'export default define'+name+'('+JSON.stringify(data,null,2)+')'
}

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k=>Object.hasOwn(value,k))
}

function gradeText(text, truth) {
  let obj
  try { obj=JSON.parse(text) }
  catch { return { passed:false, detail:'Invalid JSON' } }
  const fields=Object.keys(truth)
  if (!exactKeys(obj,['tool','arguments']) || obj.tool!=='trace' || !exactKeys(obj.arguments,fields))
    return { passed:false, detail:'Expected exactly one trace tool call with all five fields' }
  const wrong=fields.filter(k=>obj.arguments[k]!==truth[k])
  return wrong.length ? { passed:false, detail:'Mismatched fields: '+wrong.join(', ') }
    : { passed:true, detail:'Matched route, action binding and production endpoint' }
}

export function makeCase({position='middle',sections=60}={}) {
  const turn=positions.indexOf(position)
  if(turn<0) throw RangeError('position must be early, middle or end')
  if(!Number.isSafeInteger(sections)||sections<3||sections>20000) throw RangeError('Expected 3 to 20000 source sections')
  const pick=randomFor(sections)
  const pages=Math.floor(sections/3)
  const menus=Math.floor((sections+1)/3)
  const requests=sections-pages-menus
  const labels=new Set()
  const label=()=>{
    let value
    do { value=(100000+pick(900000)).toString() } while(labels.has(value))
    labels.add(value)
    return value
  }
  const menuNames=Array.from({length:menus},()=> 'menu-'+label())
  const requestNames=Array.from({length:requests},()=> 'op-'+label())
  const pageIndex=pick(pages)
  const menuOffset=pick(menus)
  const opOffset=pick(requests)
  const menuFor=i=>(i+menuOffset)%menus
  const opFor=(i,action)=>(i+opOffset+actions.indexOf(action))%requests

  const pageRows=Array.from({length:pages},(_,i)=>{
    const primary=actions[pick(actions.length)]
    return {
      path:'/studio/collections/'+label()+'/items',
      title:['Media library','Shared drafts','Event photos','Editorial queue'][pick(4)],
      layout:pick(2)?'list':'gallery',
      menu:menuNames[menuFor(i)], primary,
      secondary:actions[(actions.indexOf(primary)+1)%actions.length],
      emptyMessage:'No items in this collection.',
      allowSelection:true
    }
  })
  const menuRows=menuNames.map((id,i)=>({
    id, alignment:pick(2)?'left':'right',
    items:Object.fromEntries(actions.map(action=>[action,{
      operation:requestNames[opFor(i,action)],
      confirm:action==='publish'
    }]))
  }))
  const requestRows=requestNames.map(id=>{
    const job=label()
    const method=['POST','PUT','PATCH'][pick(3)]
    const path='/api/v'+(1+pick(3))+'/workflows/'+job+'/jobs'
    return {id, production:{method,path},
      preview:{method:'POST',path:'/sandbox/workflows/'+job+'/jobs'},
      timeoutMs:5000, responseType:'json'}
  })

  const page=pageRows[pageIndex]
  const menuIndex=menuFor(pageIndex)
  const opIndex=opFor(menuIndex,page.primary)
  const endpoint=requestRows[opIndex]
  const truth={menu:page.menu, action:page.primary, operation:endpoint.id, ...endpoint.production}
  const indices=[pageIndex,menuIndex,opIndex]
  const dependencies=[], others=[]
  for(const [kind,rows] of [pageRows,menuRows,requestRows].entries()) {
    rows.forEach((row,i)=>{
      const source=file(kind,row,label())
      if(i===indices[kind])dependencies[kind]=source
      else others.push(source)
    })
  }
  for(let i=others.length-1;i>0;i--) {
    const j=pick(i+1)
    ;[others[i],others[j]]=[others[j],others[i]]
  }
  const slots=[0.06,0.5,0.94].map(r=>Math.floor(sections*r))
  const selected=indices.map((_,k)=>slots[(turn+k)%3])
  const source=Array.from({length:sections},(_,i)=>{
    const k=selected.indexOf(i)
    return k<0?others.pop():dependencies[k]
  }).join('\n\n')
  const messages=[
    {role:'system', content:'You are a read-only coding assistant. Trace the requested UI action through the source modules. Return only one JSON tool call with exactly this shape: {"tool":"trace","arguments":{"menu":"<menu ID>","action":"<action key>","operation":"<operation ID>","method":"<HTTP verb>","path":"<endpoint path>"}}. Preserve spelling and case. Do not write explanations or Markdown.'},
    {role:'user', content:source+'\n\nA user clicks the primary button at '+page.path+'. Which production request runs? Match the exact page path. Follow its menu ID and primary action key to the menu items, then resolve that operation ID in the request registry. Return the trace tool call.'}
  ]
  return {
    messages, position, sections, target:page.path,
    // These are one-based file numbers, never included in the prompt.
    locations:{page:selected[0]+1,menu:selected[1]+1,request:selected[2]+1},
    expected:{tool:'trace',arguments:{...truth}},
    grade:text=>gradeText(text,truth)
  }
}

