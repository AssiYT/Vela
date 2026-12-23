import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { History } from '../server/history.mjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-history-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'history.json')
  const archives = () => fs.readdirSync(dir).filter(p => p.includes('.damaged-')).map(p => fs.readFileSync(path.join(dir, p)))
  return { dir, file, backup: file + '.bak', history: new History(file), archives }
}
const sample = name => ({
  projects: [{ id: 'p', name, root: 'example', threads: [{ id: 'thread', turns: [] }], pending: [], extra: { retain: true } }],
  active: 'p', modelsDir: 'models'
})
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))

test('history starts empty and keeps a private prior backup across changes and identical saves', t => {
  const { dir, file, backup, history } = fixture(t)
  assert.deepEqual(history.load(), { projects: [] })
  assert.equal(history.recovery, '')
  assert.deepEqual(fs.readdirSync(dir), [])
  const first = sample('École 🌤️'), second = sample('Next')
  history.save(first)
  assert.deepEqual(read(file), first)
  assert.deepEqual(read(backup), first)
  history.save(second)
  history.save(second)
  assert.deepEqual(read(backup), first)
  assert.deepEqual(new History(file).load(), second)
  assert.ok(!fs.readdirSync(dir).some(f => f.endsWith('.tmp')))
  if (process.platform !== 'win32') {
    for (const f of [file, backup]) assert.equal(fs.statSync(f).mode & 0o077, 0)
  }
})

test('opens a valid backup without mutating damaged bytes and archives them on the next save', t => {
  const { file, backup, history, archives } = fixture(t)
  const broken = Buffer.from('{"projects": [{"name": "partial')
  fs.writeFileSync(file, broken)
  fs.writeFileSync(backup, JSON.stringify(sample('Previous')))
  const recovered = history.load()
  assert.deepEqual(recovered, sample('Previous'))
  assert.match(history.recovery, /backup/)
  assert.deepEqual(fs.readFileSync(file), broken)
  assert.deepEqual(archives(), [])
  recovered.projects[0].name = 'Resumed'
  history.save(recovered)
  assert.deepEqual(read(backup), sample('Previous'))
  assert.deepEqual(archives(), [broken])
  assert.deepEqual(history.load(), sample('Resumed'))
  assert.equal(history.recovery, '')
})

test('older projects without thread or draft arrays are normalized only in memory', t => {
  const { file, history } = fixture(t)
  const old = { projects: [{ id: 'legacy', root: 'example', name: 'Existing', custom: true }] }
  fs.writeFileSync(file, JSON.stringify(old))
  assert.deepEqual(history.load().projects[0], { ...old.projects[0], threads: [], pending: [] })
  assert.equal(history.recovery, '')
  assert.deepEqual(read(file), old)
})

test('missing primary and malformed UTF-8 both recover from the last valid backup', t => {
  const { file, backup, history } = fixture(t)
  fs.writeFileSync(backup, JSON.stringify(sample('Safe')))
  assert.deepEqual(history.load(), sample('Safe'))
  assert.equal(fs.existsSync(file), false)
  const bad = Buffer.concat([Buffer.from('{"projects":[],"other":"'), Buffer.from([255]), Buffer.from('"}')])
  fs.writeFileSync(file, bad)
  assert.deepEqual(history.load(), sample('Safe'))
  assert.deepEqual(fs.readFileSync(file), bad)
})

test('both malformed histories are preserved even when JSON parsed with the wrong structure', t => {
  const { file, backup, history, archives } = fixture(t)
  const broken = ['{"projects":[{"threads":42}]}', '{"projects":"lost"}']
  fs.writeFileSync(file, broken[0])
  fs.writeFileSync(backup, broken[1])
  assert.deepEqual(history.load(), { projects: [] })
  assert.match(history.recovery, /could not read/)
  assert.deepEqual(archives(), [])
  history.save(sample('Restarted'))
  assert.deepEqual(archives().map(b => b.toString()).sort(), broken.sort())
  assert.deepEqual(read(file), sample('Restarted'))
  assert.deepEqual(read(backup), sample('Restarted'))
})

