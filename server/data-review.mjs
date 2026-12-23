// Draft diagnostics are visible in chat. Report counts and positions only,
// never field names, IDs, cell contents or a parser's input excerpt.
const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's')
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const blank = value => value == null || (typeof value === 'string' && !value.trim())
const identifier = key => /^(?:_?id|uuid|sku|key|[a-z]+[ _-]id)$/i.test(key) || /^[A-Za-z][a-z]+I[dD]$/.test(key)
const limit = 'Data review skipped for this large table. Check the records before applying.'

// Keep physical line numbers even when a quoted field spans multiple lines.
function table(text, separator) {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const rows = []
  let i = 0, line = 1, cells = 0
  while (i < s.length) {
    if (s[i] === '\n') { line++; i++; continue }
    const start = line, row = []
    for (;;) {
      if (++cells > 120000 || row.length >= 2048 || rows.length > 32000) return { error:limit }
      if (s[i] === '"') {
        const from = ++i, opening = line
        while (i < s.length) {
          if (s[i] === '"') {
            if (s[i+1] !== '"') break
            i++
          } else if (s[i] === '\n') line++
          i++
        }
        if (i === s.length) return { error:`Line ${opening} has an unclosed quote. Later rows may run together.` }
        row.push(s.slice(from, i++).replaceAll('""', '"'))
        if (i < s.length && s[i] !== separator && s[i] !== '\n')
          return { error:`Line ${line} has text after a closing quote. Check the separator or double any quotes inside the cell.` }
      } else {
        const from = i
        while (i < s.length && s[i] !== separator && s[i] !== '\n') {
          if (s[i] === '"') return { error:`Line ${line} has a stray quote. Quote the whole cell and double any quotes inside it.` }
          i++
        }
        row.push(s.slice(from, i))
      }
      if (s[i] !== separator) break
      i++
    }
    if (rows.length && row.length !== rows[0].length)
      return { error:`The row starting on line ${start} has ${count(row.length, 'column')}. Expected ${rows[0].length}. Check for missing or extra separators.` }
    rows.push(row)
    i++
    line++
  }
  return { rows }
}

function tally(rows) {
  const fields = new Map()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!fields.has(key)) fields.set(key, { present:0, filled:0 })
      const field = fields.get(key)
      field.present++
      if (!blank(row[key])) field.filled++
    }
  }
  return fields
}

function compare(old, next, notes) {
  const fewer = Math.max(0, old.length - next.length)
  if (fewer) notes.push(`Record count fell from ${old.length} to ${next.length}.`)
  if (!old.length || !next.length) return

  // Match by a stable unique identifier when available. Never pair by row
  // number, since a sort would otherwise look like a series of deletions.
  const keys = Object.keys(old[0]).filter(identifier)
  const key = keys.find(k => /^_?id$/i.test(k)) ?? keys[0]
  const id = row => Object.hasOwn(row, key) ? row[key] : null
  const usable = v => typeof v === 'string' ? !!v.trim() : Number.isSafeInteger(v)
  let lost = 0, cleared = 0, firstLoss
  function compareFields(row, now, position, depth=0) {
    for (const name of Object.keys(row)) {
      if (!Object.hasOwn(now, name)) lost++
      else if (!blank(row[name]) && blank(now[name])) cleared++
      else {
        if (depth < 4 && record(row[name]) && record(now[name]))
          compareFields(row[name], now[name], position, depth+1)
        continue
      }
      firstLoss ??= position
    }
  }
  if (key && old.every(r => usable(id(r))) && new Set(old.map(id)).size === old.length && next.some(r => usable(id(r)))) {
    const byId = new Map()
    let duplicate = false
    for (const [index,row] of next.entries()) {
      if (!usable(id(row))) continue
      if (byId.has(id(row))) {
        duplicate = true
        byId.set(id(row), null)
      } else byId.set(id(row), index)
    }
    let missing = 0, firstMissing
    for (const [index,row] of old.entries()) {
      const position = byId.get(id(row))
      if (position === undefined) { missing++; firstMissing ??= index+1; continue }
      if (position === null) continue
      compareFields(row, next[position], position+1)
    }
    if (missing > fewer) notes.push(`${count(missing, 'original ID')} missing or changed.`)
    if (missing) notes.push(`Check original record ${firstMissing}.`)
    if (duplicate) notes.push('Repeated IDs could cause one record to overwrite another.')
  } else if (old.length === 1 && next.length === 1) {
    compareFields(old[0], next[0])
  } else {
    // Without an ID only report decreases that row removals cannot explain.
    const current = tally(next)
    for (const [name, field] of tally(old)) {
      const now = current.get(name)
      const gone = Math.max(0, field.present - (now?.present ?? 0) - fewer)
      lost += gone
      cleared += Math.max(0, field.filled - (now?.filled ?? 0) - fewer - gone)
    }
  }
  if (lost) notes.push(`${count(lost, 'field')} removed or renamed.`)
  if (cleared) notes.push(`${count(cleared, 'previously filled field')} now empty.`)
  if (firstLoss) notes.push(`Check draft record ${firstLoss}.`)
}

