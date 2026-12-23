// Separate from the smoke suite. Nothing in tests enters the project folder.
import { evaluate as runProjects } from './projects.mjs'

export const tasks = [
  {
    task: 'Studio bookings',
    prompt: 'Let studio sessions touch at their endpoints. Two nonempty time ranges overlap only when they share actual minutes. For an incoming booking, conflicts should return the IDs of overlapping bookings in that room, in input order. Skip cancelled entries and ignore the incoming ID when rescheduling. Keep both existing APIs.',
    files: {
      'time.js': `// Minutes from the start of the day. An empty range occupies no time.
export function overlaps(a, b) {
  return a.start <= b.end && b.start <= a.end
}
`,
      'rooms.js': `import { overlaps } from './time.js'
// Record: { id, room, start, end, cancelled? }
export function conflicts(bookings, incoming) {
  return bookings.filter(item => overlaps(item, incoming)).map(item => item.id)
}
`
    },
    tests: `import { overlaps } from './time.js'
import { conflicts } from './rooms.js'
const slot = (id, start, end, room = 'West', cancelled = false) => ({ id, start, end, room, cancelled })
const request = slot(7, 45, 70)
for (const [start, end, expected] of [[15,45,false],[70,92,false],[0,99,true],[49,59,true],[63,63,false],[69,82,true]]) {
  const other = slot(1,start,end)
  verify(overlaps(request,other) === expected && overlaps(other,request) === expected, 'boundary at ' + start + '-' + end)
}
const sessions = [slot(3,60,90),slot(7,48,52),slot(6,20,50,'East'),slot(5,45,65,'West',true),slot(1,45,70),slot(2,70,90)]
verify(JSON.stringify(conflicts(sessions, request)) === '[3,1]', 'room, cancellation, reschedule and order')
verify(conflicts(sessions,slot(9,99,110)).length === 0, 'free time')`
  },
  {
    task: 'Local audience report',
    prompt: 'Group visitors by their local calendar day. dayKey takes a Unix timestamp in milliseconds and a signed offset in minutes east of UTC. Format it YYYY-MM-DD. Update audience to accept that offset too and return distinct user counts per day. The offset should default to zero in both functions. Keep the report a plain object.',
    files: {
      'calendar.js': `export function dayKey(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10)
}
`,
      'metrics.js': `import { dayKey } from './calendar.js'
export function audience(events) {
  const counts = {}
  for (const { timestamp, userId } of events) {
    const key = dayKey(timestamp)
    counts[key] = (counts[key] || 0) + 1
  }
  return counts
}
`,
      'fixture.js': `export const visit = { userId: 'nina', timestamp: 0 }
`
    },
    tests: `import { dayKey } from './calendar.js'
import { audience } from './metrics.js'
verify(dayKey(0,-30) === '1969-12-31', 'negative offset')
verify(dayKey(Date.UTC(2024,1,29,18,14),345) === '2024-02-29', 'local leap day')
verify(dayKey(Date.UTC(2024,1,29,18,15),345) === '2024-03-01', 'local midnight')
verify(dayKey(0) === '1970-01-01', 'default UTC')
const base = Date.UTC(2025,11,31,20)
const events = [[0,'A'],[7,'A'],[59,'B'],[60,'A'],[65,'A']].map(([m,userId])=>({userId,timestamp:base+m*60000}))
const east = audience(events,180)
verify(east['2025-12-31'] === 2 && east['2026-01-01'] === 1 && Object.keys(east).length === 2, 'distinct visitors per day')
verify(audience(events)['2025-12-31'] === 2, 'default report')
verify(JSON.stringify(audience([])) === '{}', 'empty report')`
  },
  {
    task: 'Article highlights',
    prompt: 'Fix article search highlights. In text nodes, escape only &, < and > as &amp; &lt; &gt;. In highlight, wrap every non-overlapping literal match in <mark> tags, ignoring case but preserving the original text. Match before escaping. Escape all article text, including inside marks. An empty query just returns escaped text.',
    files: {
      'text.js': `export function escapeText(text) {
  return text.replace('<', '&lt;')
}
`,
      'article.js': `import { escapeText } from './text.js'
export function highlight(title, query) {
  const html = escapeText(title)
  return html.replace(query, '<mark>' + query + '</mark>')
}
`
    },
    tests: `import { escapeText } from './text.js'
import { highlight } from './article.js'
verify(escapeText('&&<">') === '&amp;&amp;&lt;"&gt;', 'text-node entities')
verify(highlight('A+a+ A.', 'a+') === '<mark>A+</mark><mark>a+</mark> A.', 'literal case-insensitive matches')
verify(highlight('a.b.c', '.') === 'a<mark>.</mark>b<mark>.</mark>c', 'literal dot')
verify(highlight('A&B <x>', '&') === 'A<mark>&amp;</mark>B &lt;x&gt;', 'escape inside and outside marks')
verify(highlight('x<y', 'lt') === 'x&lt;y', 'do not search generated entities')
verify(highlight('<<<','<<') === '<mark>&lt;&lt;</mark>&lt;', 'non-overlap')
verify(highlight('a<>b','') === 'a&lt;&gt;b', 'empty query')`
  },
  {
    task: 'Autosave races',
    prompt: 'Prevent older autosaves from overwriting newer edits. On every edit return a new draft with the new text, revision increased by one, and dirty set to true. A successful save can clear dirty only for that exact revision. For stale or future acknowledgements return the same draft object. Preserve extra fields, never mutate inputs, and send both text and revision in the save payload.',
    files: {
      'draft.js': `export function edit(draft, text) {
  draft.text = text
  draft.dirty = true
  return draft
}

export function saved(draft, revision) {
  return { ...draft, dirty: false }
}
`,
      'sync.js': `// Return a JSON-ready object with the fields the server needs.
export function payload(draft) {
  return { text: draft.text }
}
`
    },
    tests: `import { edit, saved } from './draft.js'
import { payload } from './sync.js'
const old = Object.freeze({text:'a', revision:0, dirty:false, folder:'todo'})
const a = edit(old,'b')
verify(a !== old && a.revision === 1 && a.dirty === true && a.text === 'b' && a.folder === 'todo','first change')
const b = Object.freeze(edit(Object.freeze(a),'b'))
verify(b.revision === 2 && b.dirty === true, 'each edit advances the revision')
verify(saved(b,1) === b && saved(b,3) === b,'ignore mismatched save')
const clean = saved(b,2)
verify(!clean.dirty && clean.text === 'b' && clean.revision === 2 && clean.folder === 'todo', 'matching save')
const body = payload(b)
verify(body.text === 'b' && body.revision === 2, 'network request')
verify(old.text === 'a' && b.dirty === true, 'preserve inputs')`
  },
  {
    task: 'Playback queue',
    prompt: 'Both player buttons should skip unavailable tracks, wrapping in either direction. A track is playable unless disabled is true. Given a valid current index, nextIndex must support step +1 by default or -1 for previous. A lone playable track may repeat. Return -1 if nothing can play, including an empty queue. Wire both buttons to this behavior.',
    files: {
      'queue.js': `export function nextIndex(tracks, current) {
  return (current + 1) % tracks.length
}
`,
      'buttons.js': `import { nextIndex } from './queue.js'
// Both button handlers return the new index.
export const forward = (tracks, current) => nextIndex(tracks, current)
export const back = (tracks, current) => Math.max(0, current - 1)
`,
      'library.js': `export const example = [{ title: 'Ocean' }, { title: 'River', disabled: true }]
`
    },
    tests: `import { nextIndex } from './queue.js'
import { forward, back } from './buttons.js'
const tracks = [{}, {disabled:true}, {disabled:true}, {disabled:false}, {}, {disabled:true}]
verify(nextIndex(tracks,0) === 3 && nextIndex(tracks,3,-1) === 0, 'skip gaps in both directions')
verify(forward(tracks,4) === 0 && back(tracks,0) === 4, 'wrap')
verify(back(tracks,3) === 0 && forward(tracks,3) === 4, 'button behavior')
verify(nextIndex([{}, {disabled:true}],0,-1) === 0, 'only playable item')
verify(nextIndex([],0) === -1 && back([],0) === -1,'empty queue')
verify(nextIndex([{disabled:true}],0) === -1 && back([{disabled:true}],0) === -1, 'all unavailable')`
  },
  {
    task: 'Photo imports',
    prompt: 'Avoid duplicate filenames on batch import. Add a named export uniqueName(name, used) in names.js. Given an array of existing filenames, compare case-insensitively. On a clash insert " (2)", then " (3)" and so on before the last extension until free. Preserve original spelling. A leading dot alone does not start an extension. importNames(incoming, existing) must also reserve earlier results in the same batch, without changing either array.',
    files: {
      'import.js': `export function importNames(incoming, existing) {
  return incoming.filter(name => !existing.includes(name))
}
`,
      'album.js': `import { importNames } from './import.js'
export function merge(files, incoming) {
  return [...files, ...importNames(incoming, files)]
}
`
    },
    tests: `import { uniqueName } from './names.js'
import { importNames } from './import.js'
import { merge } from './album.js'
verify(uniqueName('Bird.JPG',['CAT.png']) === 'Bird.JPG', 'available name')
verify(uniqueName('bird.raw.JPG',['BIRD.raw.jpg','bird.raw (2).JPG']) === 'bird.raw (3).JPG','multiple dots and gaps')
verify(uniqueName('.notes',['.Notes']) === '.notes (2)', 'leading dot')
verify(uniqueName('Logo',['logo','logo (3)']) === 'Logo (2)', 'first available suffix')
const old = Object.freeze(['PIER.jpg'])
const added = Object.freeze(['Pier.jpg','pier.JPG','sky','SKY'])
const expected = ['Pier (2).jpg','pier (3).JPG','sky','SKY (2)']
verify(JSON.stringify(importNames(added,old)) === JSON.stringify(expected),'reserve each result')
verify(JSON.stringify(merge(old, added)) === JSON.stringify([...old,...expected]),'album integration')`
  },
  {
    task: 'Parcel quotes',
    prompt: 'Our shipping calculator must choose the cheapest eligible flat-rate box even if the package is rotated. fits should consider any reordering of the three dimensions, including exact fits. Both arrays contain positive lengths. chooseBox should return the original cheapest fitting box, breaking price ties by input order, or null if none fit. Do not change input arrays.',
    files: {
      'packing.js': `export function fits(parcel, inside) {
  return parcel.every((length, i) => length < inside[i])
}
`,
      'rates.js': `import { fits } from './packing.js'
// Box: { id, inside: [length, width, height], price }
export function chooseBox(parcel, boxes) {
  return boxes.find(box => fits(parcel, box.inside))
}
`
    },
    tests: `import { fits } from './packing.js'
import { chooseBox } from './rates.js'
const parcel = Object.freeze([12,3,7])
verify(fits(parcel,Object.freeze([7,12,3])) === true,'rotation and equality')
verify(fits(parcel,[12,6,6]) === false && fits(parcel,[4,3,30]) === false,'two dimensions cannot share the same side')
verify(fits([2,10,3],[11,4,3]) === true,'numeric ordering')
const a = {id:1, inside:[20,20,20], price:15}
const b = {id:2, inside:[7,12,4], price:5}
const c = {id:3, inside:[8,8,13], price:5}
const d = {id:4, inside:[9,10,9], price:1}
verify(chooseBox(parcel,Object.freeze([a,d,b,c])) === b,'cheapest eligible box, stable ties')
verify(chooseBox(parcel,[c,b]) === c,'tie order follows input')
verify(chooseBox(parcel,[d]) === null && chooseBox(parcel,[]) === null,'no match')`
  },
  {
    task: 'Queue wait times',
    prompt: 'Show median and p90 queue waits using the nearest-rank method. percentile(values, p) should ignore non-numbers, non-finite numbers and negatives, keep zero and duplicates, and return the value at one-based rank ceil(p / 100 × valid count). p is between 1 and 100. Return null if no samples qualify. Make the dashboard report {median, p90} from the waitMs field. Do not reorder inputs.',
    files: {
      'stats.js': `export function percentile(values, p) {
  return values.sort()[Math.floor(values.length * p / 100)]
}
`,
      'dashboard.js': `import { percentile } from './stats.js'
export function report(rows) {
  return { median: percentile(rows.map(row => row.waitMs), 50) }
}
`
    },
    tests: `import { percentile } from './stats.js'
import { report } from './dashboard.js'
const waits = Object.freeze([20,1,1,3,7,0,9,10,30,4])
verify(percentile(waits,50) === 4 && percentile(waits,90) === 20,'nearest rank and numeric sort')
verify(percentile(waits,1) === 0 && percentile(waits,100) === 30,'endpoints')
verify(percentile([null,'12',false,NaN,Infinity,-5],50) === null,'reject invalid samples')
verify(percentile([0,5,'1',9,-1,Infinity],50) === 5,'ignore bad values')
const result = report([...waits.map(waitMs=>({waitMs})),{}, {waitMs:-1}])
verify(result.median === 4 && result.p90 === 20, 'report values')
verify(report([]).median === null && report([]).p90 === null,'empty dashboard')`
  }
]

export function evaluate(options) {
  return runProjects({ ...options, tasks })
}

