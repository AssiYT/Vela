import test from 'node:test'
import assert from 'node:assert/strict'
import {checkShapes,checkPositions} from '../server/shape-check.mjs'

const factory = `export function createQueue(limit) {
  return { entries: [], limit, cursor: 0, info: { started: false } }
}
`
const old = factory+`export function append(q, entry) {
  return { ...q, entries: [...q.entries, entry] }
}`
const update = `export function append(q, entry) {
  if (q.entries.length >= q.limit) return q
  const entries = [...q.entries, entry]
  return {
    entries, cursor: entries.length - 1,
    info: { started: true, source: 'queue, {entries}' }
  }
}`

test('locates the new return statement when a previously preserving function drops a field',()=>{
  const [message,...rest]=checkShapes('src/queue.js',old,factory+update)
  assert.deepEqual(rest,[])
  assert.match(message,/^src\/queue\.js:7 append\(\).*q\.limit.*omits limit.*createQueue/)
  assert.deepEqual(checkShapes('queue.js',old,factory+update.replace('    entries,','    ...q, entries,')),[])
  assert.deepEqual(checkShapes('queue.js',old,factory+update.replace('    entries,','    limit: q.limit, entries,')),[])
})

test('handles type annotations and source maps for TS, TSX and module code',()=>{
  const toTS = source => 'type Queue = {entries:string[],limit:number,cursor:number,info:object}\n'+
    source.replace('append(q, entry)', 'append(q: Queue, entry: string): Queue')
  for (const ext of ['ts','mts','cts','tsx']){
    const list=checkShapes('queue.'+ext,toTS(factory+'export function append(q, entry) {return q}'),toTS(factory+update))
    assert.equal(list.length,1,ext)
    assert.match(list[0],/:8 append\(\).*q\.limit/)
  }
})

test('ignores projections, intentional changes to the factory, pre-existing losses and ambiguous shapes',()=>{
  const narrowed=factory+update
  for (const [before,after] of [
    [narrowed,narrowed+'\n// unrelated'],
    [old,narrowed.replace('q.limit','100')],
    [old,narrowed.replace('q.limit',"'q.limit'.length")],
    [old,narrowed.replace('limit, cursor','cursor')],
    [old,narrowed.replace('    entries,','    ...other, entries,')],
    [old,narrowed.replace('    entries,',"    [key]: q.limit, entries,")],
    [old,narrowed.replace('    entries,','    entries, added: 1,')],
    [old,narrowed.replace('return q','return {ok:false}')],
    [old,narrowed.replace('q.limit','values.map(q=>q.limit).length')],
    [old,narrowed.replace('const entries','function inner(q) { return q.limit }\n const entries')],
    [old.replace('...q,',''),narrowed],
    [old,narrowed.replace('append','other')],
    [old,narrowed.replace('q.limit','/q.limit/.source.length')],
    [old,narrowed.replace('q.limit','q.limitExtra')],
    [old,narrowed.replace('q.limit','other.q.limit')],
  ]) assert.deepEqual(checkShapes('app.mjs',before,after),[],after)
})

test('detects spread order regressions without warning about defaults or unrelated keys',()=>{
  const before='function change(row){return {...row, count:row.count+1}}'
  const after='function change(row){return {count:row.count+1, ...row}}'
  assert.match(checkShapes('widget.jsx',before,after)[0],/\.\.\.row.*count.*overwrite/)
  for(const [a,b] of [
    [after,after+'\n'],
    [before,after.replace('row.count','row.countIfAny')],
    [before,after.replace('row.count+1','row.count')],
    [before,after.replace('row.count','other.row.count')],
    [before,after.replace('row.count','"row.count"')],
    [before,after.replace('row.count','0')],
    [before,after.replace('...row','...newValues')],
    [before,after.replace('...row','...defaults, ...row')],
    [after,before]
  ]) assert.deepEqual(checkShapes('app.cjs',a,b),[])
})

