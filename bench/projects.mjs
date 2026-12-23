// Five independent projects. The agent sees the prompt and files only.
// Hidden assertions evaluate the staged modules, never the agent's self-report.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten'

export const projects = [
  {
    task: 'Focus timer',
    prompt: 'Fix the timer. tick() should subtract one second only while running, stop immediately at zero and never go negative. Preserve metadata without mutating the input. Make the display a zero-padded MM:SS countdown with total minutes, even past one hour. Keep the existing named exports.',
    files: {
      'clock.js': `export function tick(state) {
  state.seconds -= 1
  return state
}
`,
      'view.js': `export function countdown(seconds) {
  return Math.floor(seconds / 60) + ':' + seconds % 60
}
`
    },
    tests: `import { tick } from './clock.js'
import { countdown } from './view.js'
const original = Object.freeze({ seconds: 61, running: true, session: 'deep' })
const next = tick(original)
verify(next.seconds === 60 && next.running === true && next.session === 'deep', 'advance one tick and keep metadata')
verify(original.seconds === 61 && countdown(next.seconds) === '01:00', 'minute boundary')
verify(tick({seconds: 12, running: false}).seconds === 12, 'paused state')
for (const seconds of [0,1]) {
  const end = tick({seconds, running: true})
  verify(end.seconds === 0 && end.running === false, 'stop at zero')
}
verify(countdown(0) === '00:00' && countdown(3665) === '61:05' && countdown(7201) === '120:01', 'long durations')`
  },
  {
    task: 'Shop checkout',
    prompt: 'Update the cart total and the order preview for promo codes. subtotal(rows, percent) must multiply unit cents by quantity, discount the whole sum once, round to the nearest cent and default to 0% off. Pass the discount through quote(rows, percent). Charge 450 cents for delivery below a discounted subtotal of 5000 cents, with free delivery at or above 5000 and on empty carts. Preserve the existing quote fields. Percent is an integer from 0 to 100.',
    files: {
      'cart.js': `export function subtotal(rows) {
  return rows.reduce((sum, item) => sum + item.unitCents, 0)
}
`,
      'checkout.js': `import { subtotal } from './cart.js'
export function quote(rows) {
  const goods = subtotal(rows)
  return { goods, shipping: 0, total: goods }
}
`,
      'catalog.js': `export const sample = [{ sku: 'A', unitCents: 500, quantity: 3 }]
`
    },
    tests: `import { subtotal } from './cart.js'
import { quote } from './checkout.js'
const row = (unitCents, quantity = 1) => ({ unitCents, quantity })
verify(subtotal([row(41, 2), row(19)]) === 101, 'quantity and default percentage')
verify(subtotal([row(99), row(99)], 50) === 99, 'round just once')
verify(subtotal([row(25)], 50) === 13, 'round half a cent up')
for (const [rows, percent, goods, shipping] of [
  [[], 20, 0, 0], [[row(5000)], undefined, 5000, 0], [[row(2500, 2)], 1, 4950, 450],
  [[row(7000), row(2000, 2)], 50, 5500, 0], [[row(4999)], 0, 4999, 450]
]) {
  const q = quote(rows, percent)
  verify(q.goods === goods && q.shipping === shipping && q.total === goods + shipping, 'quote at ' + goods + ' cents')
}`
  },
  {
    task: 'Saved links',
    prompt: 'The saved-links search loses matches and ignores stars. Split the query into trimmed, lowercase, whitespace-separated words in terms(). In visible(), require every word to occur as a literal substring somewhere in the title or any tag, ignoring case. Tags may be missing. Respect the starredOnly toggle even on a blank query. Keep original objects and order, with no mutation.',
    files: {
      'query.js': `export function terms(text) {
  return text.split(' ')
}
`,
      'links.js': `import { terms } from './query.js'
// item: { title: string, tags?: string[], starred: boolean }
export function visible(items, query, starredOnly = false) {
  const words = terms(query)
  return items.filter(item => words.some(word => item.title.includes(word)))
}
`
    },
    tests: `import { terms } from './query.js'
import { visible } from './links.js'
verify(JSON.stringify(terms('  A \\t  bC  ')) === '["a","bc"]' && terms('   ').length === 0, 'normalize words')
const a = Object.freeze({ title: 'UI Kits', tags: Object.freeze(['C++', 'blue']), starred: true })
const b = Object.freeze({ title: 'Blueprint for UI Kits', starred: false })
const c = Object.freeze({ title: 'UI', tags: Object.freeze(['KIT', 'Red']), starred: true })
const items = Object.freeze([b, a, c])
function matches(query, stars, expected) {
  const result = visible(items, query, stars)
  verify(result.length === expected.length && expected.every((item,i) => result[i] === item), 'matches for ' + JSON.stringify(query))
}
matches('  uI   BluE ', false, [b,a])
matches('ui kit', true, [a,c])
matches('C++', false, [a])
matches('  ', true, [a,c])
matches('red blue', false, [])
matches('ui', undefined, [b,a,c])`
  },
  {
    task: 'Contact export',
    prompt: 'Implement CSV export. Create csv.js with a named cell(value) export that converts null or undefined to an empty string, preserves 0 and false as text, and quotes only fields containing a comma, double quote, CR or LF. Double embedded quotes. Use it in download.js to export a name,email,notes header followed by records in that order. Use CRLF between rows, no trailing newline. Keep csvText as the public API.',
    files: {
      'download.js': `export function csvText(contacts) {
  return contacts.map(contact => Object.values(contact).join(',')).join('\\n')
}
`,
      'contacts.js': `export const example = { email: 'm@example.test', name: 'Mae, Jr.', notes: null, id: 8 }
`
    },
    tests: `import { cell } from './csv.js'
import { csvText } from './download.js'
verify(cell(false) === 'false' && cell(0) === '0' && cell('plain') === 'plain', 'plain values')
verify(cell(null) === '' && cell(undefined) === '', 'null handling')
verify(cell('a"b"') === '"a""b"""' && cell('a,b') === '"a,b"', 'quotes and commas')
verify(cell('a\\rb') === '"a\\rb"' && cell('a\\nb') === '"a\\nb"', 'line breaks')
const header = 'name,email,notes'
verify(csvText([]) === header, 'header only')
const rows = [{ email: 'a@b.test', name: 'X, Y', notes: 'a"b', id: 30 }, { name: 'Jo', notes: 'two\\nlines' }]
verify(csvText(rows) === header + '\\r\\n"X, Y",a@b.test,"a""b"\\r\\nJo,,"two\\nlines"', 'columns, escaping and separators')`
  },
  {
    task: 'Theme migration',
    prompt: 'Migrate our theme preference. readTheme(raw) receives a stored JSON string or null. Use an explicit theme of light, dark or system first. If absent or invalid, migrate a legacy boolean darkMode, otherwise use system. Bad JSON must never break startup. Update darkAtBoot(raw, osDark) so only system follows the OS. Preserve both exports and use no browser globals.',
    files: {
      'preferences.js': `export function readTheme(raw) {
  return JSON.parse(raw).darkMode ? 'dark' : 'light'
}
`,
      'boot.js': `import { readTheme } from './preferences.js'
export function darkAtBoot(raw, osDark) {
  return readTheme(raw) === 'dark'
}
`
    },
    tests: `import { readTheme } from './preferences.js'
import { darkAtBoot } from './boot.js'
for (const [raw, expected] of [
  [null, 'system'], ['{', 'system'], ['null', 'system'], ['{}', 'system'],
  ['{"darkMode":"false"}', 'system'], ['{"darkMode":false}', 'light'],
  ['{"theme":"blue","darkMode":true}', 'dark'], ['{"theme":"system","darkMode":true}', 'system'],
  ['{"theme":"dark","darkMode":false}', 'dark'], ['{"theme":"light","darkMode":true}', 'light']
]) {
  verify(readTheme(raw) === expected, 'parse ' + raw)
  for (const os of [true,false]) {
    verify(darkAtBoot(raw, os) === (expected === 'system' ? os : expected === 'dark'), 'boot with ' + raw)
  }
}`
  }
]

