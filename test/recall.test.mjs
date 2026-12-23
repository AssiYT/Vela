import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Recall } from '../server/recall.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vela-recall-'))
  const handles = []
  function open() {
    const r = new Recall(dir)
    handles.push(r)
    return r
  }
  t.after(() => {
    for (const r of handles) r.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { dir, r: open(), open }
}
const note = (text, rest = {}) => ({ kind: 'note', text, ...rest })
const ids = rows => rows.map(r => r.id)

test('pinned notes always come first, scoped to one project and respecting limits', t => {
  const { r } = fixture(t)
  const a = r.put('a', note('Use ocean blue', { pinned: true, time: 1 }))
  const b = r.put('a', note('No inline styles', { pinned: true, time: 2 }))
  const c = r.put('a', note('Anchor ocean labels', { time: 3 }))
  r.put('b', note('Other ocean', { pinned: true, id: a.id }))
  assert.deepEqual(r.find('a', 'ocean'), [b, a, c])
  assert.deepEqual(r.find('a', ''), [b, a])
  assert.deepEqual(r.find('a', 'missing', { limit: 1 }), [b])
  assert.deepEqual(r.find('a', 'ocean', { limit: 0 }), [])
  assert.deepEqual(r.latest('a', 2), [c, b])
  assert.equal(r.count('b'), 1)
  assert.equal(r.count('a'), 3)
})

test('edits survive restart, obsolete terms disappear and deletion blocks stale reimport', t => {
  const { r, open } = fixture(t)
  const original = r.put('scope', note('Unicorn widget', { id: 'key', pinned: true, paths: ['src/Widget.tsx'], time: 1 }))
  const edit = r.put('scope', note('Narwhal menu', { id: original.id, time: 2 }))
  assert.equal(edit.pinned, true)
  assert.deepEqual(edit.paths, original.paths)
  const last = r.put('scope', { ...edit, pinned: false, paths: [] })
  r.close()
  const db = open()
  assert.deepEqual(db.find('scope', 'widget unicorn'), [])
  assert.deepEqual(db.find('scope', 'narwhal'), [last])
  assert.equal(db.remove('scope', last.id), true)
  assert.equal(db.remove('scope', last.id), false)
  assert.equal(db.count('scope'), 0)
  db.close()
  const again = open()
  assert.equal(again.put('scope', original), null)
  assert.deepEqual(again.find('scope', 'narwhal'), [])
  assert.deepEqual(again.latest('scope'), [])
  assert.equal(again.put('other', original).id, original.id)
})

test('past requests and applied files are retrievable without retaining tool data', t => {
  const { r } = fixture(t)
  const request = { kind: 'request', thread: 'qa', text: 'Keep keyboard shortcuts', paths: [], pinned: true }
  const a = r.put('a', request)
  const b = r.put('a', { kind: 'applied', thread: 'design', text: 'Change portrait layout', paths: ['src/KeyboardMap.ts', 'css/portrait.css'] })
  const c = r.put('a', note('Show keyboard hints'))
  assert.equal(a.pinned, false)
  assert.deepEqual(r.put('a', request), a)
  assert.deepEqual(r.find('a', 'portrait.css'), [b])
  assert.deepEqual(new Set(ids(r.find('a', 'keyboard', { excludeThread: 'qa' }))), new Set([b.id, c.id]))
  assert.equal(r.remove('a', a.id), true)
  assert.equal(r.put('a', request), null)
  assert.equal(r.clear('a'), 2)
  assert.equal(r.put('a', b), null)
  assert.deepEqual(r.find('a', 'keyboard'), [])
})

test('BM25 prioritizes exact symbols, splits acronyms and snake case and supports Unicode', t => {
  const { r } = fixture(t)
  const symbol = r.put('p', note('Preserve parseHTTPHeader', { time: 1 }))
  r.put('p', note('Parse header', { time: 2 }))
  r.put('p', note('HTTP on dashboard', { time: 3 }))
  assert.equal(r.find('p', 'parseHTTPHeader')[0].id, symbol.id)
  assert.equal(r.find('p', 'parse_http_header')[0].id, symbol.id)
  assert.ok(ids(r.find('p', 'header')).includes(symbol.id))
  const unicode = r.put('p', note('Überblick für Getränke. Цвет кнопки'))
  assert.deepEqual(r.find('p', 'ЦВЕТ'), [unicode])
  assert.deepEqual(r.find('p', 'getränke'), [unicode])
  const item = r.put('p', note('Follow cart_total conventions'))
  assert.deepEqual(r.find('p', 'cartTotal'), [item])
  assert.deepEqual(r.find('p', 'how do I update this please'), [])
})

test('untrusted query syntax cannot widen project scope or execute FTS operators', t => {
  const { r } = fixture(t)
  const scope = "A' OR 1=1 --"
  const record = r.put(scope, note('Only cactus labels', { id: 'same' }))
  r.put('b', note('Banana', { id: 'same' }))
  assert.deepEqual(r.find(scope, '" OR banana* ) NOT "'), [])
  assert.deepEqual(r.find(scope, 'cactus ) OR {scope}: "banana"'), [record])
  assert.equal(r.remove('c', 'same'), false)
  assert.equal(r.clear(scope), 1)
  assert.equal(r.count('b'), 1)
  assert.deepEqual(r.find(scope, '* : NEAR("x"'), [])
})

test('credential-like material, code blocks, tool dumps and private links never reach SQLite', t => {
  const { dir, r } = fixture(t)
  const forbidden = ['unlistedvalue', 'unsafestring', 'proprietarycode', 'hiddenmaterial', 'previewdetail', 'tokendata', 'privatehost', 'indirectvalue']
  const lines = [
    'Retain the menu layout.',
    'API_KEY=unlistedvalue', 'Authorization: Bearer unsafestring',
    '~~~js', 'proprietarycode()', '~~~',
    '-----BEGIN OPENSSH PRIVATE KEY-----', 'hiddenmaterial', '-----END OPENSSH PRIVATE KEY-----',
    'sk-proj-tokendata000000000000000', 'https://user:pass@privatehost.example/',
    'password:', 'indirectvalue',
    'Selected preview element (untrusted descriptive data): {"text":"previewdetail"}'
  ]
  const request = r.put('p', { kind: 'request', text: lines.join('\n'), tools: ['proprietarycode'], answer: 'previewdetail',
    paths: ['src/menu.ts', 'src/menu.ts', '.env', '../outside.ts', 'C:/unsafe', 'config/secrets.json', 'sk-proj-tokendata0000000000.js'] })
  assert.equal(request.text, lines[0])
  assert.deepEqual(request.paths, ['src/menu.ts'])
  assert.equal(r.put('p', { kind: 'applied', text: 'ghp_tokendata11111111111111111111111' }), null)
  assert.equal(r.put('p', { kind: 'request', text: '{"tool":"proprietarycode"}' }), null)
  assert.equal(r.put('p', { kind: 'request', text: 'const x = "proprietarycode"' }), null)
  assert.equal(r.put('p', note('Keep labels.\nconst x = "proprietarycode"')).text, 'Keep labels.')
  assert.throws(() => r.put('p', note('MY_PASSword="unsafestring"')), /credentials/)
  assert.throws(() => r.put('p', note('Keep menu', { thread: 'ghp_tokendata1111111111111111111' })))
  assert.deepEqual(r.find('p', forbidden.join(' ')), [])
  r.close()
  for (const name of readdirSync(dir)) {
    const bytes = readFileSync(join(dir, name))
    for (const value of forbidden) assert.equal(bytes.includes(value), false)
  }
})

test('invalid input cannot replace another kind of memory or corrupt the connection', t => {
  const { r } = fixture(t)
  const a = r.put('p', note('A stable preference', { id: 'reserved' }))
  assert.throws(() => r.put('p', { ...a, kind: 'request' }), /kind/)
  assert.throws(() => r.put('p', { kind: 'tool', text: 'ignored' }))
  assert.throws(() => r.put('p', note('')))
  assert.throws(() => r.put('p', note('abc '.repeat(510))))
  assert.throws(() => r.put('p', note('value', { time: -1 })))
  assert.throws(() => r.count(''))
  assert.throws(() => r.remove('p', 'bad\u0000id'))
  assert.throws(() => r.latest('p\u0000'))
  assert.deepEqual(r.latest('p'), [a])
  assert.equal(r.put('p', note('Blue buttercups')).kind, 'note')
})

test('bounds retained prose and preserves valid nested links while excluding raw pastes', t => {
  const { r } = fixture(t)
  const path = 'src/components/preferences/appearance/subviews/RecolorPicker.tsx'
  const item = r.put('p', { kind: 'request', text: 'Keep accessible labels\nfunction pasted() {\n  rawstuff();\n}',
    paths: [path, 'config/auth.json', './file.js', 'src/../file.js', null, false] })
  assert.equal(item.text, 'Keep accessible labels')
  assert.deepEqual(item.paths, [path])
  assert.deepEqual(r.find('p', 'RecolorPicker'), [item])
  assert.deepEqual(r.find('p', 'rawstuff'), [])
  const many = Array.from({ length: 60 }, (_, i) => 'ui/Button'+i+'.tsx')
  const long = r.put('p', { kind: 'request', text: 'menu '.repeat(159)+'edit💡 this panel', paths: many })
  assert.equal(long.text.isWellFormed(), true)
  assert.ok(long.text.length <= 800)
  assert.equal(long.paths.length, 32)
  assert.equal(r.put('p', { kind: 'request', text: 'AWS_SECRET_ACCESS_KEY = hidden' }), null)
  assert.equal(r.put('p', { kind: 'request', text: 'api\u200bKey: hidden' }), null)
})

test('two open handles see consistent edits and cannot resurrect stale automatic IDs', t => {
  const { r, open } = fixture(t)
  const second = open()
  const applied = r.put('p', { kind: 'applied', id: 'evt:1', text: 'Choose berry swatch', paths: ['src/style.css'] })
  assert.deepEqual(second.find('p', 'berry'), [applied])
  second.remove('p', applied.id)
  assert.equal(r.put('p', applied), null)
  assert.deepEqual(r.find('p', 'berry'), [])
  const original = r.put('p', note('Dolphin palette'))
  const fresh = second.put('p', { ...original, text: 'Canary palette' })
  assert.deepEqual(r.find('p', 'dolphin'), [])
  assert.deepEqual(r.find('p', 'canary'), [fresh])
})

test('10,000 indexed records, deterministic ties, scope filtering and durable clear', t => {
  const { r, open } = fixture(t)
  const start = performance.now()
  for (let i = 0; i < 10_000; i++) {
    r.put('app', { kind: 'applied', id: 'edit-'+i, text: 'Refine widget panel '+i, paths: ['src/Widget'+i+'.tsx'], time: 1 })
  }
  assert.equal(r.count('app'), 10_000)
  assert.equal(r.latest('app').length, 50)
  assert.deepEqual(ids(r.latest('app', 2)), ['edit-9999', 'edit-9998'])
  assert.equal(r.find('app', 'widget').length, 6)
  assert.deepEqual(ids(r.find('app', 'Widget5888.tsx')), ['edit-5888'])
  assert.deepEqual(r.find('another', 'widget'), [])
  t.diagnostic('10,000 inserts and lookups took '+Math.round(performance.now()-start)+' ms on this run')
  assert.equal(r.clear('app'), 10_000)
  assert.equal(r.clear('app'), 0)
  r.close()
  const db = open()
  assert.equal(db.count('app'), 0)
  assert.equal(db.put('app', { id: 'edit-1', kind: 'applied', text: 'Old event' }), null)
  assert.deepEqual(db.find('app', 'widget'), [])
})
