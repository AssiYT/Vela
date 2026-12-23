import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {analyze, validateRow} from '../bench/portfolio.mjs'

const read=file=>JSON.parse(readFileSync(new URL('../'+file,import.meta.url),'utf8').replace(/^\uFEFF/,''))
const report=read('docs/paired-04.json')
test('the 0.4 scorecard and summary agree with recorded calls and outcomes', async()=>{
  const results=await analyze(report)
  assert.deepEqual(results,read('docs/paired-04-summary.json'))
  const card=results.profiles.map(({strategy,passed,tasks,tps,median,seconds})=>({strategy,passed,tasks,tps,median,seconds}))
  assert.deepEqual(card,read('ui/latest.json'))
})

test('interruption, corrupted text, repeated prompts and missing calls invalidate a pair',()=>{
  const first=report.runs[0].rows[0]
  assert.throws(()=>validateRow({...first,detail:'The operation was aborted due to timeout'}),/interrupted trial/)
  assert.throws(()=>validateRow({...first,timings:[]}),/incomplete call record/)
  assert.throws(()=>validateRow(first,first),/identical strategy prompts/)
  const broken=structuredClone(first)
  broken.timings[0].generated+='x'
  assert.throws(()=>validateRow(broken),/output hash/)
})
