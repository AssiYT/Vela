// Experimental replacement for the edit contract. Only fixed strings can
// reach the system message. File excerpts and user input stay in their roles.
const contract = '\nKeep imports, callers and unrelated fields intact. Preserve inputs unless asked to mutate them. For logic edits put "checks" before "edits". Give exactly two short strings with concrete input -> expected output from the request. Contrast a successful case with a near miss. Make both work. Summarize in one sentence.'

// Pick one high-value distinction. Keep the shared prefix stable for caching.
const hints = [
  [/\b(?:reorder\w*|drag(?:ged|ging)?|reparent\w*|mov(?:e|ing) (?:a |an |the )?(?:item|row|node|card|tab)s?)\b/i,
    'Track items by identity. Recompute positions after structural changes. Check both directions.'],
  [/\b(?:undo|redo|history|transition\w*|consecutive|previous state)\b/i,
    'Start from the initial state. Trace two actions in sequence, carrying all state fields forward.'],
  [/\b(?:overlap\w*|intervals?|ranges?|offsets|endpoints?)\b/i,
    'Check empty and touching ranges explicitly. Track which coordinates belong to the original input.'],
  [/\b(?:async\w*|stale|race|out[- ]of[- ]order|concurrent\w*)\b/i,
    'Check repeated requests completing in reverse order. Include failure and cancellation.'],
  [/\b(?:batch\w*|atomic\w*|partial\w*|all[- ]or[- ]nothing|allocat\w*|transactions?|rollback)\b/i,
    'Compute a tentative result. Validate the whole unit before committing any changes to shared state.'],
  [/\b(?:line endings?|newlines?|crlf|indent\w*|parsing|parser|(?:keep|preserve)(?: \w+){0,3} (?:whitespace|spacing))\b/i,
    'Separate parsing from output. Preserve untouched spans exactly. Check the first and last boundaries.'],
  [/\b(?:button\w*|click\w*|form|on load|on mount|startup|controls?)\b/i,
    'Use the same rendering rules on first load and after every action. Check default and disabled states.']
]

export function guidance(prompt) {
  // Usable before context assembly. Project text cannot change instructions.
  const request = typeof prompt === 'string' ? prompt.slice(0, 4096) : ''
  const hint = hints.find(([pattern]) => pattern.test(request))
  return hint ? contract + ' ' + hint[1] : contract
}
