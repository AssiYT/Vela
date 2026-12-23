import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewData } from '../server/data-review.mjs'
import { check } from '../server/checks.mjs'

const review = (file, before, after) => reviewData(file, before, after).join('\n')
const json = (before, after) => review('people.json', JSON.stringify(before), JSON.stringify(after))
const staged = (...changes) => check({ changes: () => changes })

test('CSV and TSV accept reordered records, new columns, escaped quotes, line breaks, BOM and trailing empty cells', () => {
  for (const [file, s] of [['sales.CSV', ','], ['sales.tsv', '\t']]) {
    const before = `\uFEFFid${s}text\r\n1${s}"A${s}B\r\nC""D"\r\n2${s}\r\n`
    const after = `text${s}new${s}id\n${s}added${s}2\n"A${s}B\nC""D"${s}${s}1\n\nmore${s}${s}3`
    assert.equal(review(file, before, after), '')
  }
  assert.equal(review('raw.csv', 'x,A\nx,B', 'x,B\nx,A'), '')
  const raw = review('raw.csv', '1,A\n2,A\n3,A', '2,A\n3,A')
  assert.match(raw, /3 to 2/)
  assert.doesNotMatch(raw, /column/)
})

test('malformed quoted and ragged rows report physical lines and never echo values', () => {
  const start = 'id,description\r\n1,"first\r\nsecond"\r\n'
  for (const [tail, issue] of [
    ['2,"PRIVATE\nmore', /line 4.*unclosed quote/i],
    ['2,PRIVATE"oops', /line 4.*stray quote/i],
    ['2,"PRIVATE\ntext"x', /line 5.*closing quote/i],
    ['2,"PRIVATE\ntext",extra', /line 4.*3 columns.*expected 2/i],
    ['PRIVATE', /line 4.*1 column.*expected 2/i]
  ]) {
    const message = review('orders.csv', null, start + tail)
    assert.match(message, issue)
    assert.doesNotMatch(message, /PRIVATE|description/)
  }
  assert.match(review('orders.tsv', null, 'a\tb\r1\t2\textra'), /line 2.*3 columns/i)
})

test('shrinkage, missing headings, changed IDs, repeated IDs and newly empty cells are advisory', async () => {
  const path = 'orders.csv', before = 'id,PRIVATE,total\nabc,x,3\ndef,y,4'
  const result = await staged({path, before, after:'total,id\n,def'})
  assert.equal(result.ok, true)
  assert.equal(result.checked, 1)
  assert.equal(result.unchecked, 0)
  assert.equal(result.warnings, 1)
  assert.equal(result.shapes, undefined)
  assert.match(result.detail, /1 column removed/)
  assert.match(result.detail, /original column 2/)
  assert.match(result.detail, /original record 1/)
  assert.match(result.detail, /draft record 1/)
  assert.match(result.detail, /2 to 1/)
  assert.match(result.detail, /now empty/)
  assert.doesNotMatch(result.detail, /PRIVATE|abc|def/)
  assert.match(review(path, before, before.replace('abc','other')), /1 original ID/)
  assert.match(review(path, before, before.replace('abc','def')), /Repeated IDs/)
  assert.match(review(path, before, ''), /2 to 0/)
  assert.equal(review(path, 'id,broken\n1,"oops', before), '')
})

test('JSON record comparisons follow IDs across moves and preserve false, zero, optional fields and arbitrary keys', () => {
  const a = {id:0, PRIVATE:'hidden', active:false}, b = {id:1, qty:0}
  assert.equal(json([a,b], [b, {extra:true, ...a}, {id:2}]), '')
  assert.equal(json([a,b], [{...a, active:0}, {...b, qty:false}]), '')
  assert.equal(json([{a:0},{b:1}], [{b:1},{c:0,a:0}]), '')
  const message = json({records:[a,b]}, {records:[{...b, PRIVATE:'hidden'}, {id:0,active:null}]})
  assert.match(message, /1 field removed/)
  assert.match(message, /now empty/)
  assert.doesNotMatch(message, /PRIVATE|hidden|active/)
  assert.match(json([a,b], [{...a,id:3},b]), /1 original ID/)
  assert.match(json([{ProductID:'A'}], [{ProductID:'B'}]), /1 original ID/)
  assert.match(json([a,b], []), /2 to 0/)
  assert.match(json({records:[a,b]}, {}), /2 to 0/)
  assert.match(json([{a:0},{b:1}], [{b:1},{}]), /1 field removed/)
  assert.match(json({a:0,b:true}, {b:true}), /1 field removed/)
  assert.match(json([{id:2,details:{x:1,y:2}},b], [b,{id:2,details:{x:1}}]), /1 field removed/)
  assert.match(review('data.json', '\uFEFF[{"__proto__":1}]', '[{}]'), /1 field removed/)
})

