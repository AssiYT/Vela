import {exampleGraph} from './example-graph.mjs'
import {isDeepStrictEqual} from 'node:util'
import {newQuickJSWASMModule, shouldInterruptAfterDeadline} from 'quickjs-emscripten'

// Accept explicit positive examples only. Neither argument text nor expected
// values are expressions. Do not recover partial examples from code or logs.
const negative=/\b(?:no|not|never|cannot|wrong|incorrect|bad|broken|bug(?:gy)?|instead|old|originally|previously|before|currently|current|observed|actual|fails?|failing|failure|avoid|except|maybe|approximately|roughly|unless|either|or|might|counterexamples?|ignore|invalid|perhaps|possibly|formerly)\b|n['’]t\b/i
const reported=/\b(?:repro|reproduce|logs?(?=\s*:)|(?:console|the|my) output|got|getting|seeing|(?:i|we) (?:get|see|saw)|(?:it|this) (?:gives|shows|produces))\b/i
// A rejected result is not a target, even when its label ends in a period.
const rejected=/\b(?:(?:forbidden|outdated|obsolete|deprecated|unexpected|undesir(?:able|ed)|unwanted|disallowed|negative|reject(?:ed)?|discard|remove)\s+(?:this |the following )?(?:examples?|results?|outputs?|answers?|behaviou?r)|(?:example|result|output|answer) (?:is )?(?:forbidden|outdated|obsolete|to discard)|opposite of the desired)\b/i
// Recognize unsupported assertion lines too. Dropping them could report a
// partial pass or accept the opposite of a later expectation.
const marker=/(?:->|=>|→|\b(?:should|must) return\b|\breturns\b|\)\s*(?:!?=|(?:should|must|equals?|is|expected)\b))/i
const call=/^([A-Za-z_$][\w$]{0,62})\s*\(((?:[^()"\\]|"(?:[^"\\]|\\.)*")*)\)\s*(?:->|=>|→|(?:should|must) return\b|returns\b)\s*(.+)$/i
const label=/^(?:[^()"'`]*?\.\s+)?(?:examples?|expected(?: outputs?| results?)?|for example|e\.g\.)[:,]\s*/i
const instruction=/^[^()"'`]*(?:[.:]\s+|\b(?:so(?: that)?|ensure|verify|make)\s+)(?=`?[a-z_$][\w$]*\s*\()/i

function json(text) {
  const value=JSON.parse(text)
  // JSON.parse alone silently keeps the last of two conflicting object keys.
  const levels=[]
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]]/g)) {
    const word=token[0]
    if (word==='{' || word==='[') {
      if (levels.length>=10) throw Error()
      levels.push(new Set())
    } else if (word==='}' || word===']') levels.pop()
    else if (text.slice(token.index+word.length).trimStart().startsWith(':')) {
      const key=JSON.parse(word), keys=levels.at(-1)
      if (keys.has(key) || key==='__proto__') throw Error()
      keys.add(key)
    }
  }
  JSON.stringify(value,(_,v)=>{
    if (typeof v==='number' && (!Number.isFinite(v) || (Number.isInteger(v)&&!Number.isSafeInteger(v)) || Object.is(v,-0))) throw Error()
    return v
  })
  return value
}

export function casesFrom(prompt) {
  if (typeof prompt!=='string' || prompt.length>8192 || !marker.test(prompt) ||
      /```|~~~|<[^>]*>|Selected preview element|^\s*>/im.test(prompt)) return
  const prose=prompt.replace(/"(?:[^"\\]|\\.)*"/g,'""')
  if (negative.test(prose) || reported.test(prose) || rejected.test(prose)) return
  const cases=[]
  for (let line of prompt.split(/\r?\n/)) {
    line=line.trim()
    if (!line) continue
    // A report of observed output can look like an expected result. Require
    // a trailing example block, and recognize only explicit example headers.
    if (!marker.test(line)) {
      if (cases.length || (/[:?]$/.test(line) && line.replace(label,''))) return
      continue
    }
    line=line.replace(/^(?:[-*]|\d+[.)])\s+/,'').replace(label,'')
    if (line.split('(',1)[0].includes(':')) return
    line=line.replace(instruction,'').replace(/\.$/,'').trim()
    if (/^`[^`]+`$/.test(line)) line=line.slice(1,-1)
    const found=call.exec(line)
    if (!found || cases.length===6 || line.length>1200) return
    const [,fn,argsText,expectedText]=found
    const args=json('['+argsText+']'), expected=json(expectedText)
    if (args.length>12 || (cases.length && fn!==cases[0].fn)) return
    if (cases.some(c=>isDeepStrictEqual(c.args,args)&&!isDeepStrictEqual(c.expected,expected))) return
    cases.push({fn,args,expected})
  }
  if (cases.length && JSON.stringify(cases).length<=5200) return cases
}

// Shared by both QuickJS example runners. Validate before serialization so
// unsupported results and argument mutations cannot silently become valid JSON.
export const guestSample=`
const outputBudget={left:4000}
function plain(v, budget, depth=0) {
  if (--budget.left<0 || depth>10) throw Error()
  if (v===null || typeof v==='boolean' || typeof v==='string' && v.length<=1200) return
  if (typeof v==='number' && Number.isFinite(v) && !Object.is(v,-0) && (!Number.isInteger(v) || Number.isSafeInteger(v))) return
  if (typeof v!=='object') throw Error()
  const array=Array.isArray(v)
  if (Object.getPrototypeOf(v)!==(array?Array.prototype:Object.prototype)) throw Error()
  const keys=Reflect.ownKeys(v)
  if (keys.length>256 || array && keys.length!==v.length+1) throw Error()
  for (const k of keys) {
    if (array && k==='length') continue
    const d=Object.getOwnPropertyDescriptor(v,k)
    if (typeof k!=='string' || k.length>128 || !d.enumerable || !('value' in d) ||
        array && (!Number.isInteger(+k) || +k<0 || +k>=v.length || String(+k)!==k)) throw Error()
    plain(d.value, budget, depth+1)
  }
}
function run(fn,text,explicit) {
  const args=JSON.parse(text)
  let result,threw=false
  try { result=fn(...args) } catch(error) {
    // A plain Error from a stub fails a requested value. Missing runtime
    // APIs, timeouts and other interpreter errors stay unsupported.
    if(!explicit||!error||Object.getPrototypeOf(error)!==Error.prototype)throw error
    threw=true
  }
  if (result!==undefined) plain(result,outputBudget)
  plain(args,{left:4000})
  if (JSON.stringify(args)!==text) throw Error()
  return threw ? null : JSON.stringify(result)
}
function sample(fn,args,explicit=false,repeat=true) {
  const text=JSON.stringify(args), first=run(fn,text,explicit)
  if (first?.length>1200 || repeat && run(fn,text,explicit)!==first) throw Error()
  // Every JSON return has exactly one value. A throw cannot look like null.
  if(first===null)return [null,'threw']
  return first===undefined ? [] : [JSON.parse(first)]
}
`
const harness=`
import * as mod from './candidate.js'
const names=Object.keys(mod)
const named=explicit && requested!=='default' && names.includes(requested)
const fn=mod[named?requested:names[0]]
if (typeof fn!=='function' || (!named && (names.length!==1 ||
    (names[0]==='default' ? requested==='default' || fn.name!==requested : names[0]!==requested)))) throw Error()
${guestSample}
// Module initialization can capture a computed value before the first call.
if(take&&take())throw Error()
export const data=JSON.stringify(inputs.map(args=>{
  if(!explore){
    const value=sample(fn,args,explicit,repeat)
    return take?[value,take()]:value
  }
  // Generated neighbors can be outside the domain of the function.
  // Reserve null for an unsupported call, distinct from a JSON null result.
  try{return sample(fn,args,explicit,repeat)}catch{return null}
}))
`

// The only executable text supplied by a project is the selected source.
// Steps are a bounded data structure built by the test parser.
const classHarness=`
import * as mod from './candidate.js'
const Type=mod[requested]
if(typeof Type!=='function')throw Error()
${guestSample}
function follow(text) {
  const values=[]
  function run(step){
    const [op,name,key,args]=step
    if(op==='lit')return name
    if(op==='ref')return values[name]
    if(op==='new')return new Type(...name.map(run))
    if(op==='get')return run(name)[key]
    if(op==='method')return run(name)[key](...args.map(run))
    throw Error()
  }
  // Start each replay with fresh fixtures. Within a sequence a reference
  // must still point to the exact value the preceding method received.
  for(const step of JSON.parse(text))values.push(run(step))
  return values[values.length-1]
}
export const data=JSON.stringify(inputs.map(p=>sample(follow,[JSON.stringify(p)],true,repeat)))
`

async function observe(source, cases, graph, explicit=false, {explore=false, checkOrder=false, methods=false}={}) {
  // A Wasm instance belongs to a single batch. Each measurement gets a
  // separate runtime and module cache. A teardown error aborts the batch.
  const engine=await newQuickJSWASMModule()
  const deadline=Date.now()+350
  function measure(group,repeat=true){
    if(Date.now()>deadline)return
    const vm=engine.newContext()
    try {
      vm.runtime.setMemoryLimit(12*1024*1024)
      vm.runtime.setMaxStackSize(256*1024)
      vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline))
      if(graph)graph.install(vm.runtime)
      else vm.runtime.setModuleLoader(name=>{
        if (name!=='candidate.js') throw Error('Unavailable import')
        return source
      })
      const args=JSON.stringify(group.map(c=>methods?c.ops:c.args))
      const input='const repeat='+repeat+',explore='+!!explore+',explicit='+!!explicit+',requested='+JSON.stringify(group[0].fn)+',inputs=JSON.parse('+JSON.stringify(args)+')\n'
      const trace=graph?.trace?"import {take} from ':trace'\n":'const take=null\n'
      const result=vm.evalCode(input+(methods?classHarness:trace+harness),graph?':examples':'examples.mjs',{type:'module'})
      if (result.error) { result.error.dispose();return }
      const raw=result.value.consume(h=>vm.getProp(h,'data').consume(v=>vm.getString(v)))
      if (raw.length<=12000 && Date.now()<=deadline) return JSON.parse(raw)
    } finally { vm.dispose() }
  }

  const first=measure(cases)
  if(!Array.isArray(first)||first.length!==cases.length)return
  if(cases.length===1)return first
  if(checkOrder){
    // Back-to-back duplicate calls can undo state changes. Also check the
    // order in which the user actually supplied the examples, one call each.
    if(!isDeepStrictEqual(first,measure(cases,false)))return
    const reversed=measure(cases.slice().reverse())
    if(!Array.isArray(reversed)||!isDeepStrictEqual(first,reversed.reverse()))return
  }
  // Opposite orders alone miss symmetric dependencies on the call count.
  // A result offered as a one-line check must also hold by itself.
  for(const [i,c] of cases.entries()){
    const single=measure([c])
    if(!Array.isArray(single)||single.length!==1||!isDeepStrictEqual(single[0],first[i]))return
  }
  return first
}

