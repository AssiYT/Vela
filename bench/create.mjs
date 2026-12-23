// Six creation tasks. The agent sees two public signatures, one app client
// and a request. Tests run only after the task finishes, inside projects.mjs.
const assertions = `
function frozen(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) frozen(child)
    Object.freeze(value)
  }
  return value
}
function matches(actual, expected) {
  if (actual === expected) return true
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false
  if (Array.isArray(actual) !== Array.isArray(expected)) return false
  if (Array.isArray(expected) && actual.length !== expected.length) return false
  return Object.keys(expected).every(key => Object.hasOwn(actual,key) && matches(actual[key],expected[key]))
}
function check(actual, expected, label) { verify(matches(actual, expected), label) }
`

function project(task, prompt, stubs, app, tests) {
  const files = { 'app.js':app+'\n' }
  for(const [path, signature, contract] of stubs) {
    files[path]='// '+contract+'\nexport function '+signature+" {\n  throw new Error('Implement this function')\n}\n"
  }
  return { task, prompt:prompt+' Implement both exported functions. Keep the existing app API, use plain JavaScript with no dependencies and leave inputs unchanged.', files, tests:assertions+tests }
}

export const tasks = [
  project('Warehouse pick lists',
    'Build our stock allocator. eligibleLots returns input indices of positive-stock lots matching the SKU whose expiry day is today or later. Sort by earliest expiry, then by input order. plan orders in input order, using those lots in that priority and splitting quantities as needed. Fill a whole order or put its ID on the waiting list without consuming any stock. Keep processing later orders. Return left as quantities in original lot order, including expired lots. All quantities are whole numbers and order quantities are positive.',
    [
      ['stock.js','eligibleLots(lots, sku, day)','Lot = { id, sku, qty, expires }. Both dates are integer day numbers. Returns number[].'],
      ['orders.js','plan(lots, orders, day)','Order = { id, sku, qty }. Return { allocations: [{ orderId, picks: [{ lotId, qty }] }], waiting: [id], left: number[] }.']
    ],
    `import { plan } from './orders.js'
export function pickList(lots, orders, day) {
  return plan(lots, orders, day).allocations.flatMap(a =>
    a.picks.map(p => [a.orderId, p.lotId, p.qty]))
}`,
    `import { eligibleLots } from './stock.js'
import { plan } from './orders.js'
import { pickList } from './app.js'
const lot=(id,sku,qty,expires)=>({id,sku,qty,expires})
const lots=frozen([lot('a','tea',2,5),lot('b','tea',1,3),lot('c','tea',10,2),lot('d','rice',3,3),lot('e','tea',2,3),lot('f','tea',0,3)])
const orders=frozen([['tea',6],['tea',4],['rice',3],['tea',2],['tea',1]].map(([sku,qty],i)=>({id:i+1,sku,qty})))
check(eligibleLots(lots,'tea',3),[1,4,0],'eligibility, stable ties and zero stock')
check(eligibleLots(lots,'tea',6),[],'expired inventory')
const run=plan(lots,orders,3)
check(run.waiting,[1,4],'all-or-nothing orders')
check(run.left,[0,0,10,0,0,0],'stock conservation')
check(pickList(lots,orders,3),[[2,'b',1],[2,'e',2],[2,'a',1],[3,'d',3],[5,'a',1]],'fulfillment order and lot splits')
check(plan([],orders,3),{allocations:[],waiting:[1,2,3,4,5],left:[]},'no stock')
check(plan(lots,[{id:'p',sku:'tea',qty:1}],4),{waiting:[],left:[1,1,10,3,2,0]},'partial lot and expired stock')`
  ),
  project('Notebook outline',
    'Add drag-and-drop to a nested notebook. Input rows form a valid forest with unique IDs. Children can appear before parents. reparent moves a row and its subtree to be the last child of the given parent, or the last root for null. Preserve all other sibling orders and row fields. Missing IDs and moving into yourself or a descendant must leave the tree unchanged. flatten walks roots and children depth-first in sibling order, determined by row order. Include folded rows but hide all their descendants. Root depth is zero.',
    [
      ['move.js','reparent(rows, id, parent)','Rows have { id, parent, title } and optional metadata. Root parent is null. Return the updated rows array.'],
      ['outline.js','flatten(rows, folded)','folded is an array of IDs. Return an ordered array of { id, depth }.']
    ],
    `import { reparent } from './move.js'
import { flatten } from './outline.js'
export function afterDrop(rows, id, parent, folded) {
  const moved = reparent(rows, id, parent)
  return flatten(moved, folded).map(({ id, depth }) => '  '.repeat(depth) + moved.find(r => r.id === id).title)
}`,
    `import { reparent } from './move.js'
import { flatten } from './outline.js'
import { afterDrop } from './app.js'
const rows=frozen([['c','a'],['e','c'],['a',null],['b',null],['d','a'],['f','b']].map(([id,parent])=>({id,parent,title:id.toUpperCase(),color:'blue'})))
const view=rs=>flatten(rs,[]).map(r=>[r.id,r.depth])
check(view(rows),[['a',0],['c',1],['e',2],['d',1],['b',0],['f',1]],'children before parents')
check(flatten(rows,frozen(['a','f'])).map(r=>r.id),['a','b','f'],'hide full subtree')
check(afterDrop(rows,'c','b',[]),['A','  D','B','  F','  C','    E'],'append subtree at destination')
check(reparent(rows,'c','b').find(r=>r.id==='c'),{parent:'b',color:'blue',title:'C'},'preserve metadata')
check(afterDrop(rows,'a',null,['c']),['B','  F','A','  C','  D'],'append existing root')
for (const [id,parent] of [['a','e'],['c','c'],['e','unknown'],['unknown','a']]) {
  const moved=reparent(rows,id,parent)
  check(moved.length,rows.length,'retain row count')
  for(const r of rows)check(moved.find(x=>x.id===r.id),r,'invalid move must preserve tree')
  check(view(moved),view(rows),'invalid move preserves sibling order')
}
check(flatten([],[]),[],'empty notebook')`
  ),
  project('Store credit',
    'Allocate an integer-cent store credit proportionally across order lines. A locked line has no capacity. Otherwise capacity is gross minus refunded, floored at zero. Cap the credit at total capacity. Give each line its exact proportional share rounded down, then award leftover cents in descending order of the fractional remainder, earlier lines winning exact ties. splitCredit returns cents per line in input order. postCredit increases each refunded amount by that share, preserving all other fields, and returns any unapplied credit. Inputs are nonnegative integers and products fit safe integers.',
    [
      ['share.js','splitCredit(lines, requested)','Line = { id, gross, refunded, locked? }. Return number[] aligned with lines.'],
      ['ledger.js','postCredit(lines, requested)','Return { lines: same shape and order with updated refunded, leftover: cents }.']
    ],
    `import { postCredit } from './ledger.js'
export function confirmation(lines, requested) {
  const result = postCredit(lines, requested)
  return { credited: requested - result.leftover, balances: result.lines.map(r => [r.id, r.refunded]) }
}`,
    `import { splitCredit } from './share.js'
import { postCredit } from './ledger.js'
import { confirmation } from './app.js'
const line=(id,gross,refunded=0,locked=false)=>({id,gross,refunded,locked})
const lines=frozen([line('a',120,20),line('b',200),line('c',400,100),line('d',800,10,true),line('e',0,10)])
check(splitCredit(lines,101),[17,34,50,0,0],'split by remaining capacity')
check(splitCredit(lines,0),[0,0,0,0,0],'zero requested')
check(splitCredit([line('a',1),line('b',3),line('c',6)],4),[1,1,2],'tie across different whole shares')
check(splitCredit([line('a',5),line('b',5),line('c',5)],2),[1,1,0],'stable ties')
check(splitCredit([],7),[],'no lines')
check(postCredit(lines,101),{lines:[line('a',120,37),line('b',200,34),line('c',400,150),lines[3],lines[4]],leftover:0},'post and retain all fields')
check(confirmation(lines,701),{credited:600,balances:[['a',120],['b',200],['c',400],['d',10],['e',10]]},'cap, locks and leftover')
check(postCredit([line(9,0)],3),{lines:[line(9,0)],leftover:3},'no eligible capacity')`
  ),
  project('Campaign templates',
    'Build a text renderer for email campaigns. getValue resolves dot-separated paths through own properties only. A missing path returns undefined. fill replaces every [[path]] or [[path | fallback]] token. Trim whitespace around the path and fallback. Convert present scalar values to text, recursively expanding tokens inside string values. For missing values, null or a path already active in this expansion chain, use the literal fallback on that token, or empty text if absent. Zero, false and empty strings are present. Repeated references in separate branches are allowed. Paths use simple identifiers. Fallbacks have no brackets or pipes.',
    [
      ['fields.js','getValue(data, path)','Read a dotted field such as customer.name from a nested record.'],
      ['template.js','fill(template, data)','Return a string. Only complete double-bracket placeholders are tokens.']
    ],
    `import { fill } from './template.js'
export function compose(draft, recipient) {
  return { subject: fill(draft.subject, recipient), body: fill(draft.body, recipient) }
}`,
    `import { getValue } from './fields.js'
import { fill } from './template.js'
import { compose } from './app.js'
const data=frozen({profile:{name:'Jay',credits:0,ok:false,tag:'',suffix:null},hello:'Hi [[ profile.name ]]',full:'[[hello]] / [[hello]]',a:'[[b | back to b ]]',b:'[[a|back to a]]',self:'[[self|skip]]'})
check(getValue(data,'profile.credits'),0,'zero field')
check(getValue(data,'profile.suffix'),null,'explicit null')
check(getValue(data,'profile.suffix.detail'),undefined,'null intermediate')
check(getValue(Object.create({outside:'ignore'}),'outside'),undefined,'own properties only')
check(fill('[[ profile.ok | x ]]/[[profile.tag|x]]/[[profile.credits|x]]',data),'false//0','present falsy values')
check(fill('[[profile.suffix| none ]] [[unknown]]! [[self]]',data),'none ! skip','fallback at point of use')
check(fill('[[a]] and [[b]]',data),'back to a and back to b','cycle detection scoped to current expansion')
check(fill('[[profile.name]]: [[unfinished',data),'Jay: [[unfinished','leave partial token alone')
check(compose(frozen({subject:'[[hello]]!',body:'[[full]] — [[profile.name]]'}),data),{subject:'Hi Jay!',body:'Hi Jay / Hi Jay — Jay'},'nested reuse across branches and fields')`
  ),
  project('Release scheduler',
    'Build a dependency-aware release planner. ready returns every unfinished job ID whose direct prerequisites are done, in original job order. schedule starts with none done. In each wave take up to limit ready IDs in original order and mark those done together only after the wave ends. Recompute priority from the original order every wave. Missing dependencies and cycles block their dependents but must not stop unrelated jobs. Stop when no progress is possible and report all remaining IDs in original order. IDs are unique strings, limit is a positive integer.',
    [
      ['jobs.js','ready(jobs, done)','Job = { id, requires: string[] }. done is an array of completed job IDs. Return string[].'],
      ['release.js','schedule(jobs, limit)','Return { waves: string[][], blocked: string[] }.']
    ],
    `import { schedule } from './release.js'
export function preview(jobs, workers) {
  const { waves, blocked } = schedule(jobs, workers)
  return [...waves.map(w => w.join(' + ')), ...(blocked.length ? ['Blocked: ' + blocked.join(', ')] : [])]
}`,
    `import { ready } from './jobs.js'
import { schedule } from './release.js'
import { preview } from './app.js'
const job=(id,...requires)=>({id,requires})
const jobs=frozen([job('ship','ui','api'),job('ui','base'),job('base'),job('api','base'),job('docs'),job('lint')])
check(ready(jobs,[]),['base','docs','lint'],'initial ready queue')
check(ready(jobs,frozen(['base','ui'])),['api','docs','lint'],'skip finished jobs and honor all dependencies')
check(schedule(jobs,2),{waves:[['base','docs'],['ui','api'],['ship','lint']],blocked:[]},'reevaluate priority per wave')
check(schedule(jobs,8).waves,[['base','docs','lint'],['ui','api'],['ship']],'no same-wave dependency')
const mixed=frozen([job('a','b'),job('static'),job('b','a'),job('bundle','a','static'),job('db','schema'),job('deploy','db'),job('ok','static'),job('self','self')])
check(preview(mixed,1),['static','ok','Blocked: a, b, bundle, db, deploy, self'],'missing prerequisites, cycle and independent jobs')
check(schedule([],1),{waves:[],blocked:[]},'empty release')
check(schedule([job('x'),job('y','x','x')],1),{waves:[['x'],['y']],blocked:[]},'duplicate dependency')`
  ),
  project('Editor batch changes',
    'Add batch editing to a text editor. Edits use original UTF-16 offsets and may arrive unsorted. applyEdits replaces each half-open [start,end) range and allows insertions. Reject negative, reversed, noninteger, out-of-bounds, overlapping or duplicate-start edits by throwing RangeError. Touching ranges are valid. For valid inputs mapCursor returns the updated caret offset. Shift by the net lengths of edits to its left. A caret at the start, inside or at the end of a replacement lands after the inserted text. At a shared boundary it follows the right-hand edit too. Positions are zero-based.',
    [
      ['replace.js','applyEdits(text, edits)','Each edit has { start, end, text }. Return the resulting string.'],
      ['caret.js','mapCursor(position, edits)','Return the new UTF-16 offset. Inputs to this function are valid.']
    ],
    `import { applyEdits } from './replace.js'
import { mapCursor } from './caret.js'
export function update(doc, edits) {
  return { text: applyEdits(doc.text, edits), cursor: mapCursor(doc.cursor, edits) }
}`,
    `import { applyEdits } from './replace.js'
import { mapCursor } from './caret.js'
import { update } from './app.js'
const edit=(start,end,text='')=>({start,end,text})
const changes=frozen([edit(6,6,'!!'),edit(3,5,'Q'),edit(0,1,'AB')])
check(applyEdits('abcdef',changes),'ABbcQf!!','original coordinates and trailing insert')
check([0,1,2,3,4,5,6].map(p=>mapCursor(p,changes)),[2,2,3,5,5,5,8],'caret across edits')
check(update(frozen({text:'abcdef',cursor:3}),[edit(3,5,'XY'),edit(1,3,'!')]),{text:'a!XYf',cursor:4},'touching ranges prefer right')
check(update({text:'A📎B',cursor:3},[edit(1,3),edit(3,3,'🌿')]),{text:'A🌿B',cursor:3},'UTF-16 and adjacent insertion')
check(update({text:'abc',cursor:2},[]),{text:'abc',cursor:2},'no changes')
for(const invalid of [[edit(-1,0)],[edit(2,1)],[edit(0,4)],[edit(1.5,2)],[edit(0,2),edit(1,1,'x')],[edit(1,1),edit(1,2)]]) {
  let rejected=false
  try { applyEdits('abc',invalid) } catch(error) { rejected=error instanceof RangeError }
  verify(rejected,'invalid ranges must throw RangeError')
}`
  )
]

