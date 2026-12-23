import {isDeepStrictEqual} from 'node:util'
import {casesFrom,reportedExample,reviewValues} from './request-examples.mjs'
import {editorExamples} from './test-examples.mjs'
import {directExamples} from './journey.mjs'
import {mentionedPaths} from './workspace.mjs'

const invocation=(fn,args)=>fn+'('+args.map(v=>JSON.stringify(v)).join(', ')+')'
const safe=text=>text.length<=520&&!/[\r\n\u202a-\u202e\u2066-\u2069]/u.test(text)

function parse(input){
  if(typeof input!=='string'||!safe(input)||!/^[a-zA-Z_$][\w$]{0,62}[ \t]*\(/.test(input))return
  try{
    const cases=casesFrom(input+' → null')
    if(cases?.length===1&&safe(invocation(cases[0].fn,cases[0].args)))return cases[0]
  }catch{}
}

// Vary one argument at a time. These probes are examples, never oracles.
// Never insert code or infer whether the original or the new output is right.
function variants(v){
  if(typeof v==='number')return [0,v-1,v+1,1,-1,-v].filter(n=>Number.isFinite(n)&&!Object.is(n,-0)&&(!Number.isInteger(n)||Number.isSafeInteger(n)))
  if(typeof v==='boolean')return [!v]
  if(typeof v==='string'){
    const a=Array.from(v)
    return ['',v.trim(),a.slice(0,-1).join(''),v+' ',v+'  ',' '+v,v+v,v.toUpperCase()]
  }
  if(Array.isArray(v))return [[],v.slice(0,1),v.slice(1),v.slice().reverse(),[...v,...v]]
  if(v&&typeof v==='object'){
    const entries=Object.entries(v)
    return [{},...entries.slice(0,4).map(([k])=>Object.fromEntries(entries.filter(([j])=>j!==k)))]
  }
  return []
}

function samples({fn,args}){
  const cases=[{fn,args}],options=args.map(variants)
  for(let i=0;i<8;i++)for(let j=0;j<options.length&&cases.length<8;j++){
    if(i>=options[j].length)continue
    const next=args.slice()
    next[j]=options[j][i]
    if(safe(invocation(fn,next))&&!cases.some(c=>isDeepStrictEqual(c.args,next)))cases.push({fn,args:next})
  }
  return cases
}

// Suggestions are visible and editable before any function runs.
function suggestion(path,source,w,report){
  const one=reportedExample(report)?.cases[0]
  // Multi-file requests can contain an example for a different source.
  const paths=one&&mentionedPaths(report)
  if(one&&paths.size===1&&paths.has(path)){
    const text=invocation(one.fn,one.args)
    if(parse(text))return {call:text}
  }
  const groups=editorExamples(path,source,w)
  if(groups.length&&groups.every(g=>g.fn===groups[0].fn&&g.testPath===groups[0].testPath&&g.file===path)){
    const g=groups[0]
    const first=casesFrom(g.prompt.slice(g.prompt.indexOf('\n')+1))?.[0]
    if(first){
      const text=invocation(first.fn,first.args)
      if(parse(text))return {call:text,testPath:g.testPath}
    }
  }
  return {call:''}
}

export async function compareExamples(w,{path,call,report},signal){
  if(typeof path!=='string'||path.length>160||!/^([\w-][\w.-]*\/)*[\w-][\w.-]*\.m?[jt]s$/.test(path)||
     /\.(?:d|spec|test)\.m?[jt]s$/.test(path))throw Error('Choose a changed JavaScript or TypeScript source file.')
  const changed=()=>w.changes().find(c=>c.path===path)
  const file=changed()
  if(typeof file?.before!=='string'||typeof file.after!=='string'||file.before===file.after)
    throw Error('This comparison needs two versions of an existing file.')
  const current=()=>{
    signal.throwIfAborted()
    const c=changed()
    if(c?.before!==file.before||c?.after!==file.after||w.readOriginal(path)!==file.before||w.inspect(path)!==file.after)
      throw Error('This file changed. Reopen Review and compare again.')
  }
  current()
  if(call===undefined)return suggestion(path,file.after,w,report)
  const requested=parse(call)
  if(!requested)throw Error('Enter one function call with JSON arguments, such as minutes(90).')
  const cases=samples(requested)
  const run=async source=>{
    const values=await reviewValues(path,source,cases,signal)
    current()
    if(!values)throw Error('Could not compare these inputs. Use a small, standalone exported function with stable JSON results.')
    return values
  }
  const before=await run(file.before),after=await run(file.after)
  const rows=cases.flatMap(({fn,args},i)=>{
    if(!before[i]||!after[i])return []
    const call=invocation(fn,args)
    const result=value=>{
      if(!value.text)return value
      // Only offer an editable Try message that round-trips exactly.
      const request=call+' → '+value.text,prompt='Try: '+path+'\n'+request
      try{
        const check=casesFrom(request)
        if(directExamples(prompt,'auto')?.file===path&&check?.length===1&&check[0].fn===fn&&
           isDeepStrictEqual(check[0].args,args)&&JSON.stringify(check[0].expected)===value.text)
          return {...value,prompt}
      }catch{}
      return value
    }
    // Match the Try checker. Object keys may be returned in a different order.
    const changed=before[i].note!==after[i].note||(!before[i].note&&
      !isDeepStrictEqual(JSON.parse(before[i].text),JSON.parse(after[i].text)))
    return {call,before:result(before[i]),after:result(after[i]),changed}
  })
  return {rows,skipped:cases.length-rows.length}
}