// esbuild does not enforce erasableSyntaxOnly. Exclude constructs that
// synthesize runtime code or require project-specific compiler settings.
async function eraseTypes(source) {
  if (/@|\b(?:class|enum|namespace|module|declare|abstract|constructor|arguments|this|using)\b|\bexport\s*=/.test(source)) return
  let timer
  try {
    const result=await Promise.race([
      import('esbuild').then(({transform})=>transform(source,{
        loader:'ts',format:'esm',target:'esnext',charset:'utf8',logLevel:'silent',treeShaking:false
      })),
      new Promise(resolve=>{timer=setTimeout(resolve,300)})
    ])
    if (result && !result.warnings.length && Buffer.byteLength(result.code)<=65536) return result.code
  } finally { clearTimeout(timer) }
}

// QuickJS can ignore locale arguments, producing a false pass or failure.
export function localeSensitive(source) {
  return /\b(?:Intl|localeCompare|toLocale(?:String|UpperCase|LowerCase|DateString|TimeString))\b/.test(source)
}

// A trailing transcript can describe behavior that already works. Only
// preserve literal examples for the same function, after checking the draft.
function shownExamples(lines,main){
  if(!/^failing test:?$/i.test(lines.at(-4)))return
  const block=lines.slice(0,-4)
  while(block.at(-1)==='')block.pop()
  const at=block.findIndex(s=>s.startsWith('>>>'))
  if(at<0||(block.length-at)%2||block.length-at>10)return
  const title=block[at-1]??''
  if(negative.test(title)||rejected.test(title)||reported.test(title))return
  try{
    const examples=[]
    for(let i=at;i<block.length;i+=2){
      const invocation=/^>>>\s+([a-zA-Z_$][\w$]{0,62}\s*\(.*\))$/.exec(block[i])?.[1]
      if(!invocation)return
      const expected=block[i+1]
      json(expected)
      examples.push(invocation+' → '+expected)
    }
    const shown=casesFrom(examples.join('\n'))
    if(shown?.length===examples.length&&shown[0]?.fn===main.fn&&
        !shown.some(c=>isDeepStrictEqual(c.args,main.args)))return shown
  }catch{}
}

