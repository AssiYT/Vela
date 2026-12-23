import {strict as assert} from 'node:assert'
import {execute,hash} from './runner.mjs'
import {suites} from './report.mjs'

export async function smoke(study){
 const run=broken=>execute({study,signal:AbortSignal.timeout(60000),
  mock:({expected,index})=>async()=>{
   const reply=expected.answer?{answer:expected.answer}:{edits:[{path:expected.path,find:expected.before,replace:expected.after}],summary:'Updated the requested setting.'}
   if(broken&&expected.answer)reply.answer='9999'
   if(broken&&index===0)reply.edits[0].replace=expected.before
   return {text:JSON.stringify(reply),stats:{engine:'mock'}}
  }})
 const rows=await run(false)
 assert.equal(rows.length,suites[study].workflow().length)
 assert(rows.every(r=>r.passed&&r.exact&&r.timings.length===1))
 const damaged=await run(true)
 assert(!damaged[0].passed&&damaged.filter(r=>r.mode==='ask').every(r=>!r.passed))
 console.log(study,rows.length,'offline turns passed. Transcript',hash(rows.map(r=>[r.timings[0].promptHash,r.draftHash,r.tools,r.summary])))
}
