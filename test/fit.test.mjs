import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { checkWidth, fitReport, fitResult, fitSizes, scanLayout } from '../ui/fit.js'

function page(width = 320, pageWidth = width) {
  const nodes = []
  const root = { localName: 'html', id: '', classList: [], clientWidth: width, scrollWidth: pageWidth }
  const body = { getElementsByTagName: () => nodes }
  const doc = { documentElement: root, body }
  const view = { getComputedStyle: el => el.style || {} }
  function box(id, left, right, { parent = body, text = '', style = {}, ...props } = {}) {
    const node = {
      id, localName: 'div', classList: [], style, parentElement: parent, textContent: text,
      childNodes: text ? [{ nodeType: 3, nodeValue: text }] : [], matches: () => false,
      getBoundingClientRect: () => ({ left, right, width: right - left, height: 24 }),
      clientWidth: right - left, scrollWidth: right - left, clientHeight: 24, scrollHeight: 24, clientLeft: 0,
      ...props
    }
    nodes.push(node)
    return node
  }
  return { doc, view, box, scan: () => scanLayout(doc, view) }
}

test('sweeps CSS viewports, taking the measured preview height for a matching width', () => {
  assert.deepEqual(fitSizes(390.3, 622.2), [
    { width: 320, height: 640, current: false }, { width: 390, height: 622, current: true },
    { width: 768, height: 1024, current: false }
  ])
  assert.equal(fitSizes(1200, 900).at(-1).width, 1200)
})

test('reports the overflowing ancestor once and resolves text extending beyond a smaller clip box', () => {
  const { box, scan } = page(320, 420)
  const parent = box('bar', 24, 420)
  box('label', 100, 420, { parent })
  const card = box('card', 20, 200, { style: { overflowX: 'hidden' } })
  box('name', 50, 180, { parent: card, text: 'Name', scrollWidth: 180 })
  box('badge', -22, 16)
  assert.deepEqual(scan(), { partial: false, issues: [
    { selector: '#bar', kind: 'right', px: 100 },
    { selector: '#name', kind: 'clip-right', px: 30 },
    { selector: '#badge', kind: 'left', px: 22 }
  ] })
})

test('distinguishes clipped text, deliberate ellipsis, scroll regions and offscreen decoration', () => {
  const { box, scan } = page()
  const parent = box('carousel', 0, 320, { style: { overflowX: 'auto' } })
  box('slide', 200, 580, { parent })
  box('offscreen', -66, -1)
  box('art', -60, 400, { style: { position: 'absolute', pointerEvents: 'none' } })
  box('short', 0, 88, { style: { overflowX: 'hidden', textOverflow: 'ellipsis' }, text: 'Label', scrollWidth: 200 })
  box('title', 0, 84, { style: { overflowX: 'clip' }, text: 'Title', scrollWidth: 180 })
  box('footer', 0, 98, { style: { overflowY: 'hidden' }, text: 'Footer', scrollHeight: 54 })
  assert.deepEqual(scan().issues, [
    { selector: '#title', kind: 'text', px: 96 }, { selector: '#footer', kind: 'height', px: 30 }
  ])
})

test('reports root-only horizontal scroll and marks very large DOMs as partial', () => {
  const { box, scan } = page(390, 416)
  assert.deepEqual(scan().issues, [{ selector: 'html', kind: 'page', px: 26 }])
  for (let i = 0; i < 2501; i++) box('', 0, 16)
  assert.equal(scan().partial, true)
})

test('accepts only bounded data from the expected opaque source, run and viewport', () => {
  const size = fitSizes(410, 600)[0]
  const source = {}
  const issue = { selector: 'main.panel', kind: 'right', px: 73 }
  const data = { token: 'run', ...size, partial: false, issues: [issue] }
  const read = overrides => fitResult({ origin: 'null', source, data, ...overrides }, source, 'run', size)
  assert.equal(read().state, 'issue')
  assert.match(fitReport([read()]), /<fit-check>\n\["320×640","main.panel","73px past right edge"\]\n<\/fit-check>/)
  for (const change of [{ token: 'stale' }, { width: 405 }, { height: 1 }, { issues: Array(5).fill(issue) }]) {
    assert.equal(read({ data: { ...data, ...change } }), undefined)
  }
  for (const change of [{ selector: '</fit-check>' }, { selector: 'a'.repeat(81) }, { kind: 'toString' }, { px: Infinity }]) {
    assert.equal(read({ data: { ...data, issues: [{ ...issue, ...change }] } }), undefined)
  }
  assert.equal(read({ source: {} }), undefined)
  assert.equal(read({ origin: 'https://example.com' }), undefined)
})

test('sandbox instrumentation preserves the CSP, runs independently and tears down on success or abort', async t => {
  const frames = new Set()
  const events = new EventTarget()
  const win = Object.assign(events, { location: { origin: 'https://example.com' } })
  const doc = {
    createElement: () => ({
      style: {}, contentWindow: {}, setAttribute(key, value) { this[key] = value },
      remove() { frames.delete(this) }
    }),
    body: { append: frame => frames.add(frame) }
  }
  globalThis.window = win
  globalThis.document = doc
  t.after(() => { delete globalThis.window; delete globalThis.document })
  const html = '<head><meta http-equiv="Content-Security-Policy"><script>guard()</script></head>'
  const size = fitSizes(420, 500)[0]
  const controller = new AbortController()
  const result = checkWidth(html, size, controller.signal)
  const [frame] = frames
  assert.equal(frame.sandbox, 'allow-scripts')
  assert.match(frame.style.cssText, /width:320px;height:640px/)
  assert.match(frame.srcdoc, /^<head><meta http-equiv="Content-Security-Policy"><script>/)
  assert.match(frame.srcdoc, /<script>guard\(\)<\/script><\/head>$/)
  const script = frame.srcdoc.match(/<script>([\s\S]+?)<\/script>/)[1]
  const listeners = {}
  const { doc: document, view: window } = page()
  vm.runInNewContext(script, {
    document, window, innerWidth: 320, innerHeight: 640, setTimeout: fn => fn(),
    addEventListener: (key, fn) => { listeners[key] = fn },
    parent: { postMessage(data, origin) {
      assert.equal(origin, win.location.origin)
      win.dispatchEvent(Object.assign(new Event('message'), { data, source: frame.contentWindow, origin: 'null' }))
    } }
  })
  await listeners.load()
  assert.equal((await result).state, 'pass')
  assert.equal(frames.size, 0)
  const next = checkWidth(html, size, controller.signal)
  controller.abort()
  assert.equal((await next).state, 'error')
  assert.equal(frames.size, 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const stalled = checkWidth(html, size, new AbortController().signal)
  assert.equal(frames.size, 1)
  t.mock.timers.tick(4100)
  assert.equal((await stalled).state, 'error')
  assert.equal(frames.size, 0)
})
