export default {
  task: 'SRT subtitle timing editor',
  prompt: 'Fix retime(srt, deltaMs) in subtitles.js. Shift both timestamps of every cue by a signed integer millisecond offset. Drop cues ending at or before zero and clip negative starts to zero. Renumber survivors from 1 in input order. Accept valid LF or CRLF SRT with an optional final newline. Emit LF only, one blank line between cues and no final newline. Preserve caption lines and spacing, even timestamp-like text. Format times as HH:MM:SS,mmm with at least two hour digits and no wrap. Return an empty string for no cues.',
  files: {
    'subtitles.js': `// Each block has a numeric index, a timing line and one or more caption lines.
// Example
// 1
// 00:00:03,450 --> 00:00:05,000
// Zażółć gęślą jaźń!
// また明日。

function millis(stamp) {
  const [h, m, s, ms] = stamp.split(/[:,]/).map(Number)
  return ((h * 60 + m) * 60 + s) * 1000 + ms
}

function stamp(ms) {
  return '00:00:' + Math.floor(ms / 1000) + ',' + (ms % 1000)
}

export function retime(srt, deltaMs) {
  return srt.split('\\n\\n').map(block => {
    const [index, time, caption] = block.split('\\n')
    const [start, end] = time.split(' --> ')
    return [index, stamp(millis(start) + deltaMs) + ' --> ' + end, caption].join('\\n')
  }).join('\\n\\n')
}
`
  },
  tests: `import { retime } from './subtitles.js'
const cue = (id, times, text) => id + '\\n' + times + '\\n' + text
verify(retime('', 100) === '', 'empty input')
const multiline = cue(1, '00:00:03,450 --> 00:00:05,000', '  Café — dzień dobry!  \\n東京 🌙  ')
verify(retime((multiline + '\\n').replace(/\\n/g, '\\r\\n'), 0) === multiline, 'CRLF, final newline and caption spaces')
verify(retime(cue(9, '00:00:58,998 --> 00:00:59,999', 'Encore'), 61007) ===
  cue(1, '00:02:00,005 --> 00:02:01,006', 'Encore'), 'carry and millisecond padding')
const gone = cue(2, '00:00:00,100 --> 00:00:00,500', 'before')
const edge = cue(3, '00:00:00,800 --> 00:00:01,000', 'edge')
verify(retime(gone + '\\n\\n' + edge, -1000) === '', 'negative end and exact zero')
const partial = cue(7, '00:00:00,920 --> 00:00:01,001', '一瞬')
verify(retime(edge + '\\n\\n' + partial, -1000) ===
  cue(1, '00:00:00,000 --> 00:00:00,001', '一瞬'), 'clip only the start and renumber')
verify(retime(cue(1, '01:00:00,010 --> 01:00:01,000', 'Voilà'), -25) ===
  cue(1, '00:59:59,985 --> 01:00:00,975', 'Voilà'), 'borrow across an hour')
verify(retime(cue(4, '99:59:59,999 --> 100:00:00,099', 'Long film'), 1) ===
  cue(1, '100:00:00,000 --> 100:00:00,100', 'Long film'), 'unbounded hours')
const literal = '8\\n00:00:01,000 --> 00:00:02,000\\n¡Así!'
const first = cue(20, '00:00:05,000 --> 00:00:08,000', literal)
const second = cue(25, '00:00:04,000 --> 00:00:06,000', 'آخر')
verify(retime(first + '\\n\\n' + second, 200) ===
  cue(1, '00:00:05,200 --> 00:00:08,200', literal) + '\\n\\n' +
  cue(2, '00:00:04,200 --> 00:00:06,200', 'آخر'), 'keep source order, overlap and literal caption lines')`
}

export const reference = {
  'subtitles.js': `function millis(stamp) {
  const [h, m, s, ms] = stamp.split(/[:,]/).map(Number)
  return ((h * 60 + m) * 60 + s) * 1000 + ms
}

function stamp(ms) {
  const pad = (n, width = 2) => String(n).padStart(width, '0')
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  return [Math.floor(minutes / 60), minutes % 60, seconds % 60]
    .map(n => pad(n)).join(':') + ',' + pad(ms % 1000, 3)
}

export function retime(srt, deltaMs) {
  const input = srt.replace(/\\r\\n/g, '\\n').replace(/\\n+$/, '')
  if (!input) return ''
  const result = []
  for (const block of input.split('\\n\\n')) {
    const [, time, ...caption] = block.split('\\n')
    const [start, end] = time.split(' --> ').map(millis)
    if (end + deltaMs <= 0) continue
    const shifted = stamp(Math.max(0, start + deltaMs)) + ' --> ' + stamp(end + deltaMs)
    result.push([result.length + 1, shifted, ...caption].join('\\n'))
  }
  return result.join('\\n\\n')
}
`
}