// An observed result is evidence only when Vela can reproduce it on the
// exact draft. Never turn a log, assertion expression or stack trace into code.
// The caller supplies only a fully read script with a known named function.
export function reportedExample(prompt){
  if(typeof prompt!=='string'||prompt.length>8192||/\x60{3}|~~~|<\/?[a-z][^>\n]*>|^\s*>(?!>>)/im.test(prompt))return
  const lines=prompt.trim().split(/\r?\n/).map(s=>s.trim())
  if(lines.length<3||lines.slice(0,-3).some(s=>/^(?:expected|actual|observed|received)\b/i.test(s)||
    /\b(?:ignore|obsolete|discard|do not use|counterexample|(?:wrong|invalid|incorrect)(?! (?:code|implementation|function|behaviou?r|logic|calculation)\b))\b/i.test(s)))return
  const [invocation,want,seen]=lines.slice(-3)
  const expected=/^expected(?:\s*:\s*|\s+)(.+)$/i.exec(want)?.[1]
  const actual=/^(?:actual|observed|received)(?:\s*:\s*|\s+)(.+)$/i.exec(seen)?.[1]
  if(!expected||!actual||!/^[a-zA-Z_$][\w$]{0,62}\s*\(.*\)$/.test(invocation))return
  try{
    const cases=casesFrom(invocation+' → '+expected)
    if(cases?.length!==1)return
    if(!isDeepStrictEqual(json(expected),cases[0].expected))return
    const observed=json(actual)
    if(isDeepStrictEqual(cases[0].expected,observed))return
    return {cases,observed,shown:shownExamples(lines,cases[0])}
  }catch{return}
}

