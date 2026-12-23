import { hash } from 'node:crypto'

// Keep only a position and a version on the in-memory reply undo entry.
// Compare to the overlay before THIS turn, which can include earlier edits.
export function replySpan(touched, prior, changes) {
  if (touched.length !== 1) return
  const [path] = touched
  if (!/\.(?:[cm]?[jt]sx?|css|html?|py)$/i.test(path)) return
  const change = changes.find(c => c.path === path)
  if (!change) return
  const before = prior.get(path) ?? change.before, {after} = change
  if (!before || !after || before === after || Buffer.byteLength(after) <= 14000) return
  let first = 0, old = before.length, end = after.length
  while (first < old && first < end && before[first] === after[first]) first++
  while (old > first && end > first && before[old-1] === after[end-1]) { old--; end-- }
  // Skip rewrites, distant edits and minified lines. Include both edges of
  // a deletion so the excerpt still identifies where code used to be.
  if (old-first > 1200 || end-first > 1200) return
  const start = first<2 ? 0 : after.lastIndexOf('\n', first-2) + 1
  const next = after.indexOf('\n', end)
  const stop = next < 0 ? after.length : next
  const block = after.slice(start, stop)
  if (!block.trim() || Buffer.byteLength(block) > 1200 || block.split('\n').length > 12) return
  const line = after.slice(0,start+block.search(/\S/)).split('\n').length
  return {path,start,stop,line,version:hash('sha256', after)}
}

export function previousSpan(entry, thread, latest) {
  if (entry?.span && entry.thread === thread && latest && latest === entry.turn &&
      !entry.redo && !latest.undone && !latest.error && !latest.sample) return entry.span
}

// Only direct, subject-free corrections. Named or unrelated requests keep
// the normal search, ranking and context budget.
const command = /^(?:please )?(?:(?:fix|correct|repair|revisit|adjust|check|review) (?:it|that|this|(?:your|the|that) (?:last|previous|latest) (?:edit|change|fix))|try again)$/
const failure = /^(?:(?:that|this|it|the last (?:edit|change|fix)) )?(?:(?:is )?still (?:fails|broken|wrong|failing|doesn't work|isn't working|not working)|didn't work|did not work|doesn't work|isn't working)$/

export function currentSpan(span, prompt, pending) {
  if (!span || prompt.length > 150) return
  const clauses = prompt.toLowerCase().replaceAll('’', "'").trim().split(/[.!,?]+/).map(s=>s.trim()).filter(Boolean)
  if (!clauses.length || clauses.length > 2 || !clauses.every(s=>command.test(s)||failure.test(s))) return
  const draft = pending.find(change => change.path === span.path)
  if (draft?.after && hash('sha256', draft.after) === span.version) return draft
}