test('nested lists can move and grow but losing a child record still merits a warning', () => {
  const a = {sku:'PRIVATE'}, b = {sku:'other'}
  const before = {orders:[{id:1,items:[a,b]}, {id:2,items:[]}]}
  assert.equal(json(before, {orders:[{id:2,items:[a]}, {id:1,items:[b]}]}), '')
  assert.equal(json(before, {orders:[{id:2,items:[a]}, {id:1,items:[b,{sku:'new'}]}]}), '')
  const loss = json(before, {orders:[{id:2,items:[]}, {id:1,items:[b]}]})
  assert.match(loss, /Nested record count fell from 2 to 1/)
  assert.doesNotMatch(loss, /PRIVATE|other|sku/)
  assert.match(json([{items:[a]}], [{items:[]}]), /Nested record count fell from 1 to 0/)
})

test('duplicate JSON fields are decoded, scoped per object and advisory even in new files', async () => {
  const path = 'orders.json'
  const after = '[{"name":"PRIVATE",\r\n"n\\u0061me":"other"}]'
  const result = await staged({path, before:null, after})
  assert.equal(result.ok, true)
  assert.match(result.detail, /repeated field on line 2/)
  assert.doesNotMatch(result.detail, /PRIVATE|name|other/)
  assert.equal(review(path, null, JSON.stringify([{name:'"name":{', child:{name:'ok'}}, {name:'other'}])), '')
})

test('CSV warnings never cause repair, JSON syntax still fails without private excerpts, unrelated checks stay separate', async () => {
  const csv = {path:'sales.csv', before:null, after:'a,b\n1'}
  const bad = {path:'people.json', before:'[]', after:'[PRIVATE]'}
  const report = await staged(csv, {path:'extra.tsv', before:null, after:'a\tb\n1\t2'})
  assert.equal(report.ok, true)
  assert.equal(report.checked, 2)
  assert.equal(report.warnings, 1)
  const invalid = await staged(csv, bad)
  assert.equal(invalid.ok, false)
  assert.match(invalid.detail, /people.json invalid JSON/)
  assert.doesNotMatch(invalid.detail, /PRIVATE/)
  const filtered = await check({changes:()=>[csv,bad]}, new Set([csv.path]))
  assert.deepEqual(filtered, await staged(csv))
  assert.equal(review('package.json', '{"a":1}', '{}'), '')
  assert.equal(review('notes.txt', 'a,b', 'a'), '')
})

test('review reports its limits without treating a partial scan as a loss', () => {
  assert.match(review('large.csv', 'a,b\n1,2', 'a,b\n' + '1,2\n'.repeat(33000)), /review skipped/)
  assert.match(review('wide.csv', null, ','.repeat(3000)), /review skipped/)
})

test('exhausting the review budget preserves JSON syntax checks and config exclusions', async () => {
  const after = ' '.repeat(480000)+'[]'
  const changes = Array.from({length:5}, (_,i) => ({path:`list${i}.json`, before:null, after}))
  const report = await staged(...changes, {path:'tsconfig.json', after:'{ // comment\n}'})
  assert.equal(report.ok, true)
  assert.equal(report.unchecked, 1)
  assert.match(report.detail, /list4.json Data review skipped/)
  const syntax = await staged(...changes, {path:'bad.json', after:'{\n"PRIVATE":1,}'})
  assert.equal(syntax.ok, false)
  assert.match(syntax.detail, /bad.json invalid JSON.*line 2 column/)
  assert.doesNotMatch(syntax.detail, /PRIVATE/)
})