const describeDifference=(expected,value)=>{
  if(Array.isArray(expected)&&Array.isArray(value)){
    const short=value.length<expected.length?value:expected
    const long=short===value?expected:value
    let at=0
    while(at<short.length&&isDeepStrictEqual(short[at],long[at]))at++
    if(long.length===short.length+1&&short.slice(at).every((s,i)=>isDeepStrictEqual(s,long[at+i+1]))){
      const item=JSON.stringify(long[at])
      const size=typeof long[at]==='string'?' (length '+long[at].length+')':''
      return 'One '+(long===expected?'missing':'extra')+' element at index '+at+': '+(item.length>100?item.slice(0,97)+'...':item)+size+'.'
    }
    if(expected.length!==value.length)return 'Expected '+expected.length+' elements. Received '+value.length+'.'
    if(at<expected.length)return 'First difference at index '+at+'.'
  }
  return ''
}

async function observeReport(text,examples,local){
  if(!eligibleSource(text))return
  try{
    // The name is a validated identifier. The appended export lives only
    // in the in-memory interpreter. File content and visibility stay intact.
    const code=local?text+'\nexport { '+examples[0].fn+' }\n':text
    return await observe(code,examples,undefined,true)
  }catch{return}
}

const exampleDetail=(path,n,fn)=>n+' requested example'+(n===1?'':'s')+' passed for '+path+' · '+fn+'()'