function reviewTable(before, after, separator, notes) {
  const draft = table(after, separator)
  if (draft.error) { notes.push(draft.error); return }
  if (!before) return
  const prior = table(before, separator)
  if (prior.error) {
    if (prior.error === limit) notes.push(limit)
    return
  }
  const [a = [], ...old] = prior.rows, [b = [], ...next] = draft.rows
  const fields = new Set(b)
  // The first row can itself be data in a headerless file. Compare names
  // only with evidence of a shared header or an explicit identifier.
  const shared = a.filter(name => fields.has(name))
  const header = new Set(a).size === a.length && a.every(k => k.length <= 128 && k.trim()) &&
    (a.some(identifier) || (shared.length && a.every(k => /\p{L}/u.test(k)) && !next.some(row => {
      const cells = new Set(row)
      return a.every(v => cells.has(v))
    })))
  const removed = header ? a.length - shared.length : Math.max(0, a.length - b.length)
  if (removed) {
    notes.push(`${count(removed, 'column')} removed or renamed.`)
    if (header) notes.push(`Check original column ${a.findIndex(name => !fields.has(name))+1}.`)
  }
  if (header && fields.size < b.length) notes.push('Repeated column names can hide values when importing this file.')
  if (!header || fields.size < b.length) {
    if (prior.rows.length > draft.rows.length) notes.push(`Row count fell from ${prior.rows.length} to ${draft.rows.length}.`)
    return
  }
  const records = (names, rows) => {
    const selected = new Set(shared)
    return rows.map(row => {
      const out = Object.create(null)
      for (let i=0; i<row.length; i++) if (selected.has(names[i])) out[names[i]] = row[i]
      return out
    })
  }
  compare(records(a, old), records(b, next), notes)
}

// A list inside each order, for example, can lose items while the number
// of orders stays unchanged. Count across parents to allow moves and sorts.
function nestedRecords(value, depth=0) {
  if (!value || typeof value !== 'object' || depth > 8) return 0
  const array = Array.isArray(value)
  let total = 0
  for (const child of array ? value : Object.values(value)) {
    if (array && depth > 1 && record(child)) total++
    total += nestedRecords(child, depth+1)
  }
  return total
}

function reviewJSON(before, after, notes) {
  const list = (a,b) => {
    if (!Array.isArray(a) || !a.length || !a.every(record)) return
    if (!Array.isArray(b)) b = []
    if (b.every(record)) compare(a, b, notes)
    else notes.push('Some entries are no longer records. Check the list before applying.')
  }
  if (Array.isArray(before)) list(before, after)
  else if (record(before)) {
    compare([before], record(after) ? [after] : [], notes)
    for (const key of Object.keys(before)) {
      if (notes.length >= 4) break
      list(before[key], record(after) && Object.hasOwn(after, key) ? after[key] : undefined)
    }
  }
  if (!notes.length) {
    const old = nestedRecords(before), next = old && nestedRecords(after)
    if (old > next) notes.push(`Nested record count fell from ${old} to ${next}. Check the lists inside this file.`)
  }
}

// JSON.parse keeps the last value silently. Inspect validated JSON only,
// decoding escaped property names and ignoring braces inside strings.
function repeatedField(text) {
  const scopes = []
  for (const match of text.matchAll(/("(?:[^"\\]|\\.)*")\s*(:)?|[{}]/g)) {
    if (match[0] === '{') {
      if (scopes.length === 64) return
      scopes.push(new Set())
    } else if (match[0] === '}') scopes.pop()
    else if (match[2]) {
      const key = JSON.parse(match[1]), fields = scopes.at(-1)
      if (fields.has(key)) return text.slice(0, match.index).split(/\r\n?|\n/).length
      fields.add(key)
    }
  }
}

export function reviewData(file, before, after, parsed) {
  const notes = []
  if (typeof after !== 'string' || before === after || !/\.(?:[ct]sv|json)$/i.test(file)) return []
  if ((before?.length ?? 0) + after.length > 1024*1024) return [file + ' ' + limit]
  if (/\.[ct]sv$/i.test(file)) reviewTable(before, after, /\.tsv$/i.test(file) ? '\t' : ',', notes)
  else if (/\.json$/i.test(file) && !/(?:^|\/)(?:package|manifest|.*\.config)\.json$/i.test(file)) {
    try {
      if (parsed === undefined) parsed = JSON.parse(after.replace(/^\uFEFF/, ''))
      const line = repeatedField(after)
      if (line) notes.push(`A repeated field on line ${line} hides its earlier value. Keep only one entry per field.`)
      if (before) reviewJSON(JSON.parse(before.replace(/^\uFEFF/, '')), parsed, notes)
    } catch { /* The regular syntax check handles invalid drafts. */ }
  }
  return notes.length ? [file + ' ' + notes.join(' ')] : []
}