// Only fixture modules and staged text enter the WASM interpreter. No host
// bindings, network, filesystem, native imports, or application commands.
function grade(QuickJS, project, changes) {
  const sources = new Map(Object.entries(project.files))
  for (const change of changes) sources.set(change.path, change.after)
  const runtime = QuickJS.newRuntime()
  runtime.setMemoryLimit(8 * 1024 * 1024)
  runtime.setMaxStackSize(256 * 1024)
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 500))
  runtime.setModuleLoader(name => {
    if (!sources.has(name)) throw Error('Missing local module ' + name)
    return sources.get(name)
  })
  const vm = runtime.newContext()
  try {
    const result = vm.evalCode(`
      let total = 0
      function verify(ok, label) { if (!ok) throw Error(label); total++ }
      ${project.tests}
      export const completed = total
    `, 'held-out.mjs', { type: 'module' })
    if (result.error) {
      const error = result.error.consume(h => vm.dump(h))
      throw Error(error?.message || 'Module failed to execute')
    }
    const count = result.value.consume(h => vm.getProp(h, 'completed').consume(n => vm.getNumber(n)))
    if (!Number.isInteger(count) || count <= 0) throw Error('Checks did not complete')
    return count + ' hidden checks passed'
  } finally {
    vm.dispose()
    runtime.dispose()
  }
}

export async function evaluate({ runAgent, infer, Workspace, check, model, mode = 'auto', signal, tasks = projects }) {
  const QuickJS = await getQuickJS()
  const results = []
  for (const project of tasks) {
    signal?.throwIfAborted()
    const root = mkdtempSync(join(tmpdir(), 'vela-project-'))
    const row = { task: project.task, passed: false, detail: '', ms: 0, calls: 0, input: 0, output: 0, tools: 0, examples:[] }
    // Prefetched reads emit a single completion. Other tools emit a pair.
    const seenTools = new Set()
    function emit(event) {
      if(event.type==='tool'&&event.name==='Examples'&&event.status!=='running')row.examples.push(event.detail)
      if (event.type === 'tool' && (event.id ? !seenTools.has(event.id) : event.status === 'running')) {
        seenTools.add(event.id)
        row.tools++
      }
      if (event.type === 'usage') {
        row.calls++
        row.input += event.stats.input ?? 0
        row.output += event.stats.output ?? 0
      }
    }
    try {
      for (const [path, text] of Object.entries(project.files)) writeFileSync(join(root, path), text)
      const workspace = new Workspace(root)
      const start = performance.now()
      try {
        await runAgent({ workspace, prompt: project.prompt, history: [], model, mode, signal, emit, infer, check, pins: [] })
      } finally {
        row.ms = Math.round(performance.now() - start)
      }
      signal?.throwIfAborted()
      const changes = workspace.changes()
      if (!changes.length) throw Error('No staged edits')
      const syntax = await check(workspace)
      if (!syntax.ok) throw Error(syntax.detail)
      row.detail = grade(QuickJS, project, changes)
      row.passed = true
    } catch (error) {
      signal?.throwIfAborted()
      row.detail = String(error.message || error).slice(0, 240)
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 3 })
    }
    results.push(row)
  }
  return results
}
