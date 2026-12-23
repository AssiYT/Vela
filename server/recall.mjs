import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { quotedPhrases } from './workspace.mjs'

const hash = text => createHash('sha256').update(text).digest('hex')
const kinds = new Set(['note', 'applied', 'request'])
const limitOf = (n, fallback) => Number.isSafeInteger(n) ? Math.min(100, Math.max(0, n)) : fallback
const tokenPattern = /(?:AKIA|ASIA)[A-Z0-9]{16}|\b(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|sk[-_]|rk_live_|AIza|npm_|pypi-|hf_|pat_|sb_secret_)[\w-]{10,}|eyJ[\w-]{5,}\.[\w-]+\.[\w-]+/i
const secretField = /(?:api[_ -]?key|secret(?:[_ -]?access[_ -]?key)?|pass(?:word|wd|phrase)|private[_ -]?key|token|authorization|cookie|credentials?|session[_ -]?id)["']?\s*(?:[:=]|\bis\b)/i
const secretValue = /-----BEGIN [\w ]*PRIVATE KEY|\b(?:bearer|basic)\s+[\w+/.=-]{8,}|:\/\/[^/\s@]+:[^/\s@]+@|\b[\w+=-]{48,}/i
const sensitive = text => tokenPattern.test(text) || secretField.test(text) || secretValue.test(text)
const sourceLine = /^(?:[{\[<>}]|diff --git|@@ |[+-]{3} |at \S+\s*\(|(?:export\s+)?(?:import|function|const|let|var|class|async function|def)\s+\S+|(?:return|throw)\s+.*;|[\w$]+(?:\.[\w$]+)+\s*\(|["'][\w.-]+["']\s*:|\w+\s*=\s*['"`])/
const clean = s => s.normalize('NFKC').replace(/[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '')

function identifier(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 ||
      /[\p{Cc}\p{Cf}]/u.test(value) || !value.isWellFormed() || sensitive(value)) {
    throw Error('Invalid memory identifier.')
  }
  return value
}

// Keep prose only. Drop entire sensitive lines before truncation, indexing or writing.
// The remaining text is untrusted data, even when it came from an explicit note.
function prose(raw, manual) {
  if (typeof raw !== 'string' || raw.length > 64000 || !raw.isWellFormed()) throw Error('Invalid memory text.')
  const kept = []
  let fence = '', privateKey = false, skipValue = false
  for (const line of clean(raw).split(/\r\n?|\n/)) {
    const text = line.trim()
    if (!text) continue
    if (/^(?:Selected preview element \(untrusted descriptive data\):|<untrusted_preview_errors>)/i.test(text)) break
    if (privateKey || /-----BEGIN [\w ]*PRIVATE KEY/i.test(text)) {
      privateKey = !/-----END [\w ]*PRIVATE KEY/i.test(text)
      continue
    }
    if (skipValue || sensitive(text)) {
      skipValue = !skipValue && /[:=]\s*$/u.test(text)
      continue
    }
    const marker = text.match(/^(?:\x60{3,}|~{3,})/)?.[0]
    if (marker) { if (!fence) fence = marker; else if (marker.startsWith(fence)) fence = ''; continue }
    if (fence) continue
    if (sourceLine.test(text)) {
      if (!manual) break // An unfenced paste may continue into arbitrary source or log lines.
      continue
    }
    kept.push(text.replace(/\s+/g, ' '))
  }
  const body = kept.join('\n')
  if (manual && !body) throw Error('Enter a note without source code or credentials.')
  if (manual && body.length > 2000) throw Error('Keep notes under 2,000 characters.')
  return manual ? body : body.slice(0, 800).replace(/[\ud800-\udbff]$/, '')
}

function fileLinks(values) {
  const paths = new Set()
  let bytes = 0
  for (const p of Array.isArray(values) ? values.slice(0, 100) : []) {
    if (typeof p !== 'string' || !p || p.length > 512 || !p.isWellFormed() || sensitive(clean(p)) ||
        /[\\:*?"<>|\p{Cc}\p{Cf}]/u.test(p) || p.split('/').some(s => !s || /^[.\s]|[. ]$/.test(s)) ||
        /(?:^|[-_./ ])(?:env|secrets?|credentials?|private[-_]?keys?|passwords?|tokens?|api[-_]?keys?|service[-_]?account|id_rsa|id_ed25519|kubeconfig)(?:$|[-_./ ])|(?:^|\/)(?:auth|config\.auth|keys?)\.(?:json|txt|ya?ml|ini)$/i.test(p)) continue
    if (paths.has(p)) continue
    bytes += Buffer.byteLength(p)
    if (bytes > 2048 || paths.size >= 32) break
    paths.add(p)
  }
  return [...paths]
}

const common = new Set('a an and are as at be by can do for from how i in into is it me my of on or please that the this to we with you add fix make update use src js jsx ts tsx css html json'.split(' '))
function tokens(text, promptSymbols) {
  const exact = new Set(), parts = new Set()
  for (const word of text.match(/[\p{L}\p{N}]+(?:[_-][\p{L}\p{N}]+)*/gu) || []) {
    if (word.length > 96) continue
    const key = word.toLowerCase().replace(/[-_]/g, '')
    if (!common.has(key)) {
      exact.add(key)
      // Only code-shaped names already inside the query term budget can
      // promote a saved rule. Plain words and hyphenated prose stay neutral.
      if (promptSymbols && promptSymbols.size<3 && exact.size<=24 && key.length>=5 &&
          !word.includes('-') && /\p{Ll}\p{Lu}|\p{Lu}\p{Lu}\p{Ll}|\p{L}_\p{L}/u.test(word)) promptSymbols.add(key)
    }
    const split = word.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    for (const part of split.toLowerCase().split(/[-_ ]/)) {
      if (part !== key && !common.has(part)) parts.add(part)
    }
  }
  return { exact: [...exact], parts: [...parts], all: [...new Set([...exact, ...parts])] }
}

const fields = 'id, kind, text, paths, thread, pinned, time'
function record(row) {
  const { id, kind, text, paths, thread, pinned, time } = row
  return { id, kind, text, paths: JSON.parse(paths), ...(thread ? { thread } : {}), pinned: !!pinned, time }
}

// FTS stores distinct words, so their presence alone cannot establish
// adjacency or order. Verify the quoted text against a short list of pins.
function phrasePin(sql,scope,project,omit,query,terms) {
  const clauses=[],phrases=[]
  for(const text of quotedPhrases(query).slice(0,2)){
    const words=tokens(text).exact
    if(words.length<2||!words.every(w=>terms.includes(w)))continue
    clauses.push('('+words.map(w=>'"'+w+'"').join(' AND ')+')')
    phrases.push(text.trim().replace(/\s+/gu,' ').replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
  }
  if(!clauses.length)return
  const match=scope+'symbols:('+clauses.join(' OR ')+')'
  const literal=new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])(?:'+phrases.join('|')+')(?![\\p{L}\\p{M}\\p{N}_])','iu')
  return sql.pinMatches.all(match,project,omit,omit,12).find(row=>literal.test(row.text.replace(/\s+/gu,' ')))
}

// Repeated short requests can outscore a newer, more detailed approval.
// Only narrow the search if one specific symbol fills a page of history
// and its latest approval still points at a file found by the source index.
function recurring(sql,scope,project,omit,room,symbol,exact,terms,any,currentFiles) {
  if (room<3) return
  const field = words => '{symbols fragments files}:'+any(words)
  const volume = (query,cap=48) => sql.volume.get(scope+query,cap).n
  const match = 'symbols:"'+symbol+'"'
  if (volume(match,room)<room || volume(field([symbol]),512)===512) return
  const current = sql.approved.get(scope+match,project,omit,omit)
  if (!current || !JSON.parse(current.paths).some(path=>currentFiles.includes(path))) return

  // Restrict ranking to matches on the identifier or a less common term.
  // Keep the full query in the score and fall back if fewer rows qualify.
  const common = new Set(terms.filter(w=>w!==symbol && volume(field([w]))===48))
  const broad = field(terms)
  const sparse = field(terms.filter(w=>!common.has(w)))
  const query = common.size ? sparse+' AND '+broad : broad
  const ranked = sql.search.all(scope+query,project,0,omit,omit,room)
  if (ranked.length!==room) return
  const choices = [current]

  // Two common words can form a rare phrase such as "transit authority".
  // Require additional evidence before promoting one contextual exception.
  const phrases = []
  for (let i=1;i<Math.min(12,exact.length);i++) {
    const a=exact[i-1], b=exact[i]
    if (!common.has(a) || !common.has(b)) continue
    const phrase = 'symbols:"'+a+' '+b+'"'
    const count = volume(phrase)
    if (count && count<48) phrases.push(phrase)
  }
  if (phrases.length) {
    const local = sql.search.get(scope+'('+phrases.join(' OR ')+') AND '+broad,project,0,omit,omit,1)
    if (local) {
      const evidence = new Set(tokens(local.text).exact)
      if (evidence.has(symbol) || exact.slice(0,24).filter(k=>k.length>2 && evidence.has(k)).length>=3) choices.push(local)
    }
  }
  const unique = new Map([...choices,...ranked].map(row=>[row.id,row]))
  return [...unique.values()].slice(0,room)
}

export class Recall {
  #db
  #sql
  static requestText(raw) { return prose(raw, false) }
  constructor(dataDir) {
    mkdirSync(dataDir, { recursive: true })
    const db = this.#db = new DatabaseSync(join(dataDir, 'recall.sqlite'))
    db.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS memories (
        seq INTEGER PRIMARY KEY, project TEXT NOT NULL, id TEXT NOT NULL,
        kind TEXT NOT NULL, text TEXT, paths TEXT, thread TEXT,
        pinned INTEGER NOT NULL, time INTEGER NOT NULL, UNIQUE(project, id)
      );
      CREATE INDEX IF NOT EXISTS recent ON memories(project, time DESC, seq DESC) WHERE text IS NOT NULL;
      CREATE INDEX IF NOT EXISTS pins ON memories(project, time DESC, seq DESC) WHERE pinned = 1;
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_search USING fts5(
        scope, symbols, fragments, files, content='', contentless_delete=1
      );
      INSERT INTO memory_search(memory_search, rank) VALUES('secure-delete', 1);
      CREATE TRIGGER IF NOT EXISTS drop_old_terms AFTER UPDATE ON memories WHEN OLD.text IS NOT NULL
      BEGIN DELETE FROM memory_search WHERE rowid = OLD.seq; END;
    `)
    // A forgotten ID remains as a tombstone so a later history import cannot recreate it.
    const forget = 'UPDATE memories SET text=NULL, paths=NULL, thread=NULL, pinned=0, time=0 WHERE project=? AND text IS NOT NULL'
    this.#sql = {
      get: db.prepare(`SELECT ${fields} FROM memories WHERE project=? AND id=?`),
      put: db.prepare(`INSERT INTO memories(project, ${fields}) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(project,id) DO UPDATE SET text=excluded.text, paths=excluded.paths,
          thread=excluded.thread, pinned=excluded.pinned, time=excluded.time RETURNING seq`),
      index: db.prepare('INSERT INTO memory_search(rowid,scope,symbols,fragments,files) VALUES(?,?,?,?,?)'),
      latest: db.prepare(`SELECT ${fields} FROM memories WHERE project=? AND text IS NOT NULL ORDER BY time DESC, seq DESC LIMIT ?`),
      pins: db.prepare(`SELECT ${fields} FROM memories WHERE project=? AND pinned=1 AND (? IS NULL OR thread IS NOT ?) ORDER BY time DESC, seq DESC LIMIT ?`),
      acronym: db.prepare(`SELECT ${fields} FROM memories WHERE project=? AND text IS NOT NULL AND (? IS NULL OR thread IS NOT ?)
        AND (' ' || lower(text) || ' ') GLOB ? ORDER BY pinned DESC, time DESC, seq DESC LIMIT ?`),
      volume: db.prepare('SELECT count(*) AS n FROM (SELECT rowid FROM memory_search WHERE memory_search MATCH ? LIMIT ?)'),
      approved: db.prepare(`SELECT ${fields} FROM memory_search JOIN memories ON seq=memory_search.rowid
        WHERE memory_search MATCH ? AND project=? AND pinned=0 AND kind='applied' AND text IS NOT NULL AND (? IS NULL OR thread IS NOT ?)
        ORDER BY time DESC, seq DESC LIMIT 1`),
      pinMatches: db.prepare(`SELECT ${fields} FROM memory_search JOIN memories ON seq=memory_search.rowid
        WHERE memory_search MATCH ? AND project=? AND pinned=1 AND kind='note' AND text IS NOT NULL AND (? IS NULL OR thread IS NOT ?)
        ORDER BY time DESC, seq DESC LIMIT ?`),
      search: db.prepare(`SELECT ${fields} FROM memory_search JOIN memories ON seq=memory_search.rowid
        WHERE memory_search MATCH ? AND project=? AND (pinned=0 OR ?=1) AND text IS NOT NULL AND (? IS NULL OR thread IS NOT ?)
        ORDER BY pinned DESC, bm25(memory_search,0,8,1,5), time DESC, seq DESC LIMIT ?`),
      remove: db.prepare(forget+' AND id=?'), clear: db.prepare(forget),
      removeNote: db.prepare(forget+" AND id=? AND kind='note' AND text=? AND pinned=?"),
      count: db.prepare('SELECT count(*) AS n FROM memories WHERE project=? AND text IS NOT NULL')
    }
  }

  put(projectId, item) {
    const project = identifier(projectId)
    const { kind, time = Date.now() } = item || {}
    if (!kinds.has(kind) || !Number.isSafeInteger(time) || time < 0) throw Error('Invalid memory kind or time.')
    const manual = kind === 'note'
    const description = prose(item.text, manual)
    if (!description) return null
    const thread = item.thread == null ? null : identifier(item.thread)
    const paths = fileLinks(item.paths)
    const id = item.id == null ? (manual ? randomUUID() : kind + ':' + hash(JSON.stringify([thread, item.time, description, paths])).slice(0, 32)) : identifier(item.id)
    const db = this.#db, sql = this.#sql
    db.exec('BEGIN IMMEDIATE')
    try {
      const old = sql.get.get(project, id)
      if (old && old.text !== null && old.kind !== kind) throw Error('Memory kind cannot be changed.')
      if (old && (old.text === null || !manual)) {
        const saved = old.text === null ? null : record(old)
        db.exec('COMMIT')
        return saved
      }
      if (manual && item.expectedNote &&
          (old?.text !== item.expectedNote.text || !!old?.pinned !== item.expectedNote.pinned))
        throw Error('This note changed in another tab. Review the latest version before saving.')
      const pinned = manual && (item.pinned === undefined ? !!old?.pinned : item.pinned === true)
      const links = item.paths === undefined && old ? old.paths : JSON.stringify(paths)
      // History backups can predate a deletion. Link an Apply only to a
      // live request from this project, under the same SQLite write lock.
      const request = kind==='applied' && item.request ? sql.get.get(project,identifier(item.request)) : null
      const origin = request?.kind==='request' && request.text ? request : null
      const text = origin?.text ?? description
      const source = origin ? origin.thread : item.thread === undefined && old ? old.thread : thread
      const { seq } = sql.put.get(project, id, kind, text, links, source, Number(pinned), time)
      const words = tokens(text)
      sql.index.run(seq, 'p'+hash(project), words.exact.join(' '), words.parts.join(' '), tokens(JSON.parse(links).join(' ')).all.join(' '))
      const saved = record({ id, kind, text, paths: links, thread: source, pinned, time })
      db.exec('COMMIT')
      return saved
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  find(projectId, query, { limit, excludeThread, prioritizeSymbols=false, matchesOnly=false, currentFiles } = {}) {
    const project = identifier(projectId)
    const n = limitOf(limit, 6)
    const omit = excludeThread == null ? null : identifier(excludeThread)
    // The memory panel searches pins by relevance. The model still receives
    // its usual pinned rules even when the prompt contains no matching terms.
    const pinned = matchesOnly ? [] : this.#sql.pins.all(project, omit, omit, n).map(record)
    if (!n || typeof query !== 'string' || (pinned.length === n && !prioritizeSymbols)) return pinned
    const symbols = prioritizeSymbols && !matchesOnly ? new Set() : null
    const prompt = clean(query.slice(0,4096))
    const parsed = tokens(prompt,symbols)
    const terms = parsed.all.slice(0,24)
    const literal = matchesOnly ? query.trim().toLowerCase() : ''
    // These common code terms are deliberately absent from the model index.
    if (!terms.length && /^(?:css|html|js|jsx|ts|tsx|json|src)$/.test(literal))
      return this.#sql.acronym.all(project,omit,omit,'*[^a-z0-9]'+literal+'[^a-z0-9]*',n).map(record)
    if (!terms.length) return pinned
    // MATCH has its own parser. Only quoted word tokens enter the expression.
    const scope = 'scope:"p'+hash(project)+'" AND '
    const any = words => '('+words.map(t=>'"'+t+'"').join(' OR ')+')'
    if (pinned.length && symbols) {
      // One promotion only. A matching code symbol outranks a quoted phrase.
      const symbol = symbols.size ? this.#sql.pinMatches.get(scope+'symbols:'+any([...symbols]),project,omit,omit,1) : null
      const hit = symbol ?? phrasePin(this.#sql,scope,project,omit,prompt,terms)
      if (hit && hit.id !== pinned[0].id) {
        const index = pinned.findIndex(row=>row.id===hit.id)
        if (index >= 0) pinned.splice(index,1)
        pinned.unshift(record(hit))
        if (pinned.length > n) pinned.pop()
      }
    }
    if (pinned.length === n) return pinned
    // In panel searches, exact identifiers should survive a page full of
    // partially matching pins. Retain fragment search if no exact match exists.
    if (matchesOnly && terms.length>1 && terms[0]===literal.replace(/[-_]/g,'')) {
      const exact = this.#sql.search.all(scope+'{symbols files}:'+any([terms[0]]),project,1,omit,omit,n)
      if (exact.length) return exact.map(record)
    }
    if (symbols?.size===1 && pinned.length<=3 && Array.isArray(currentFiles) && currentFiles.length) {
      const top = recurring(this.#sql,scope,project,omit,n-pinned.length,[...symbols][0],parsed.exact,terms,any,currentFiles)
      if (top) return pinned.concat(top.map(record))
    }
    const match = scope+'{symbols fragments files}:'+any(terms)
    return pinned.concat(this.#sql.search.all(match, project, Number(matchesOnly), omit, omit, n - pinned.length).map(record))
  }

  latest(projectId, limit = 50) { return this.#sql.latest.all(identifier(projectId), limitOf(limit, 50)).map(record) }
  remove(projectId, id, expectedNote) {
    const project = identifier(projectId), key = identifier(id)
    if (!expectedNote) return this.#sql.remove.run(project, key).changes > 0
    // Compare and forget under the same write lock, even across sessions.
    if (!this.#sql.removeNote.run(project, key, expectedNote.text, Number(expectedNote.pinned)).changes)
      throw Error('This note changed or was removed in another tab. Review the latest version before deleting.')
    return true
  }
  clear(projectId) { return this.#sql.clear.run(identifier(projectId)).changes }
  count(projectId) { return this.#sql.count.get(identifier(projectId)).n }
  close() { if (this.#db.isOpen) this.#db.close() }
}