// Recover only assertions the user supplied and the original repair verified.
// Older chats have a success message but no separate count. Never reconstruct
// expected values from the transcript of a tool or from model output.
export function savedReport(prompt,result){
  const path=result.examplePath
  if(typeof path!=='string'||path.length>160||!/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.m?js$/.test(path))return
  const report=reportedExample(prompt)
  if(!report)return
  const {cases,shown=[]}=report
  for(const rows of [cases,[...cases,...shown]]){
    if(result.reportSize!==undefined?result.reportSize===rows.length:
       result.detail===exampleDetail(path,rows.length,cases[0].fn))return rows
  }
}

// A fixed draft no longer produces the old observation. Check the expected
// result against its current code, using the same isolation as the repair.
export async function repeatReport(path,source,cases,wasLocal){
  if(!eligibleSource(source)||!Array.isArray(cases)||!/^[A-Za-z_$][\w$]{0,62}$/.test(cases[0]?.fn))return
  try{
    const {parse}=await import('acorn')
    const {body}=parse(source,{ecmaVersion:'latest',sourceType:'module'})
    const local=!body.some(node=>node.type.startsWith('Export'))
    if(typeof wasLocal==='boolean'&&wasLocal!==local)return
    const actual=await observeReport(source,cases.slice(0,1),local)
    if(!actual)return
    if(cases.length===1)return compare(path,cases,actual)
    const extra=await observeReport(source,cases.slice(1),local)
    if(extra)return compare(path,cases,[...actual,...extra])
  }catch{return}
}

export async function reproduceExample(path,source,example,local){
  if(!example||!eligibleSource(source))return
  const {cases,observed}=example
  if(!Array.isArray(cases)||cases.length!==1||!/^[A-Za-z_$][\w$]{0,62}$/.test(cases[0]?.fn))return
  const check=(text,examples=cases)=>observeReport(text,examples,local)
  const before=await check(source)
  if(!before||before.length!==1||before[0].length!==1||!isDeepStrictEqual(before[0][0],observed))return
  const shown=example.shown
  const known=shown&&await check(source,shown)
  const preserve=known&&compare(path,shown,known)?.ok
  return async code=>{
    const actual=code===source?before:await check(code)
    const result=compare(path,cases,actual)
    if(result?.ok===false){
      const diff=describeDifference(cases[0].expected,actual[0][0])
      if(diff)return {...result,detail:result.detail+'\n'+diff,difference:true}
    }
    if(!result?.ok)return result
    if(!preserve)return {...result,reportSize:1,reportLocal:!!local}
    const extra=await check(code,shown)
    if(!extra)return null
    const combined=compare(path,[...cases,...shown],[...actual,...extra])
    if(combined?.ok)return {...combined,reportSize:1+shown.length,reportLocal:!!local}
    return combined?.ok===false?{...combined,regression:true,detail:'A previously passing example now fails.\n'+combined.detail}:combined
  }
}

function eligibleSource(source){
  return typeof source==='string'&&Buffer.byteLength(source)<=65536&&
    !/\b(?:import|async|await|require|process|window|document|globalThis|fetch|eval|Function|Promise|Date|performance|random|crypto|setTimeout|localStorage)\b/.test(source)&&
    !localeSensitive(source)
}

// Compare return values on request. Check each input alone and in both orders.
export async function reviewValues(path,source,cases,signal){
  if(!eligibleSource(source)||Buffer.byteLength(source)>32768||!cases.length||cases.length>8||
     !/\.m?[jt]s$/.test(path)||/\.d\.m?ts$/.test(path)||!/\bexport\s+(?:const|(?:default\s+)?function)\s+/.test(source))return
  signal.throwIfAborted()
  const code=/\.m?ts$/.test(path)?await eraseTypes(source):source
  if(!code)return
  try{
    signal.throwIfAborted()
    const first=await observe(code,cases,undefined,true,{explore:true,checkOrder:true})
    if(!first)return
    signal.throwIfAborted()
    const values=first.map(item=>{
      if(item===null)return null
      if(!Array.isArray(item))throw Error()
      if(item.length===0)return {note:'undefined'}
      if(item.length===2&&item[0]===null&&item[1]==='threw')return {note:'threw'}
      if(item.length!==1)throw Error()
      const text=JSON.stringify(item[0])
      if(text.length>600||/[\u202a-\u202e\u2066-\u2069]/u.test(text))return null
      try{json(text)}catch{return null}
      return {text}
    })
    if(values[0])return values
  }catch{return undefined}
  finally{signal.throwIfAborted()}
}

