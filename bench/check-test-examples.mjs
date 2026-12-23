// Recheck the examples available in the separate Vela Comparison archive.
// Run only the local value checks. The upstream test files are parsed as data.
import {readFileSync as file} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {testExamples} from '../server/test-examples.mjs'
import {runLocalExamples} from '../server/request-examples.mjs'
import {directExamples} from '../server/journey.mjs'

const root=process.argv[2]||fileURLToPath(new URL('../../Vela Comparison/public/',import.meta.url))
const read=id=>file(resolve(root,id+'.json'))
const hash=data=>createHash('sha256').update(data).digest('hex')
const raw=read('tests')
assert.equal(hash(raw),'c0cdc86caf005a2d7264802eb877fbcff4990b6c1cbbc5360a1377b7a99717af')
const tasks=JSON.parse(raw)
const agents=['v42','v733','a42','a733','c42','c733'].map(id=>JSON.parse(read(id)))
const summary={files:0,examples:0,passed:0,mismatch:0,unavailable:0,missing:0,passedFullSuite:0}
for(const t of tasks){
  const found=testExamples(t.name+'.spec.js',t.tests,x=>x===t.path)
  if(!found.length)continue
  summary.files++
  for(const sample of found){
    const trial=directExamples(sample.prompt,'auto')
    summary.examples+=sample.lines.length
    for(const agent of agents){
      const row=agent.rows.find(r=>r.task===t.name)
      assert.equal(hash(JSON.stringify(row.stage)),row.draftHash)
      const source=row.stage.find(([p])=>p===t.path)?.[1]
      if(source===undefined){summary.missing++;continue}
      const w={inspect(name){assert.equal(name,t.path);return source}}
      const result=await runLocalExamples(w,trial,AbortSignal.timeout(3000))
      if(result.ok)summary.passed++
      else if(result.fixable)summary.mismatch++
      else summary.unavailable++
      if((row.primary||row.score).ok){
        assert.ok(result.ok,t.name)
        summary.passedFullSuite++
      }
    }
  }
}
console.log(summary)
assert.deepEqual(summary,{files:9,examples:9,passed:34,mismatch:9,unavailable:9,missing:2,passedFullSuite:5})
