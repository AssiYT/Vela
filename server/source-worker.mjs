import { parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { posix } from 'node:path'
import { sourceWorkspace, term, tokens, parts } from './source-index.mjs'

// Bound each field independently. A generated blob cannot crowd out the
// filename, a declaration at the end of the file or a short user-facing label.
function postings(file, text, stats) {
  const keys = new Set(), digests = new Map()
  let truncated = false
  function add(kind, word) {
    if (!word || word.length > 240) return
    let key = digests.get(word)
    if (!key) { key = term(word); digests.set(word, key) }
    keys.add(kind + key)
  }
  function symbol(kind, name) {
    add(kind, name)
    for (const part of parts(name)) add(kind, part)
  }
  add('p',file)
  add('p',posix.basename(file))
  for (const name of tokens(file)) symbol('p', name)
  const definitions = /\b(?:function(?:\s*\*)?|class|interface|enum|trait|def|func|fn|const|let|var|type|struct|void|fun|sub|proc|module)\s+([\p{L}_$][\p{L}\p{M}\p{N}_$]{0,95})/gu
  for (const [,name] of text.matchAll(definitions)) {
    symbol('d',name)
    if (keys.size > 768) { truncated = true; break }
  }
  const imports = /\b(?:from\s+|import(?:\s*\()?\s*|require\s*\(\s*)["']([\w./@-]{1,240})["']|\b(?:from|import)\s+([\w.]{2,96})/g
  for (const [,spec,module] of text.matchAll(imports)) {
    for (const name of tokens(spec || module)) symbol('i',name)
    if (keys.size > 1024) { truncated = true; break }
  }
  const labels = /"([^"\n]{1,140})"|'([^'\n]{1,140})'|`([^`\n]{1,140})`|>([^<>\n]{1,140})</g
  for (const [,double, single, literal, label] of text.matchAll(labels)) {
    const value = double || single || literal || label
    const words = tokens(value)
    if (words.length > 12) continue
    add('l',words.join(' '))
    for (let i=0; i+1<words.length; i++) add('l',words[i]+' '+words[i+1])
    if (keys.size > 1536) { truncated = true; break }
  }
  for (const name of tokens(text)) {
    if (name.length >= 2 && name.length <= 96) add('r',name)
    if (keys.size > 3072) { truncated = true; break }
  }
  if (truncated) stats.truncated++
  return [...keys].join(' ')
}

function scan(db, w, state) {
  const start = Date.now()
  const stats = {files:0, changed:0, reused:0, removed:0, skipped:0, truncated:0, limited:false, updatedAt:null}
  db.exec(`
    PRAGMA trusted_schema=OFF;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA temp_store=MEMORY;
    CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY, root TEXT, stats TEXT);
    CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, path TEXT UNIQUE, stamp TEXT);
    CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(
      keys, content='', contentless_delete=1, detail=none, tokenize='ascii'
    );
    BEGIN IMMEDIATE;
  `)
  const save = db.prepare('INSERT OR REPLACE INTO meta VALUES (1,?,?)')
  const priorSnapshot = db.prepare('SELECT root,stats FROM meta WHERE id=1').get()
  if (priorSnapshot?.root !== w.root || !JSON.parse(priorSnapshot.stats)?.updatedAt) {
    db.exec("INSERT INTO words(words) VALUES ('delete-all'); DELETE FROM files")
  }
  // Only ids live in the transient set. Unchanged files cost a stat and
  // a lookup. Content that becomes unreadable is dropped with deleted files.
  db.exec('CREATE TEMP TABLE stale(id INTEGER PRIMARY KEY); INSERT INTO stale SELECT id FROM files')
  const prior = db.prepare('SELECT id, stamp FROM files WHERE path=?')
  const keep = db.prepare('DELETE FROM stale WHERE id=?')
  const put = db.prepare('INSERT INTO files(path,stamp) VALUES (?,?)')
  const update = db.prepare('UPDATE files SET stamp=? WHERE id=?')
  const remove = db.prepare('DELETE FROM words WHERE rowid=?')
  const index = db.prepare('INSERT INTO words(rowid,keys) VALUES (?,?)')
  const entries = w.indexEntries()
  // Keep the entire refresh in one WAL transaction. The previous index stays
  // searchable throughout a scan, even if a pause or crash interrupts it.
  for (let count=0;; count++) {
    if (Atomics.load(state,0)) return
    const entry = entries.next()
    if (entry.done) { stats.limited = !!entry.value?.limited; break }
    if (count && !(count % 512)) parentPort.postMessage({scanned:count})
    const {path,stamp} = entry.value
    if (/(?:^|\/)(?:private|appdata)\//i.test(path)) continue
    const before = prior.get(path)
    if (before?.stamp === stamp) {
      keep.run(before.id)
      stats.reused++
    } else {
      let text
      try {
        text = w.read(path)
        if (w.indexStamp(path) !== stamp) { stats.skipped++; continue }
      } catch { stats.skipped++; continue }
      const keys = postings(path, text, stats)
      if (before) {
        keep.run(before.id)
        remove.run(before.id)
        update.run(stamp,before.id)
      }
      index.run(before?.id ?? put.run(path,stamp).lastInsertRowid, keys)
      stats.changed++
    }
    stats.files++
  }
  db.exec('DELETE FROM words WHERE rowid IN (SELECT id FROM stale)')
  stats.removed = Number(db.prepare('DELETE FROM files WHERE id IN (SELECT id FROM stale)').run().changes)
  stats.updatedAt = Date.now()
  stats.durationMs = stats.updatedAt - start
  save.run(w.root,JSON.stringify(stats))
  if (Atomics.compareExchange(state,0,0,2) !== 0) return
  db.exec('COMMIT')
  return stats
}

const {file, root, data, state} = workerData
const w = sourceWorkspace(root, data)
// FTS segment merges can temporarily set SQLite's last_insert_rowid above
// Number.MAX_SAFE_INTEGER. Keep all write results lossless until presentation.
const db = new DatabaseSync(file, {timeout:1000, readBigInts:true})
try {
  const stats = scan(db,w,state)
  if (stats) parentPort.postMessage({stats, done:true})
} finally {
  if (db.isTransaction) db.exec('ROLLBACK')
  db.close()
}
