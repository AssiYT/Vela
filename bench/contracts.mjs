// Pure JS subset of the local exercise collection. No project imports run on the host.
import {getQuickJS, shouldInterruptAfterDeadline} from 'quickjs-emscripten'
import {readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {infer,models,unload} from '../server/runtime.mjs'
const root=process.env.VELA_BENCH||join(homedir(),'Projects','Mnemo-bench')
const read=(...p)=>readFileSync(join(root,...p),'utf8').replace(/\r/g,'')
const tasks=JSON.parse(read('tasks.json')).tasks.filter(t=>!['robot-name','grep','tournament','affine-cipher'].includes(t.name))
const engine=await getQuickJS()
const harness=`const rows=[], stack=[];
function describe(n,f){stack.push({n}); f(); stack.pop()}
function beforeEach(f){stack[stack.length-1].before=f}
function test(n,f){let error='';try{stack.forEach(s=>s.before?.()); f()}catch(e){error=String(e).slice(0,320)} rows.push({n,error})}
const it=test;
function equal(a,b){if(Object.is(a,b))return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
if(Array.isArray(a)&&a.length!==b.length)return false;
return [...Object.keys(a),...Object.keys(b)].every(k=>equal(a[k],b[k]))}
function expect(a,neg=false){function assert(ok,b){if(ok===neg)throw Error('expected '+(neg?'not ':'')+JSON.stringify(b)+' got '+JSON.stringify(a))}
return {get not(){return expect(a,!neg)},toBe(b){assert(Object.is(a,b),b)},toEqual(b){assert(equal(a,b),b)},toBeDefined(){assert(a!==undefined,'defined')},
toThrow(b){let hit=false;try{a()}catch(e){hit=b===undefined|| (typeof b==='string'?e.message.includes(b):e.message===b.message)} assert(hit,b?.message||b||'exception')}}}`
function run(code,spec,t) {
  const vm=engine.newContext()
  vm.runtime.setMemoryLimit(48*1024*1024)
  vm.runtime.setMaxStackSize(1024*512)
  vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now()+1800))
  vm.runtime.setModuleLoader(name=>{if(!name.endsWith(t.name)) throw Error('Unsupported module '+name);return code})
  const ev=(src,mode='global')=>{let r=vm.evalCode(src,'suite.js',{type:mode});if(r.error){let e=vm.dump(r.error);r.error.dispose();throw Error(e.message||e)} let val=mode==='global'?vm.dump(r.value):null;r.value.dispose();return val}
  try {
    ev(harness+'\n'+spec+'\nglobalThis.finalRows=JSON.stringify(rows)','module')
    let rows=JSON.parse(ev('finalRows'))
    if(rows.length!==t.expectedTests) throw Error('Unexpected test count '+rows.length)
    return rows.filter(x=>x.error)
  } catch(e){return [{n:'Module',error:String(e)}]} finally {vm.dispose()}
}
function sample(spec){
  if(spec.length<1900)return spec
  const head=spec.split(/\b(?:test|it)\(/)[0].slice(0,450)
  const blocks=[...spec.matchAll(/\b(?:test|it)\([\s\S]*?\n\s*\}\);/g)].map(m=>m[0])
  const errors=[...new Set(spec.match(/(?:new Error\(|expectedError = |toThrow\()['"][^'"]+['"]/g)||[])]
  let out=head+'\n'+errors.join('\n')+'\n'
  const used=new Set()
  for(let b of [blocks[0],blocks.at(-1),blocks[Math.floor(blocks.length/2)],...blocks]){
    if(b&&!used.has(b)&&out.length+b.length<2100){out+=b+'\n';used.add(b)}
  }
  return out
}
const data=tasks.map(t=>{
  const stub=read('tasks',t.name,t.stub),spec=read('_pristine',t.name,t.tests[0]),instructions=read('tasks',t.name,'INSTRUCTIONS.md')
  const errs=run(read(t.reference).replace('module.exports = WordSearch;', 'export default WordSearch;'),spec,t)
  if(errs.length || !run(stub,spec,t).length)throw Error(t.name+' bad control: '+JSON.stringify(errs.slice(0,2)))
  return {t,stub,spec,instructions}
})
console.log('Reference passes and stub fails for',data.length,'exercises.')
if(process.argv.includes('--controls'))process.exit(0)
const model=models()[0]
const rows=[], file=resolve(process.argv[2]||'contracts.json')
const base={role:'system',content:'Implement the requested JavaScript ES module. Reply only with complete source code, no markdown. Keep the required exports and API. Do not import anything. Generalize beyond the example tests.'}
try{
const warm=await infer(model,[{role:'user',content:'Say ready.'}],{max:10})
for(let i=0;i<data.length*2;i++){
  const {t,stub,spec,instructions}=data[i%data.length]
  const arm=((i%data.length+Math.floor(i/data.length))%2)?'sample':'full'
  const shown=arm==='sample'?sample(spec):spec
  const messages=[base,{role:'user',content:instructions+'\n'+t.stub+':\n'+stub+'\nExample tests (possibly excerpts):\n'+shown}]
  for(let attempt=1;attempt<=2;attempt++){
    const start=performance.now()
    const {text,stats}=await infer(model,messages,{max:2600,cache:attempt>1})
    const code=(text.match(/\x60\x60\x60(?:javascript|js)?\s*([\s\S]*?)\x60\x60\x60/i)?.[1]||text).trim()
    const failed=run(code,spec,t)
    const row={task:t.name,arm,attempt,tests:t.expectedTests,failures:failed.some(x=>x.n==='Module')?t.expectedTests:failed.length,elapsed:Math.round(performance.now()-start),...stats}
    console.log(t.name,arm,attempt,row.failures,stats.ms,stats.tps)
    rows.push(row)
    writeFileSync(file,JSON.stringify({model,warm:warm.stats,rows},null,2))
    if(!failed.length)break
    messages.push({role:'assistant',content:text},{role:'user',content:'Fix these failures and send the complete corrected module only.\n'+JSON.stringify(failed.slice(0,4))})
  }
}
}finally{unload()}



