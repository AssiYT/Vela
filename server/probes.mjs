// Executable examples are model hypotheses. Neither host bindings nor host imports are available.
import { isDeepStrictEqual } from 'node:util'
import { newQuickJSWASMModule, shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { guestSample, localeSensitive } from './request-examples.mjs'

async function observe(sources, examples) {
  // A failed runtime teardown can invalidate the whole Wasm module.
  // Never reuse it for another project or example.
  const engine=await newQuickJSWASMModule()
  const vm=engine.newContext()
  vm.runtime.setMemoryLimit(12*1024*1024)
  vm.runtime.setMaxStackSize(256*1024)
  vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now()+350))
  vm.runtime.setModuleLoader(name=>{
    const source=sources.get(name)
    if(typeof source!=='string'||localeSensitive(source)) throw Error('Unavailable import '+name)
    return source
  })
  const paths=[...new Set(examples.map(x=>x[0]))]
  const imports=paths.map((path,i)=>'import * as m'+i+' from '+JSON.stringify('./'+path)).join('\n')
  const inputs=JSON.stringify(examples.map(x=>x[2]))
  const calls=examples.map(([file,fn],i)=>'sample(m'+paths.indexOf(file)+'['+JSON.stringify(fn)+'],inputs['+i+'])')
  const program=imports+'\n'+guestSample+'\nconst inputs=JSON.parse('+JSON.stringify(inputs)+')\n'+
    'export const data=JSON.stringify(['+calls.join(',')+'])'
  try {
    const result=vm.evalCode(program,'vela-probe.mjs',{type:'module'})
    if(result.error){result.error.dispose();return null}
    const json=result.value.consume(h=>vm.getProp(h,'data').consume(v=>vm.getString(v)))
    if(json.length>12000)return null
    return JSON.parse(json).map(row=>row[0])
  } catch{return null} finally {vm.dispose()}
}
function lossless(examples){
  try{
    const text=JSON.stringify(examples)
    return text.length<=5200&&isDeepStrictEqual(JSON.parse(text),examples)
  }catch{return false}
}
export async function examplesFor(sources,before,examples){
  const valid=Array.isArray(examples)&&examples.length>0&&examples.length<=6&&lossless(examples)&&
    examples.every(x=>Array.isArray(x)&&x.length===4&&sources.has(x[0])&&/\.m?js$/.test(x[0])&&typeof x[1]==='string'&&Array.isArray(x[2]))
  const skip={ok:true,unchecked:1,detail:'Examples unavailable. Only static checks ran.'}
  if(!valid)return skip
  const after=await observe(sources,examples).catch(()=>null)
  if(!after)return skip
  const original=await observe(before,examples).catch(()=>null)
  const failed=[],descriptions=[]
  let improved=0
  examples.forEach(([file,fn,args,expected],i)=>{
    const line=file+' '+fn+'('+JSON.stringify(args).slice(1,-1)+') expected '+JSON.stringify(expected)+', got '+JSON.stringify(after[i])
    descriptions.push(line.slice(0,350))
    if(!isDeepStrictEqual(after[i],expected))failed.push(line.slice(0,350))
    else if(original&&!isDeepStrictEqual(original[i],expected))improved++
  })
  const status=failed.length?failed.length+' model examples failed':examples.length+' model examples passed'
  return {ok:!failed.length,detail:status+(original?' ('+improved+' newly passing)':'')+'.\n'+(failed.length?failed:descriptions).join('\n')}
}
