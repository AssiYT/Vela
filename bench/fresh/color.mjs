export default {
  task: 'Live swatch contrast',
  prompt: 'Fix the color picker as I type. normalizeHex(raw) accepts only #RGB or #RRGGBB strings, ignoring surrounding whitespace and case. Return uppercase six-digit hex with #, or null. labelFor(hex) takes a normalized color and returns #000000 or #FFFFFF, whichever has higher contrast using the formula in color.js. On every editSwatch(state, raw), return a new state with the exact draft string and a boolean valid. Update color and label together on valid input. Keep the last good color and label during invalid edits. Preserve unrelated state and avoid mutation.',
  files: {
    'color.js': `export function normalizeHex(raw) {
  return '#' + raw.trim().replace('#', '').toUpperCase()
}

// For each RGB byte set s = byte / 255. Linear channel:
// s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
// L = 0.2126 * linearRed + 0.7152 * linearGreen + 0.0722 * linearBlue
// Compare black (L + 0.05) / 0.05 with white 1.05 / (L + 0.05) before rounding.
export function labelFor(hex) {
  return parseInt(hex.slice(1, 3), 16) > 127 ? '#000000' : '#FFFFFF'
}
`,
    'picker.js': `import { normalizeHex, labelFor } from './color.js'

// The text box displays draft. The preview uses color and label.
export function editSwatch(state, raw) {
  state.draft = raw.trim()
  state.color = normalizeHex(raw)
  state.label = labelFor(state.color)
  state.valid = true
  return state
}
`
  },
  tests: `import { normalizeHex, labelFor } from './color.js'
import { editSwatch } from './picker.js'
verify(normalizeHex('  #0aF ') === '#00AAFF' && normalizeHex('#aBC123') === '#ABC123', 'expand each nibble and preserve byte order')
verify(['', 'abc', '123456', '#12', '#abcd', '#12345', '#11223344', '#12345g', '#00 0000', '##000', '#123!'].every(raw => normalizeHex(raw) === null), 'reject partial, malformed and alpha colors')
verify(labelFor('#000000') === '#FFFFFF' && labelFor('#FFFFFF') === '#000000', 'contrast at both endpoints')
verify(labelFor('#00FF00') === '#000000' && labelFor('#0000FF') === '#FFFFFF' && labelFor('#FF0000') === '#000000', 'linear channel weights')
verify(labelFor('#757575') === '#FFFFFF' && labelFor('#767676') === '#000000', 'compare unrounded ratios near crossover')
const palette = Object.freeze({ id: 8 })
const original = Object.freeze({ draft: '#FFF', valid: true, color: '#FFFFFF', label: '#000000', palette })
const first = Object.freeze(editSwatch(original, ' #00f  '))
verify(first !== original && first.draft === ' #00f  ' && first.valid === true && first.color === '#0000FF' && first.label === '#FFFFFF', 'live preview and exact input')
const partial = Object.freeze(editSwatch(first, '#00ff'))
verify(partial !== first && partial.draft === '#00ff' && partial.valid === false && partial.color === first.color && partial.label === first.label, 'keep the previous preview while typing')
const final = editSwatch(partial, '#00ff00')
verify(final.valid === true && final.color === '#00FF00' && final.label === '#000000' && final.draft === '#00ff00', 'recover after an incomplete edit')
verify([first, partial, final].every(state => state.palette && state.palette.id === 8) && original.draft === '#FFF', 'preserve palette metadata across edits')`
}

export const reference = {
  'color.js': `export function normalizeHex(raw) {
  if (typeof raw !== 'string') return null
  const input = raw.trim()
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(input)) return null
  const digits = input.slice(1).toUpperCase()
  return '#' + (digits.length === 3 ? digits.split('').map(c => c + c).join('') : digits)
}

export function labelFor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF'
}
`,
  'picker.js': `import { normalizeHex, labelFor } from './color.js'

export function editSwatch(state, raw) {
  const color = normalizeHex(raw)
  if (color === null) return { ...state, draft: raw, valid: false }
  return { ...state, draft: raw, valid: true, color, label: labelFor(color) }
}
`
}