test('skips malformed, unsupported and large inputs and never runs project code',()=>{
  for (const file of ['notes.md','package.json','app.d.ts','app.min.js','app.vue'])
    assert.deepEqual(checkShapes(file,old,factory+update),[])
  for (const after of [null,'',old,factory+update+'\n bad !!!',factory+update+' '.repeat(65536)])
    assert.deepEqual(checkShapes('app.js',old,after),[])
  assert.deepEqual(checkShapes('app.js',null,factory+update),[])
  const inert='globalThis.velaUnexpectedRun = true; throw Error("unsafe");\n'
  assert.equal(checkShapes('app.js',old,inert+factory+update).length,1)
  assert.equal(globalThis.velaUnexpectedRun,undefined)
})

test('retains a bounded number of warnings for repeated regressions',()=>{
  const make=body=>Array.from({length:6},(_,i)=>'function update'+i+'(p){return '+body+'}').join('\n')
  const previous=make('{...p, selected: !p.selected}')
  const changed=make('{selected: !p.selected, ...p}')
  const messages=checkShapes('editor.js',previous,changed)
  assert.equal(messages.length,3)
  assert.match(messages[2],/^editor\.js:3 update2\(\)/)
})

const original='export function move(rows, id, anchor, after) { return rows }'
const relativeMove = [
  'export function move(rows, id, anchor, after) {',
  '  const start = rows.findIndex(r=>r.id===id)',
  '  const target = rows.findIndex(r=>r.id===anchor)',
  '  if (start < 0 || target < 0) return rows',
  '  const at = after ? target + 1 : target',
  '  const output = rows.slice()',
  '  const [picked] = output.splice(start, 1)',
  '  output.splice(at, 0, picked)',
  '  return output',
  '}'
].join('\n')

test('reports a target-relative slot that may shift after removing an earlier item',()=>{
  const [warning]=checkPositions('src/list.js',original,relativeMove)
  assert.match(warning,/^src\/list.js:8 move\(\).*at before removal.*target index/)
  const types=relativeMove.replace('move(rows,','move(rows: Array<{id:string}>,')
    .replace('rows.slice()','[...rows]').replace('after ? target + 1 : target',"after === 'before' ? target : target + 1")
    .replace('const [picked] = output.splice','const picked = rows[start]\n  output.splice')
  assert.match(checkPositions('queue.ts',null,types)[0],/queue.ts:9 move\(\)/)
  const inPlace=relativeMove.replace('  const output = rows.slice()\n','').replaceAll('output','rows')
    .replace('findIndex(r=>r.id===id)','indexOf(id)').replace('findIndex(r=>r.id===anchor)','indexOf(anchor)')
  assert.equal(checkPositions('queue.mjs',null,inPlace).length,1)
})

test('skips absolute slots, different data sources and guarded or adjusted moves',()=>{
  for(const edited of [
    relativeMove.replace('after ? target + 1 : target','target'),
    relativeMove.replace('after ? target + 1 : target','after ? 10 : 9'),
    relativeMove.replace('const target = rows.findIndex(r=>r.id===anchor)','const target = anchor'),
    relativeMove.replace('const target = rows.', 'const target = other.'),
    relativeMove.replace('rows.slice()', 'rows.slice(2)'),
    relativeMove.replace('if (start < 0', 'if (start < target || start < 0'),
    relativeMove.replace('output.splice(at,', 'output.splice(start < at ? at - 1 : at,'),
    relativeMove.replace('output.splice(at,', 'const at2 = output.indexOf(anchor)\n  output.splice(at2,'),
    relativeMove.replace('output.splice(at,', 'other.splice(at,'),
    relativeMove.replace('at, 0, picked','at, 0, replacement'),
    relativeMove.replace('start, 1','start, 2'),
    relativeMove.replace('rows.slice()', 'rows.slice().reverse()')
  ]) assert.deepEqual(checkPositions('app.js',original,edited),[],edited)
})

test('skips old positional risks, inert text, invalid input and unrelated files',()=>{
  assert.deepEqual(checkPositions('app.js',relativeMove,relativeMove+'\n// unrelated'),[])
  for(const after of [null,'','/*'+relativeMove+'*/',JSON.stringify(relativeMove),relativeMove+' {',relativeMove+' '.repeat(65536)])
    assert.deepEqual(checkPositions('app.js',original,after),[])
  for(const path of ['notes.md','app.d.ts','generated.min.js'])
    assert.deepEqual(checkPositions(path,original,relativeMove),[])
})
