import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const digest = data => data === null ? null : createHash('sha256').update(data).digest('hex')
const stale = () => Error('History changed in another Vela session. Reopen Vela before saving more changes.')
function stamp(file) {
  const s = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false })
  return s ? [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join(':') : null
}
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const optionalText = value => value == null || typeof value === 'string'
const records = value => value == null || (Array.isArray(value) && value.every(object))
const turn = row => object(row) && optionalText(row.prompt) && optionalText(row.answer) &&
  records(row.tools) && records(row.stats)
const change = row => object(row) && typeof row.path === 'string' &&
  optionalText(row.before) && typeof row.after === 'string'
const valid = state => object(state) && Array.isArray(state.projects) &&
  state.projects.every(p => object(p) &&
    (p.pending === undefined || (Array.isArray(p.pending) && p.pending.every(change))) &&
    (p.threads === undefined || (Array.isArray(p.threads) && p.threads.every(t => object(t) && Array.isArray(t.turns) && t.turns.every(turn)))))

function read(file) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!info) return null
  if (!info.isFile() || info.nlink !== 1) throw Error('Vela cannot safely open a linked or non-file history. Your history was left untouched.')
  return fs.readFileSync(file)
}

function decode(data) {
  if (data === null) return null
  try {
    const state = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
    if (!valid(state)) return null
    // Older projects can predate threads or draft persistence. Normalize only
    // missing fields in memory and leave the original bytes intact on load.
    for (const project of state.projects) {
      project.threads ??= []
      project.pending ??= []
      for (const thread of project.threads) for (const row of thread.turns) {
        row.prompt ??= ''
        row.answer ??= ''
        row.tools ??= []
        row.stats ??= []
      }
    }
    return state
  } catch { return null }
}

// The temporary file stays in the destination directory. A failed write never
// truncates the previous copy, and a failed rename never deletes the target.
function replace(file, bytes, expected = null) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  const fd = fs.openSync(tmp, 'wx', 0o600)
  try {
    try {
      fs.writeFileSync(fd, bytes)
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    if (stamp(file) !== expected) throw stale()
    fs.renameSync(tmp, file)
  } catch (error) {
    // A successful rename already consumed the temporary file. On failure,
    // cleanup is best effort so callers still see the original write error.
    try { fs.rmSync(tmp, { force: true }) } catch {}
    throw error
  }
}

function snapshot(bytes, good) {
  return { hash: digest(bytes), good }
}

export class History {
  #file
  #backup
  #current = snapshot(null, false)
  #previous = snapshot(null, false)
  #interrupted = null
  recovery = ''

  constructor(filePath) {
    this.#file = path.resolve(filePath)
    this.#backup = this.#file + '.bak'
  }

  load() {
    this.recovery = ''
    this.#interrupted = null
    const current = read(this.#file), previous = read(this.#backup)
    const state = decode(current), backup = decode(previous)
    this.#current = snapshot(current, !!state)
    this.#previous = snapshot(previous, !!backup)
    if (state) return state
    if (backup) {
      this.recovery = 'Vela opened the previous history backup. Your most recent changes may be missing. Any damaged original will be kept separately.'
      return backup
    }
    // Older versions wrote this file just before replacing history.json.
    const temporary = read(this.#file + '.tmp')
    const pending = decode(temporary)
    if (pending) {
      this.#interrupted = temporary
      this.recovery = 'Vela recovered your history from an interrupted save. The original files have been kept.'
      return pending
    }
    if (current !== null || previous !== null || temporary !== null) {
      this.recovery = 'Vela could not read your history. Your project folders are unchanged. Damaged history files will be kept separately when you save.'
    }
    return { projects: [] }
  }

  save(state) {
    if (!valid(state)) throw Error('Cannot save incomplete Vela history.')
    const bytes = Buffer.from(JSON.stringify(state))
    const file = this.#file, backup = this.#backup
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    // An empty SQLite file provides an OS-backed writer lock released on crash.
    // JSON stays in the private profile, outside this coordination file.
    const lock = new DatabaseSync(file + '.lock')
    try {
      lock.exec('PRAGMA busy_timeout = 1500; BEGIN IMMEDIATE')
      const before = stamp(file), beforeBackup = stamp(backup)
      const current = read(file), previous = read(backup)
      if (digest(current) !== this.#current.hash || digest(previous) !== this.#previous.hash) throw stale()
      if (current?.equals(bytes) && this.#previous.good) return
      if (current && !this.#current.good) replace(file + '.damaged-' + randomUUID(), current)
      if (previous && !this.#previous.good) replace(backup + '.damaged-' + randomUUID(), previous)

      // When recovering, retain the known good backup until a new primary is durable.
      const prior = this.#current.good ? current : this.#previous.good ? null : this.#interrupted ?? bytes
      if (prior && !previous?.equals(prior)) {
        replace(backup, prior, beforeBackup)
        this.#previous = snapshot(prior, true)
      }
      if (!current?.equals(bytes)) replace(file, bytes, before)
      this.#current = snapshot(bytes, true)
      this.#interrupted = null
    } finally { lock.close() }
  }
}
