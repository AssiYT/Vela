import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from '../server/checks.mjs'

function staged(entries, files = []) {
  return check({
    changes: () => Object.entries(entries).map(([path, after]) => ({ path, after, before: null })),
    list: () => [...files, ...Object.keys(entries)],
    read: () => { throw Error('Must not run or inspect unstaged code') }
  })
}

test('new HTML catches duplicate IDs and attributes and points to both controls', async()=>{
  const r=await staged({'index.html':'<button id=x>1</button>\n<input id=x>\n<button class=a CLASS=b>Save</button>'})
  assert.equal(r.ok,false)
  assert.match(r.detail,/index.html:2 Duplicate id "x". First used on line 1/)
  assert.match(r.detail,/index.html:3:\d+ Duplicate HTML attribute/)
  const previous=await check({changes:()=>[{path:'index.html',before:'<i id=a><b id=a>',after:'<i id=a><b id=a>New'}]})
  assert.equal(previous.ok,true)
  assert.equal(previous.warnings,1)
})
test('HTML labels respect later targets, ID case, inert templates and dynamic controls',async()=>{
  const good=await staged({'index.html':'<label for="name">Name</label><template><input id=name></template><input id=name><input id=Name>'})
  assert.equal(good.warnings,0)
  assert.equal(good.ok,true)
  const other=await staged({'index.html':'<label for="name">Name</label><input id=Name>'})
  assert.equal(other.ok,true)
  assert.match(other.detail,/No static control with id "name"/)
})

test('script interpolation does not hide duplicate static IDs, HTML templates remain advisory',async()=>{
  const body='<button id=qty>More</button><input id=qty>'
  const script='<script>const text = value => `Count ${value}`</script>'
  assert.equal((await staged({'index.html':script+body+script})).ok,false)
  for(const marker of ['${show}', '{{show}}', '<% if (show) { %>', '{% if show %}']){
    const r=await staged({'index.html':script+marker+body})
    assert.equal(r.ok,true)
    assert.equal(r.warnings,1)
  }
})

test('labels on a wrapper or hidden field get advice, custom and visible targets pass',async()=>{
  const prefix='<label for=qty>Quantity</label>'
  for(const control of ['<div id=qty><input></div>', '<input type=HIDDEN id=qty>']){
    const r=await staged({'index.html':prefix+control})
    assert.equal(r.ok,true)
    assert.match(r.detail,/cannot receive this label/)
  }
  for(const control of ['<output id=qty></output>', '<custom-field id=qty></custom-field>', '<input id=qty>']){
    assert.equal((await staged({'index.html':prefix+control})).warnings,0)
  }
})

test('only parses staged syntax without executing code or resolving dependencies', async () => {
  const result = await staged({
    'demo.js': 'throw Error("do not run")',
    'data.json': '{"ok":true}',
    'view.tsx': 'export const View = (p: Props) => <p>{p.name}</p>',
    'main.ts': 'import { x } from "uninstalled"; x()',
    'app.jsx': 'export default <div />',
    'site.css': 'body { color: red }'
  }, ['broken.js'])
  assert.equal(result.ok, true, result.detail)
  assert.match(result.detail, /6 staged/)
})

test('diagnostics identify files, source lines and malformed CSS', async () => {
  const { ok, detail } = await staged({
    'main.mjs': 'let a=1;\nconst b = ;',
    'site.css': '.test { width: 42px;',
    'data.json': '{"bad":1,}'
  })
  assert.equal(ok, false)
  assert.match(detail, /main.mjs:2:/)
  assert.match(detail, /site.css:1:/)
  assert.match(detail, /data.json invalid JSON/)
})

test('HTML handles inline scripts and styles with original line numbers', async () => {
  const { ok, detail } = await staged({
    'index.html': '<html>\n<script type="module">\nexport const x = ;\n</script>\n<style>p{</style>'
  })
  assert.equal(ok, false)
  assert.match(detail, /index.html:3:/)
  assert.match(detail, /index.html:5:/)
  assert.equal((await staged({ 'bad.html':'<script>let n = 1' })).ok, false)
})

test('HTML resolves local scripts and styles against the staged tree, ignoring inert markup', async () => {
  const result = await staged({
    'ui/index.html': `<!-- <script src="dead.js"></script> -->
      <script src="https://invalid.example/a.js"></script>
      <script type="text/template">not valid JS !</script>
      <script src="../app.js?v=1"></script>
      <link rel="stylesheet" href="./site.css#anchor">`,
    'app.js': 'console.log("ok")'
  }, ['ui/site.css'])
  assert.equal(result.ok, true, result.detail)
  assert.doesNotMatch(result.detail, /Unverified/)
  const missing = await staged({ 'ui/index.html':'<script src="missing.js"></script>' })
  assert.equal(missing.ok, false)
  assert.match(missing.detail, /ui\/missing.js/)
})

test('reports uncertain and unsupported checks without blocking edits', async () => {
  const result = await staged({ 'index.html':'<script src="bundle.js"></script>', 'notes.md':'Hello' }, ['package.json'])
  assert.equal(result.ok, true)
  assert.match(result.detail, /Unverified local reference bundle.js/)
  assert.match(result.detail, /Unchecked files .*notes.md/)
  assert.match((await staged({ 'demo.py':'print(1)' })).detail, /No static checks available/)
  assert.match((await staged({})).detail, /No staged changes/)
})

test('only probes referenced paths, treats protected assets as uncertain and caches repeats', async () => {
  const probes = []
  const { ok, detail } = await check({
    changes: () => [{ path: 'index.html', after: '<script src="dist/bundle.min.js"></script>'.repeat(2) }],
    has(target) { probes.push(target); throw Error('Protected') },
    list() { throw Error('Unexpected full repository scan') }
  })
  assert.equal(ok, true)
  assert.match(detail, /Unverified local reference dist\/bundle.min.js/)
  assert.deepEqual(probes, ['dist/bundle.min.js'])
})
