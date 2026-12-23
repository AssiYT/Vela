export default {
  task: 'Markdown outline editor',
  prompt: 'Fix the outline and indent/outdent actions in our Markdown editor. List headings in source order using the documented syntax. Preserve Unicode and emoji. Skip fenced examples. shiftSection(markdown, line, delta) should shift the selected heading and every deeper heading until the next heading at its original level or shallower. Change only the leading hash marks, keeping whitespace and line endings intact. Return the original document unchanged if the selected line is not a heading, delta is not +1 or -1, or any shifted level would fall outside 1–6. Keep both named exports.',
  files: {
    'outline.js': String.raw`// Input uses LF or CRLF. Each line whose trimmed text is exactly ~~~ toggles a code fence.
// Outside fences, headings have 0–3 leading spaces, 1–6 hashes, at least one space
// or tab, then a nonblank title. Trim the title for display. Keep trailing hashes.
// Return [{ line, level, title }]. Both the source line and the level start at 1.
export function outline(markdown) {
  return markdown.split('\n').filter(row => row.startsWith('#')).map((row, i) => ({
    line: i + 1,
    level: 1,
    title: row.slice(1).trim()
  }))
}

// line identifies a source line. +1 indents the section and -1 outdents it.
export function shiftSection(markdown, line, delta) {
  const rows = markdown.split('\n')
  rows[line - 1] = '#' + rows[line - 1]
  return rows.join('\n')
}
`
  },
  tests: String.raw`import { outline, shiftSection } from './outline.js'
const lines = [
  '# 旅行 🌍', 'Intro', '  ##\tمرحبا  👋  ', '   ~~~ ', '# Example', '~~~',
  '    ### Indented code', '#### 👩🏽‍💻 Café #', '正文', '## 旅行 🌍', '# End', ''
]
const doc = lines.join('\r\n')
const items = outline(doc)
verify(items.length === 5 && items.map(h => h.line).join() === '1,3,8,10,11', 'physical source lines and fence boundaries')
verify(items.map(h => h.level).join() === '1,2,4,2,1' && items[0].title === '旅行 🌍' && items[1].title === 'مرحبا  👋' && items[2].title === '👩🏽‍💻 Café #', 'heading levels, Unicode, inner whitespace and literal hashes')
const tricky = outline('####### Seven\n##\t  \n#NoSpace\n   ######\t木\n~~~\n# Hidden')
verify(tricky.length === 1 && tricky[0].line === 4 && tricky[0].level === 6 && tricky[0].title === '木', 'strict heading syntax and an unclosed fence')
const moved = lines.slice()
moved[2] = '  ###\tمرحبا  👋  '
moved[7] = '##### 👩🏽‍💻 Café #'
verify(shiftSection(doc,3,1) === moved.join('\r\n'), 'indent descendants across fenced content, stop before a peer and retain CRLF')
verify(shiftSection(moved.join('\r\n'),3,-1) === doc, 'outdent the complete section up to a shallower heading')
const nested = '## Parent\n### A\n#### B\n### C\ntext\n# Next'
verify(shiftSection(nested,1,-1) === '# Parent\n## A\n### B\n## C\ntext\n# Next', 'move multiple branches without adding a final newline')
const deep = '## Start\n### Child\n###### Limit\n## Peer'
verify(shiftSection(deep,1,1) === deep && shiftSection(doc,1,-1) === doc, 'reject the entire edit at either depth limit')
verify(shiftSection(doc,5,1) === doc && shiftSection(doc,2,-1) === doc && shiftSection(doc,90,1) === doc, 'ignore fenced, ordinary and missing lines')
verify(shiftSection(doc,3,0) === doc && shiftSection(doc,3,2) === doc, 'only a single level in either direction is supported')`
}

export const reference = {
  'outline.js': String.raw`export function outline(markdown) {
  const headings = []
  let fenced = false
  markdown.split(/\r?\n/).forEach((row, i) => {
    if (row.trim() === '~~~') {
      fenced = !fenced
      return
    }
    if (fenced) return
    const match = /^ {0,3}(#{1,6})[ \t]+(.*)$/u.exec(row)
    if (match && match[2].trim()) {
      headings.push({ line: i + 1, level: match[1].length, title: match[2].trim() })
    }
  })
  return headings
}

export function shiftSection(markdown, line, delta) {
  if (delta !== 1 && delta !== -1) return markdown
  const headings = outline(markdown)
  const start = headings.findIndex(h => h.line === line)
  if (start < 0) return markdown
  const rows = markdown.split('\n')
  for (let i = start; i < headings.length; i++) {
    const h = headings[i]
    if (i > start && h.level <= headings[start].level) break
    const level = h.level + delta
    if (level < 1 || level > 6) return markdown
    rows[h.line - 1] = rows[h.line - 1].replace(/#+/, '#'.repeat(level))
  }
  return rows.join('\n')
}
`
}