test('legacy temp file can restore an interrupted first save without displacing a valid primary', t => {
  const { file, backup, history } = fixture(t)
  fs.writeFileSync(file + '.tmp', '\ufeff' + JSON.stringify(sample('Interrupted')))
  const recovered = history.load()
  assert.deepEqual(recovered, sample('Interrupted'))
  assert.match(history.recovery, /interrupted/)
  history.save(sample('Next'))
  assert.deepEqual(history.load(), sample('Next'))
  fs.unlinkSync(file)
  assert.ok(fs.existsSync(backup))
  assert.deepEqual(history.load(), recovered)
})

test('an unreadable path or invalid save does not reset user data', t => {
  const { file, backup, history } = fixture(t)
  fs.mkdirSync(file)
  assert.throws(() => history.load(), /cannot safely open/)
  assert.throws(() => history.save(sample('A')), /cannot safely open/)
  fs.rmdirSync(file)
  history.save(sample('Working'))
  assert.throws(() => history.save({ projects: null }), /incomplete/)
  const cyclic = sample('Cycle')
  cyclic.loop = cyclic
  assert.throws(() => history.save(cyclic))
  assert.deepEqual(read(file), sample('Working'))
  assert.deepEqual(read(backup), sample('Working'))
})

test('stale instances and outside edits to either copy reject overwrites', t => {
  const { file, backup, history } = fixture(t)
  const other = new History(file)
  other.load()
  history.save(sample('A'))
  assert.throws(() => other.save(sample('Stale')), /another Vela session/)
  assert.deepEqual(other.load(), sample('A'))
  other.save(sample('B'))
  assert.throws(() => history.save(sample('C')), /another Vela session/)
  assert.deepEqual(read(file), sample('B'))
  assert.deepEqual(read(backup), sample('A'))
  fs.writeFileSync(backup, JSON.stringify(sample('External')))
  assert.throws(() => other.save(sample('C')), /another Vela session/)
  assert.deepEqual(read(backup), sample('External'))
})

test('an interrupted rename preserves a valid primary, releases the lock and permits retry', t => {
  const { dir, file, backup, history } = fixture(t)
  history.save(sample('A'))
  history.save(sample('B'))
  const rename = fs.renameSync
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file) throw Error('Simulated rename failure')
    return rename(from, to)
  })
  assert.throws(() => history.save(sample('C')), /Simulated rename failure/)
  fault.mock.restore()
  assert.deepEqual(read(file), sample('B'))
  assert.deepEqual(read(backup), sample('B'))
  assert.ok(!fs.readdirSync(dir).some(f => f.endsWith('.tmp')))
  history.save(sample('C'))
  assert.deepEqual(read(file), sample('C'))
})

test('an outside write during a save survives the final replacement check', t => {
  const { file, history } = fixture(t)
  history.save(sample('A'))
  const sync = fs.fsyncSync
  t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd)
    fs.writeFileSync(file, JSON.stringify(sample('External change')))
  })
  assert.throws(() => history.save(sample('B')), /another Vela session/)
  assert.deepEqual(read(file), sample('External change'))
})

test('concurrent processes starting from the same revision cannot both commit', { timeout: 15000 }, async t => {
  const { file, backup, history } = fixture(t)
  history.save(sample('Original'))
  const moduleUrl = new URL('../server/history.mjs', import.meta.url).href
  const program = [
    "const { History } = await import(process.argv[1])",
    "const writer = new History(process.argv[2])",
    "const state = writer.load()",
    "state.projects[0].name = process.argv[3]",
    "console.log('ready')",
    "for await (const chunk of process.stdin) break",
    "try { writer.save(state) } catch (e) { if (!e.message.includes('another Vela session')) throw e; process.exitCode = 2 }"
  ].join('\n')
  const children = ['One', 'Two'].map(name => spawn(process.execPath, ['--input-type=module', '-e', program, moduleUrl, file, name],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] }))
  t.after(() => { for (const child of children) if (child.exitCode === null) child.kill() })
  const ended = children.map(c => once(c, 'exit').then(([code]) => code))
  await Promise.all(children.map(c => once(c.stdout, 'data')))
  for (const child of children) child.stdin.end('go')
  assert.deepEqual((await Promise.all(ended)).sort(), [0, 2])
  assert.ok(['One', 'Two'].includes(read(file).projects[0].name))
  assert.deepEqual(read(backup), sample('Original'))
})