// Trace a given set of user examples without relying on exception text,
// source metadata or the order of imports. Substitute a constant in a
// disposable module. The exported function is identical in both runs.
export async function witnessCaller(prompt,file,inspect,pick,signal=new AbortController().signal){
  try{
    const cases=casesFrom(prompt)
    if(!cases||prompt.trim().split(/\r?\n/).filter(s=>s.trim()).length!==cases.length+1)return
    const source=await inspect(file)
    if(!source||!/(?:\bimport\b|\bexport\s*[*{])/.test(source))return
    const graph=await exampleGraph({inspect},file,source,signal)
    if(!graph)return
    const options=[]
    for(const [path,body] of graph.texts){
      if(path===file)continue
      const value=pick(path,body)
      if(value)options.push(value)
    }
    if(!options.length||options.length>2)return
    const deadline=Date.now()+950
    const actual=await observe(null,cases,graph,true,{checkOrder:true})
    signal.throwIfAborted()
    const before=compare(file,cases,actual)
    if(!before||before.ok||actual.some(row=>row[1]==='threw'))return
    // Trace entry into the original function bodies. Two return values alone
    // cannot distinguish an unused import from e.g. two truthy predicates.
    const trace=new Map()
    for(const [index,{script,body}] of options.entries()){
      const source=graph.texts.get(script.path)
      if(!body||source.includes('__velaEntry'))return
      const {start,end,type}=body
      const mark='__velaEntry('+(1<<index)+')'
      const original=source.slice(start,end)
      const tagged=type==='BlockStatement'?'{'+mark+';'+original.slice(1):'('+mark+',('+original+'))'
      trace.set(script.path,"import {record as __velaEntry} from ':trace';\n"+source.slice(0,start)+tagged+source.slice(end))
    }
    const traced={trace:true,install:runtime=>graph.install(runtime,{trace})}
    const calls=await observe(null,cases,traced,true,{checkOrder:true})
    signal.throwIfAborted()
    const mask=calls?.[0]?.[1]
    if(mask!==1&&mask!==2||!calls.every(([row,id],i)=>id===mask&&isDeepStrictEqual(row,actual[i])))return
    const selected=options[mask-1]
    if(!selected)return
    const inactive=new Set(options.filter(o=>o!==selected).map(o=>o.script.path))

    // Reject ignored results, caught failures and constant display output.
    const {name,script}=selected
    const trials=[]
    for(const token of [2,11]){
      if(Date.now()>deadline)return
      const local=name==='fixed'?'other':'fixed'
      const code='const '+local+'='+token+'; export function '+name+'(){return '+local+'}'
      const probe={install:runtime=>graph.install(runtime,{path:script.path,code})}
      const values=await observe(null,cases,probe,true,{checkOrder:true})
      signal.throwIfAborted()
      if(!values||values.some(row=>row[1]==='threw'))return
      trials.push(values)
    }
    if(trials[0].some((row,i)=>isDeepStrictEqual(row,trials[1][i])))return
    for(const [path,text] of graph.texts)if(await inspect(path)!==text)return
    return {...selected,before,fn:cases[0].fn,texts:graph.texts,inactive}
  }catch{signal.throwIfAborted()}
}

// A named screen can stay unchanged while its helper is repaired. Exercise
// the public export that the user actually called against the staged graph.
export async function inspectCallerExamples(prompt,file,staged,inspect,signal=new AbortController().signal){
  try{
    const cases=casesFrom(prompt)
    if(!cases||staged.size!==1||staged.has(file))return null
    const [[path,proposal]]=staged
    const source=await inspect(file)
    if(typeof source!=='string'||!/(?:\bimport\b|\bexport\s*[*{])/.test(source))return null
    const graph=await exampleGraph({inspect},file,source,signal)
    if(!graph||typeof proposal!=='string'||graph.texts.get(path)!==proposal)return null
    const values=await observe(null,cases,graph,true,{checkOrder:true})
    signal.throwIfAborted()
    const result=compare(file,cases,values)
    if(!result)return null
    for(const [name,text] of graph.texts)if(await inspect(name)!==text)return null
    const exampleFiles=[...graph.texts.keys()]
    if(result.ok)result.detail+=' · '+exampleFiles.length+' files'
    return {...result,exampleFiles,caller:file,helper:path}
  }catch{signal.throwIfAborted();return null}
}

export async function inspectRequestExamples(prompt, staged, fallback, explicit=false) {
  try {
    const cases=casesFrom(prompt)
    if (!cases || !(staged instanceof Map) || staged.size>32) return null
    let scripts=[...staged].filter(([p])=>/\.[cm]?[jt]sx?$/i.test(p))
    if(fallback)scripts.push(fallback)
    if(scripts.length>32)return null
    // A named target constrains the snapshots we can use. It never authorizes
    // a file lookup. Ignore filenames inside the arguments or expected result.
    const intro=prompt.split(/[A-Za-z_$][\w$]*\s*\(/,1)[0].replaceAll('\\','/')
    const refs=[...intro.matchAll(/(?:^|[\s,])[\x60"']?(?:\.\/)?((?:[\w.-]+\/)*[\w.-]+\.m?[jt]s)(?=[\x60"'\s,:;!?]|\.(?:\s|$)|$)/gi)]
    const lead=refs.length===1?intro.slice(0,refs[0].index).trim():''
    if(refs.length===1&&(!lead||/\b(?:fix|repair|edit|update|change|correct|check|modify|file)$/i.test(lead))){
      const target=refs[0][1]
      scripts=scripts.filter(([path])=>path===target||(!target.includes('/')&&path.endsWith('/'+target)))
    }
    if(scripts.length>1){
      // A second mention (even in a comment), a wildcard export or escaped
      // identifiers make selection ambiguous. No candidate is run to choose.
      if(scripts.some(([,s])=>typeof s!=='string'||s.length>65536||/\\u|\bexport\s*(?:[*/]|default\b)|\b(?:module\.exports|exports\[)/.test(s)))return null
      scripts=scripts.filter(([,s])=>s.match(/[A-Za-z_$][\w$]*/g)?.includes(cases[0].fn))
    }
    if (scripts.length!==1) return null
    const [[path,source]]=scripts
    if (!/^[\w./ -]{1,160}\.m?[jt]s$/.test(path) || /\.d\.m?ts$/.test(path) ||
        !eligibleSource(source) || !/\bexport\s+(?:const|(?:default\s+)?function)\s+/.test(source))return null
    const code=/\.m?ts$/.test(path)?await eraseTypes(source):source
    if (!code) return null
    const actual=await observe(code,cases,undefined,explicit)
    return compare(path,cases,actual)
  } catch { return null }
}

// Check a single named function over several existing Try groups without
// increasing the input size of the interactive command. Each group must
// have come through the same parser. Reject order-dependent observations.
export async function inspectProjectExamples(path,source,requests,stop){
  try{
    if(!Array.isArray(requests)||requests.length<2||requests.length>8||
       requests.some(q=>typeof q!=='string')||Buffer.byteLength(requests.join('\n'))>12288||
       !/^[\w./-]{1,160}\.m?js$/.test(path)||!eligibleSource(source)||
       !/\bexport\s+(?:const|(?:default\s+)?function)\s+/.test(source))return null
    const cases=requests.flatMap(q=>casesFrom(q))
    if(!cases.length||cases.length>48||cases.some(c=>!c||c.fn!==cases[0].fn))return null
    for(const [i,c] of cases.entries())
      if(cases.slice(0,i).some(d=>isDeepStrictEqual(c.args,d.args)&&!isDeepStrictEqual(c.expected,d.expected)))return null
    stop()
    const first=await observe(source,cases,undefined,true,{checkOrder:true})
    if(!first)return null
    stop()
    const failed=[]
    const result=compare(path,cases,first,failed)
    if(result)return {result,failed}
  }catch{}
  finally{stop()}
  return null
}

export async function inspectClassExamples(path,source,rows,stop){
  try{
    if(!Array.isArray(rows)||!rows.length||rows.length>24||!eligibleSource(source)||
      !/^[\w./-]{1,160}\.m?js$/.test(path)||!source.includes('export')||
      rows.some(r=>r.fn!==rows[0].fn||!Array.isArray(r.ops)||!r.ops.length||r.ops.length>12)||
      Buffer.byteLength(JSON.stringify(rows))>24576)return
    stop()
    const actual=await observe(source,rows,undefined,true,{checkOrder:true,methods:true})
    if(!actual)return
    const failed=rows.flatMap((r,i)=>{
      const [value,status]=actual[i]
      if(status!=='threw'&&isDeepStrictEqual(value,r.expected))return []
      const got=status==='threw'?'threw an error':JSON.stringify(value)??'undefined'
      return [r.expression+' expected '+JSON.stringify(r.expected)+', got '+got]
    })
    const summary=(rows.length-failed.length)+' of '+rows.length+' project examples passed.'
    const failures=failed.slice(0,3).join('\n')
    const partial=failed.length>3||failures.length>1440
    const detail=[summary,failures.slice(0,1440),partial?'… Some failure details omitted.':''].filter(Boolean).join('\n')
    return {ok:!failed.length,fromTests:true,detail}
  }catch{return}
  finally{stop()}
}

function compare(path,cases,actual,failed){
  if (!Array.isArray(actual) || actual.length!==cases.length) return null
  const failures=[]
  const show=x=>x.length>160?x.slice(0,157)+'...':x
  cases.forEach(({fn,args,expected},i)=>{
    const [value,status]=actual[i]
    if (status!=='threw'&&isDeepStrictEqual(value,expected)) return
    failed?.push(i)
    const want=show(JSON.stringify(expected)), got=status==='threw'?'an exception':show(JSON.stringify(value)??'undefined')
    const prefix=path+' '+fn+'('+show(JSON.stringify(args).slice(1,-1))+')'
    failures.push(prefix+(want===got?' differs beyond the displayed prefix.':' expected '+want+', got '+got))
  })
  return failures.length ? {ok:false,detail:'User example mismatch.\n'+failures.slice(0,3).join('\n')} :
    {ok:true,examplePath:path,detail:exampleDetail(path,cases.length,cases[0].fn)}
}

// For a standalone Try command, check the exact file in the user's
// current draft. Never search for a different file on malformed input.
export async function runLocalExamples(w,trial,signal,capture){
  const help={ok:false,detail:'Try a local example like Try: math.js → sum(2, 3) → 5. Use JSON values and one exported function.'}
  if(!trial)return help
  const {file,request}=trial
  const invalid=request.length>8192||request.split(/\r?\n/).some(line=>!call.test(line.trim()))
  if(invalid)return help
  let cases
  try{cases=casesFrom(request);if(!cases)return help}catch{return help}
  signal.throwIfAborted()
  let source
  try{source=w.inspect(file)}catch{return {ok:false,detail:'Cannot read that file in the current project.'}}
  const unsupported={ok:false,detail:'Could not check '+file+'. Use a small JavaScript or TypeScript function with a named export, JSON values and only explicit relative imports like "./math.js".'}
  let result,graph
  try{
    if(/\bimport\b|\bexport\s*[*{]/.test(source)){
      graph=await exampleGraph(w,file,source,signal)
      if(!graph)return unsupported
      result=compare(file,cases,await observe(null,cases,graph,true))
    }else result=await inspectRequestExamples(request,new Map([[file,source]]),undefined,true)
    signal.throwIfAborted()
    if(!result)return unsupported
    for(const [name,text] of graph?.texts??[[file,source]]){
      if(w.inspect(name)!==text)return {ok:false,detail:'A file changed during the check. Run it again.'}
    }
    if(!result.ok){
      // Capture only a stable, reproducible mismatch. Unsupported modules,
      // parse errors and unavailable files cannot prompt an AI repair.
      capture?.(graph?.texts??new Map([[file,source]]))
      result.fixable=true
    }
    if(graph?.texts.size>1&&result.ok){
      result.exampleFiles=[...graph.texts.keys()]
      result.detail+=' · '+result.exampleFiles.length+' files'
    }
    return result
  }catch{
    signal.throwIfAborted()
    return unsupported
  }
}

export async function checkRequestExamples(prompt,staged){
  const result=await inspectRequestExamples(prompt,staged)
  return result?.ok===false?result:null
}
