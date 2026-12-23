import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const {getQuickJS, shouldInterruptAfterDeadline} = createRequire(import.meta.url)('quickjs-emscripten')
const {settings, prompts, control, hybrid, previous, shortDraft} = JSON.parse(readFileSync(new URL('./results.json', import.meta.url), 'utf8'))
assert.equal(settings.context, 24576)
assert.equal(prompts.length, 8)
assert.equal(control.gpuLayers, 51)
assert.equal(hybrid.gpuLayers, 66)
assert.deepEqual(hybrid.cpuFfnBlocks, [24,25,26,40,41,51,52,54,55,56,57,58,59,60,61,62,63])

// Only these four archived completions may enter the guest interpreter.
const allowed = [
  '2ddb1ae2e561ebfb1bcabfec90db64cb9e9ba7872c70074fafd59dc2ec304661',
  'dc2af606ab78e7365111a93bb584aa65ea528d3a524117a89e2284722d888b95',
  'eeb858c2a55b062abbc88785f9739bfb4904f3f64fccadcd720b6c8bde3d290b',
  'e0455f7a58c4c78c8154fc4bc7f99b184d37c56de104b41d4a82c258e4e66cb1'
]
const tests = [
  `const a={id:1,time:-3}, b={id:2,time:-2}, c={id:3,time:-2}
   const rows=[a,b,c,a], initial=JSON.stringify(rows)
   return [newest([])===null,newest(rows)===c,newest([a])===a,JSON.stringify(rows)===initial]`,
  `return [excerpt('a🍋bc',2)==='a🍋…',excerpt('🍋',1)==='🍋',excerpt('',0)==='',excerpt('yes',0)==='…',excerpt('ok',5)==='ok']`,
  `const a=[1,-5,2,2],b=[1,10,-10],s=JSON.stringify([a,b])
   const m=merge(a,b)
   return [String(m)==='-10,-5,1,2,10',m!==a&&m!==b,JSON.stringify([a,b])===s,merge([],[]).length===0]`,
  `const t=[['__proto__',6],['10',-3],['2',5],['__proto__',-6],['toString',4],['10',4]].map(([account,amount])=>({account,amount})),s=JSON.stringify(t)
   return [JSON.stringify(balance(t))===JSON.stringify([['__proto__',0],['10',1],['2',5],['toString',4]]),JSON.stringify(t)===s,JSON.stringify(balance([]))==='[]']`
]
const Q = await getQuickJS()
function verifyFunction(output, index) {
  assert.equal(hash('sha256', output), allowed[index])
  const runtime = Q.newRuntime()
  runtime.setMemoryLimit(12 * 1024 * 1024)
  runtime.setMaxStackSize(256 * 1024)
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 300))
  const vm = runtime.newContext()
  try {
    const result = vm.evalCode('(()=>{ "use strict";\n'+output+'\n'+tests[index]+'\n})()')
    if (result.error) {
      result.error.dispose()
      assert.fail('QuickJS failed on function '+index)
    }
    try { assert.deepEqual(vm.dump(result.value), Array([4,5,4,3][index]).fill(true)) }
    finally { result.value.dispose() }
  } finally { vm.dispose(); runtime.dispose() }
}

function replay(name, rows, expected) {
  assert.equal(rows.length, 8)
  for (const [i,row] of rows.entries()) {
    assert.equal(row.case, i)
    assert.equal(hash('sha256', row.output), row.sha256)
    assert.ok(Number.isFinite(row.wall_s) && row.wall_s>0)
    assert.ok(Number.isInteger(row.tokens) && row.tokens>0 && row.tokens<=180)
    if (i<4) assert.equal(row.tokens, 96)
    else verifyFunction(row.output, i-4)
  }
  const seconds = group => group.reduce((sum,row)=>sum+row.wall_s,0)
  const fixed = rows.slice(0,4)
  const throughput = fixed.reduce((sum,row)=>sum+row.tokens,0) / seconds(fixed)
  const stats = [throughput.toFixed(2), seconds(rows.slice(4)).toFixed(2)]
  assert.deepEqual(stats, expected)
  console.log(name, stats[0], 'tokens/s | four functions in', stats[1], 's | 16/16 checks passed')
}

assert.equal(settings.mtpDepth,7)
replay('51 layers', control.rows, ['20.14','10.44'])
replay('Hybrid', hybrid.rows, ['32.34','6.03'])
replay('Hybrid repeat', hybrid.repeat, ['32.64','5.95'])
assert.deepEqual(control.rows.map((r,i)=>r.output===hybrid.rows[i].output), [true,true,false,true,true,true,true,true])
assert.deepEqual(hybrid.rows.map(r=>r.output),hybrid.repeat.map(r=>r.output))
console.log('Identical output for 4/4 graded functions and 7/8 total prompts in the seven-token comparison.')
assert.equal(previous.mtpDepth,5)
assert.equal(shortDraft.mtpDepth,3)
replay('51 layers (5)', previous.control.rows, ['10.90','17.16'])
replay('Hybrid (5)', previous.hybrid.rows, ['24.90','8.20'])
replay('Hybrid (3)', shortDraft.rows, ['27.74','8.47'])
assert.deepEqual(hybrid.agent.map(r=>r.passed),[false,true,true])
console.log('Recorded seven-token agent results only | Hybrid 2/3 passed')
