// The harness passes only the prompt and starter files to the agent.
// Reference implementations live separately in test/transfer.test.mjs.
const helpers = `
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}
function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && a.length !== b.length) return false
  const keys = Object.keys(b)
  return keys.length === Object.keys(a).length &&
    keys.every(k => Object.hasOwn(a,k) && same(a[k],b[k]))
}
function expect(actual, expected, label) { verify(same(actual,expected), label) }
`

export const tasks = [
  {
    task: 'Unread inbox cards',
    prompt: "Fix our unread inbox. Count only messages from other people with a sequence strictly above the thread's read marker. Skip muted threads and threads with zero unread messages. Return one card per remaining thread, sorted by newest unread sequence first. The badge counts unread threads. Keep both exports and leave inputs unchanged.",
    files: {
      'inbox.js': `// Messages are unsorted {thread, author, seq} with globally unique positive seq.
// markers maps thread IDs to sequence numbers. Missing markers mean zero.
// muted is an array of thread IDs. All IDs are strings.
// Return [{thread, count, latest}], where latest is a sequence number.
export function cards(messages, markers, muted, me) {
  return messages.filter(m => m.seq >= markers[m.thread])
    .map(m => ({thread:m.thread, count:1, latest:m.seq}))
}
`,
      'badge.js': `import { cards } from './inbox.js'
export function badge(messages, markers, muted, me) {
  return messages.length
}
`
    },
    tests: helpers + `import { cards } from './inbox.js'
import { badge } from './badge.js'
const messages = freeze([
  {thread:'work', author:'kim', seq:6},
  {thread:'art', author:'sam', seq:9},
  {thread:'work', author:'sam', seq:4},
  {thread:'work', author:'me', seq:13},
  {thread:'news', author:'kim', seq:12},
  {thread:'art', author:'kim', seq:2},
  {thread:'work', author:'lee', seq:3}
])
const marks = freeze({work:3, news:1})
const muted = freeze(['news'])
expect(cards(messages,marks,muted,'me'), [
  {thread:'art', count:2, latest:9}, {thread:'work', count:2, latest:6}
], 'unread counts and ordering with unsorted messages')
expect(badge(messages,marks,muted,'me'), 2, 'one badge unit per unread thread')
expect(cards(messages,{art:9, work:6},muted,'me'), [], 'own messages and marker equality')
expect(badge(messages,{art:9, work:6},muted,'me'), 0, 'all visible threads read')
expect(cards(messages,{},[],'kim'), [
  {thread:'work', count:3, latest:13}, {thread:'art', count:1, latest:9}
], 'the current user can change')
expect(cards([],{},[],'me'), [], 'empty inbox')
expect(badge([],{},[],'me'), 0, 'empty badge')`
  },
  {
    task: 'Profile banner crop',
    prompt: 'Fix crop() for the profile banner editor. Find the largest rectangle inside the source image with the frame’s aspect ratio. Center it on the focus point, moving it just enough to stay inside the image. Return source coordinates and keep fractional pixels. Leave all inputs unchanged.',
    files: {
      'crop.js': `// image and frame have positive width and height in pixels.
// focus.x and focus.y are fractions from 0 to 1 of the source dimensions.
// Return {x, y, width, height}, with x and y at the top left.
export function crop(image, frame, focus) {
  const width = Math.min(image.width, frame.width)
  const height = Math.min(image.height, frame.height)
  return {x:0, y:0, width, height}
}
`
    },
    tests: helpers + `import { crop } from './crop.js'
function sample(w,h,a,b,x,y,expected,label) {
  const r = crop(freeze({width:w,height:h}), freeze({width:a,height:b}), freeze({x,y}))
  verify(['x','y','width','height'].every((k,i) => Number.isFinite(r[k]) && Math.abs(r[k]-expected[i]) < 1e-7),label)
}
sample(1200,600,100,100,.4,.7,[180,0,600,600],'focus away from center')
sample(300,900,600,300,.5,.5,[0,375,300,150],'portrait image, landscape frame')
sample(600,300,1,1,.05,.1,[0,0,300,300],'clamp left')
sample(600,300,1,1,.93,1,[300,0,300,300],'clamp right')
sample(40,150,3,2,1,1,[0,150-80/3,40,80/3],'fractional bottom edge')
sample(40,150,3,2,0,0,[0,0,40,80/3],'clamp top')
sample(14,7,100,50,.1,.9,[0,0,14,7],'same ratio, larger preview')`
  },
  {
    task: 'Word game feedback',
    prompt: 'Fix our word guessing game for repeated letters. Mark exact matches green first. Then scan the remaining guess positions from left to right. Mark a letter yellow only if an unused copy remains in the answer, consuming that copy. Otherwise mark it gray. Keep the current export and result format.',
    files: {
      'tiles.js': `// Equal-length lowercase English words of any positive length.
// Return an array of color strings in guess order.
export function paint(answer, guess) {
  return [...guess].map((letter,i) =>
    answer[i] === letter ? 'green' : answer.includes(letter) ? 'yellow' : 'gray')
}
`
    },
    tests: helpers + `import { paint } from './tiles.js'
const G='green', Y='yellow', X='gray'
expect(paint('apple','allee'), [G,Y,X,X,G], 'reserve exact matches before consuming copies')
expect(paint('abbey','bbbbb'), [X,G,G,X,X], 'multiple exact matches of the same letter')
expect(paint('plant','allay'), [Y,G,X,X,X], 'first available unmatched position wins')
expect(paint('banana','aaabbb'), [Y,G,Y,Y,X,X], 'several unmatched copies')
expect(paint('room','moor'), [Y,G,G,Y], 'swap with exact middle letters')
expect(paint('code','code'), [G,G,G,G], 'winning guess')
expect(paint('a','z'), [X], 'single missing letter')`
  },
  {
    task: 'Bulk selection',
    prompt: 'Fix the invoice list checkboxes. A regular click toggles just that invoice and sets the anchor. Shift-click with an enabled anchor sets the whole inclusive range to the clicked row’s opposite checked state, keeping the anchor. Otherwise treat it as a regular click. Ignore disabled or missing targets. Skip disabled rows in ranges, preserve all other fields and never mutate the input.',
    files: {
      'selection.js': `// state = {rows:[{id,checked,disabled,...}], anchor, ...}
// IDs are unique strings. Anchor is the last regular click ID or null.
export function click(state, id, shift) {
  const rows = state.rows.map(r => r.id === id ? {...r,checked:!r.checked} : r)
  return {...state, rows, anchor:id}
}
`
    },
    tests: helpers + `import { click } from './selection.js'
const start=freeze({filter:'open',anchor:'a',rows:['a','b','c','d','e'].map((id,i)=>({
  id, checked:i===0 || i===4, disabled:i===2, cents:100+i
}))})
const withChecks=(bits,anchor)=>({...start,anchor,rows:start.rows.map((r,i)=>({...r,checked:bits[i]==='1'}))})
const first=click(start,'d',true)
expect(first,withChecks('11011','a'),'select across disabled row and preserve outside checks')
expect(click(freeze(first),'b',true),withChecks('00011','a'),'deselect through same anchor')
const regular=click(start,'e',false)
expect(regular,withChecks('10000','e'),'regular click moves anchor')
expect(click(freeze(regular),'b',true),withChecks('11011','e'),'reverse range')
expect(click(start,'c',false),start,'disabled target')
expect(click(start,'gone',true),start,'missing target')
for(const anchor of [null,'gone','c']) {
  expect(click(freeze({...start,anchor}),'b',true),withChecks('11001','b'),'unavailable anchor falls back')
}`
  },
  {
    task: 'Podcast cuts',
    prompt: 'Fix our podcast cut list and remaining duration. Clamp each cut to the episode, discard empty or reversed cuts, and merge overlaps and touching cuts. Return the merged cuts in chronological order. remaining() should subtract only the unique cut time from the episode length. Keep both exports and never modify the original cuts.',
    files: {
      'cuts.js': `// duration is a nonnegative number of seconds.
// cuts is an unsorted array of [start,end] pairs in seconds. End is exclusive.
// Return an array of pairs in the same format.
export function normalize(cuts, duration) {
  return cuts.filter(([a,b]) => a < b)
}
`,
      'player.js': `import { normalize } from './cuts.js'
export function remaining(cuts, duration) {
  return duration - cuts.reduce((total,[a,b]) => total + b - a, 0)
}
`
    },
    tests: helpers + `import { normalize } from './cuts.js'
import { remaining } from './player.js'
function sample(raw,duration,expected,time,label) {
  const cuts=freeze(raw)
  expect(normalize(cuts,duration),expected,label)
  expect(remaining(cuts,duration),time,'remaining duration for '+label)
}
sample([[15,20],[1,6],[9,12],[4,9],[17,18]],25,[[1,12],[15,20]],9,'merged chain and contained cut')
sample([[-8,2],[9,16],[-6,-1],[16,18],[4,4],[5,4]],10,[[0,2],[9,10]],7,'clamp and discard')
sample([[3,6],[1,8],[4,5],[7,10]],10,[[1,10]],1,'nested intervals keep the farthest end')
sample([[1.25,2.5],[1.25,2.5]],4,[[1.25,2.5]],2.75,'duplicate fractional cut')
sample([[1,7],[-1,1]],5,[[0,5]],0,'entire episode')
sample([],12,[],12,'no cuts')
sample([[-1,2]],0,[],0,'zero duration')`
  },
  {
    task: 'Weekly opening hours',
    prompt: 'Fix the café’s open-now indicator and wait time. A shift includes its start and excludes its end. If end is earlier than start, the shift ends the next day. Support multiple shifts, overnight hours and a repeating week. minutesUntilOpen returns zero when open, otherwise minutes to the next start or null for an empty schedule. Preserve inputs.',
    files: {
      'hours.js': `// shifts = [{day,start,end}], unsorted. Day 0 is Sunday and 6 is Saturday.
// start, end and minute are integer minutes since local midnight (0–1439).
// Start and end are never equal. Every day has exactly 1440 minutes.
export function isOpen(shifts, day, minute) {
  return shifts.some(s => s.day === day && s.start <= minute && minute <= s.end)
}
export function minutesUntilOpen(shifts, day, minute) {
  const shift = shifts.find(s => s.day === day && s.start >= minute)
  return shift ? shift.start - minute : null
}
`
    },
    tests: helpers + `import { isOpen, minutesUntilOpen } from './hours.js'
const shifts=freeze([{day:6,start:1320,end:90},{day:1,start:780,end:1080},{day:1,start:540,end:720}])
function sample(day,minute,wait,label) {
  expect(isOpen(shifts,day,minute),wait===0,'open status for '+label)
  expect(minutesUntilOpen(shifts,day,minute),wait,'wait for '+label)
}
sample(1,539,1,'just before opening')
sample(1,540,0,'opening minute')
sample(1,720,60,'lunch break')
sample(1,900,0,'second shift')
sample(6,1400,0,'before midnight')
sample(0,89,0,'overnight at week boundary')
sample(0,90,1890,'overnight end')
sample(2,1200,5880,'several days ahead')
expect(isOpen([],3,17),false,'closed all week')
expect(minutesUntilOpen([],3,17),null,'no next start')
expect(minutesUntilOpen([{day:2,start:120,end:190}],2,200),10000,'next week')`
  },
  {
    task: 'Upload name collisions',
    prompt: 'Fix the batch upload names. Process incoming files in order, reserving each chosen name immediately. Compare whole names case-insensitively against existing files and prior choices. On conflict, insert " (2)", " (3)" and so on before the last extension, choosing the first free suffix. Treat existing suffixes as literal text. Preserve incoming spelling and leave inputs untouched.',
    files: {
      'uploads.js': `// Names are ASCII strings without paths, leading dots or trailing dots.
// Extensionless names get the suffix at the end.
// Return an array of chosen names in incoming order.
export function allocate(existing, incoming) {
  return incoming.map(name => existing.includes(name) ? name + ' (2)' : name)
}
`
    },
    tests: helpers + `import { allocate } from './uploads.js'
function batch(existing,incoming,expected,label) {
  expect(allocate(freeze(existing),freeze(incoming)),expected,label)
}
batch(['logo.png','logo (3).png'],['Logo.PNG','logo.png','LOGO.jpg'],
  ['Logo (2).PNG','logo (4).png','LOGO.jpg'],'first gap, case folding and reservations')
batch([],['a','A','a','A (2)'],['a','A (2)','a (3)','A (2) (2)'],'suffixes stay literal')
batch(['draft.tar.gz'],['draft.tar.gz','draft.tar (2).gz'],
  ['draft.tar (2).gz','draft.tar (2) (2).gz'],'only the last dot starts the extension')
batch(['doc (2).txt'],['doc.txt','doc.txt'],['doc.txt','doc (3).txt'],'reserve the unnumbered name first')
batch([],['New File.txt','New File.txt'],['New File.txt','New File (2).txt'],'spaces in names')
batch(['a'],[],[],'empty batch')`
  },
  {
    task: 'Results pagination',
    prompt: 'Fix the search results pager. Clamp the requested page to the valid range. Show page 1, the last page, the current page and up to radius pages on either side of the current page. Sort and deduplicate. Fill a gap of one missing page with its number and use a single "…" for longer gaps. Show no pages for zero results. Update the row range to agree with the pager.',
    files: {
      'pager.js': `// total is a nonnegative row count. size is a positive page size.
// page may be outside the one-based page range. radius is nonnegative.
// All inputs are integers. Return an array of page numbers and ellipsis strings.
export function pages(total,size,page,radius=1) {
  return Array.from({length:Math.ceil(total/size)},(_,i)=>i+1)
}
`,
      'results.js': `// Return [first,last] with one-based inclusive row numbers or [0,0] if empty.
export function rowRange(total,size,page) {
  return [(page-1)*size+1,page*size]
}
`
    },
    tests: helpers + `import { pages } from './pager.js'
import { rowRange } from './results.js'
expect(pages(120,10,6),[1,'…',5,6,7,'…',12],'default radius with two long gaps')
expect(pages(80,10,4,1),[1,2,3,4,5,'…',8],'single missing page on left')
expect(pages(78,10,5,1),[1,'…',4,5,6,7,8],'single missing page on right')
expect(pages(200,20,5,0),[1,'…',5,'…',10],'zero radius')
expect(pages(31,10,2,4),[1,2,3,4],'overlapping ranges')
expect(pages(83,10,12,2),[1,'…',7,8,9],'past the last page')
expect(pages(83,10,-4),[1,2,'…',9],'before the first page')
expect(pages(3,10,1),[1],'one page')
expect(pages(0,10,4),[],'no results')
expect(rowRange(83,10,12),[81,83],'last partial page')
expect(rowRange(83,10,0),[1,10],'first page')
expect(rowRange(83,10,5),[41,50],'middle rows')
expect(rowRange(0,10,2),[0,0],'empty row range')`
  }
]
