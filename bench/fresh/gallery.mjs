export default {
  task: 'Responsive photo gallery',
  prompt: 'Fix the masonry layout for our photo gallery. Fit as many columns as possible at the minimum width, always keeping at least one. Fill the container exactly, giving leftover pixels to columns from the left. Keep gaps only between columns and between photos in a column. Place each photo in the shortest column, breaking ties to the left. Scale to column width, rounding height to the nearest pixel (halves up), at least one pixel. Return tiles in input order and the full gallery height without a trailing gap. Keep both exports and leave inputs unchanged.',
  files: {
    'columns.js': `// Positive integer width and minWidth, nonnegative integer gap, all in pixels.
// Return column widths as an array of whole pixels, left to right.
export function columnWidths(width, minWidth, gap) {
  const count = Math.floor(width / minWidth)
  return Array(count).fill(minWidth)
}
`,
    'gallery.js': `import { columnWidths } from './columns.js'
// Each image has a string id and positive integer width and height in pixels.
// Return { height, tiles: [{ id, x, y, width, height }] }. Origin is top left.
// An empty gallery has height 0 and no tiles.
export function layout(images, width, minWidth, gap) {
  const widths = columnWidths(width, minWidth, gap)
  const tiles = images.map((image, i) => ({
    id: image.id,
    x: i * widths[0],
    y: 0,
    width: widths[0],
    height: image.height
  }))
  return { height: tiles.length ? tiles[0].height : 0, tiles }
}
`
  },
  tests: `import { columnWidths } from './columns.js'
import { layout } from './gallery.js'
const widthsMatch = (actual, expected) => Array.isArray(actual) && actual.length === expected.length &&
  expected.every((w, i) => actual[i] === w)
const tile = (a, id, x, y, w, h) => a && a.id === id && a.x === x && a.y === y &&
  a.width === w && a.height === h
const photo = (id, width, height) => Object.freeze({ id, width, height })
verify(widthsMatch(columnWidths(320, 100, 10), [100, 100, 100]) &&
  widthsMatch(columnWidths(319, 100, 10), [155, 154]), 'column threshold includes interior gaps')
verify(widthsMatch(columnWidths(322, 100, 10), [101, 101, 100]), 'spread leftover pixels from the left')
const empty = layout([], 500, 140, 10)
verify(empty.height === 0 && Array.isArray(empty.tiles) && empty.tiles.length === 0, 'empty gallery')
const narrow = layout([photo('p', 7, 3), photo('q', 5, 6)], 35, 100, 70)
verify(widthsMatch(columnWidths(35, 100, 70), [35]) && tile(narrow.tiles[0], 'p', 0, 0, 35, 15) &&
  tile(narrow.tiles[1], 'q', 0, 85, 35, 42) && narrow.height === 127, 'narrow viewport and one internal gap')
const images = Object.freeze([photo('a', 102, 150), photo('b', 101, 50), photo('c', 202, 101),
  photo('d', 400, 1), photo('e', 101, 97), photo('f', 101, 140)])
const grid = layout(images, 328, 100, 12)
const t = grid.tiles
verify(Array.isArray(t) && t.length === 6 && tile(t[0], 'a', 0, 0, 102, 150) &&
  tile(t[1], 'b', 114, 0, 101, 50) && tile(t[2], 'c', 227, 0, 101, 51), 'variable column offsets and half pixels')
verify(tile(t[3], 'd', 114, 62, 101, 1) && tile(t[4], 'e', 227, 63, 101, 97),
  'shortest column, minimum tile height and input order')
verify(tile(t[5], 'f', 114, 75, 101, 140) && grid.height === 215, 'stacked photos and final extent')
const tied = layout([photo('x', 1, 1), photo('y', 1, 1), photo('z', 1, 2), photo('w', 4, 1)], 200, 90, 0)
verify(tile(tied.tiles[2], 'z', 0, 100, 100, 200) && tile(tied.tiles[3], 'w', 100, 100, 100, 25) &&
  tied.height === 300, 'leftmost tie, zero gap and tallest photo bottom before final tile')`
}

export const reference = {
  'columns.js': `export function columnWidths(width, minWidth, gap) {
  const count = Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
  const usable = width - (count - 1) * gap
  const base = Math.floor(usable / count)
  return Array.from({ length: count }, (_, i) => base + (i < usable % count ? 1 : 0))
}
`,
  'gallery.js': `import { columnWidths } from './columns.js'
export function layout(images, width, minWidth, gap) {
  const widths = columnWidths(width, minWidth, gap)
  const bottoms = widths.map(() => 0)
  let left = 0
  const offsets = widths.map(w => {
    const x = left
    left += w + gap
    return x
  })
  let height = 0
  const tiles = images.map(image => {
    let c = 0
    for (let i = 1; i < bottoms.length; i++) {
      if (bottoms[i] < bottoms[c]) c = i
    }
    const y = bottoms[c] === 0 ? 0 : bottoms[c] + gap
    const w = widths[c]
    const h = Math.max(1, Math.round(image.height * w / image.width))
    bottoms[c] = y + h
    height = Math.max(height, bottoms[c])
    return { id: image.id, x: offsets[c], y, width: w, height: h }
  })
  return { height, tiles }
}
`
}
