// Only prompt and files enter the agent. Each module has two visible calls and
// six additional cases. The grader runs the same frozen inputs in QuickJS.
function fixture(task,file,fn,request,source,examples,hidden) {
  const calls=examples.map(([args,result])=>fn+'('+JSON.stringify(args).slice(1,-1)+') -> '+JSON.stringify(result))
  const cases=examples.map(([args,result],i)=>[args,result,'requested example '+(i+1)]).concat(hidden)
  return {
    task,files:{[file]:source},
    prompt:request+' Keep the export and leave inputs unchanged.\n'+calls.join('\n'),
    tests:`import { ${fn} } from './${file}'
function lock(x) {
  if(x && typeof x==='object') {
    Object.values(x).forEach(lock)
    Object.freeze(x)
  }
  return x
}
function same(a,b) {
  if(a===b)return true
  if(!a || !b || typeof a!=='object' || typeof b!=='object')return false
  if(Array.isArray(a)!==Array.isArray(b) || (Array.isArray(a) && a.length!==b.length))return false
  const keys=Object.keys(b)
  return keys.length===Object.keys(a).length && keys.every(k=>Object.hasOwn(a,k)&&same(a[k],b[k]))
}
for(const [args,expected,label] of ${JSON.stringify(cases)}) {
  verify(same(${fn}(...lock(args)),expected),label)
}`
  }
}

export const tasks=[
  fixture('Video cue magnet','cues.js','snap',
    'Fix the video timeline magnet. Snap a playhead to the nearest cue within the tolerance, including the boundary. An equal distance favors the earlier time. Leave the playhead in place when every cue is out of range.',
    `// Times and tolerance are nonnegative integer milliseconds. Cues can repeat in any order.
export function snap(time,cues,tolerance) {
  return cues.find(cue=>Math.abs(time-cue)<tolerance) ?? time
}
`,[
      [[100,[120,80],20],80],
      [[23,[15,24,30],10],24]
    ],[
      [[55,[],12],55,'empty track'],
      [[10,[19,3,7,3],2],10,'outside tolerance'],
      [[51,[50,52,49],6],50,'tie inside threshold'],
      [[61,[50,60,61,62],40],61,'exact time wins'],
      [[8,[0,20],8],0,'snap to start'],
      [[9,[14,14,100],5],14,'duplicates on boundary']
    ]),
  fixture('UTF-8 notification preview','snippet.js','preview',
    'Fit our notification preview into its UTF-8 byte budget. Keep a fitting string intact. If it overflows, show the longest whole-code-point prefix that fits together with one final … (three bytes). Use an empty string when even … exceeds the budget. Use plain JavaScript with code point arithmetic.',
    `// Valid Unicode strings and nonnegative integer byte budgets.
export function preview(text,budget) {
  return text.length<=budget ? text : text.slice(0,budget-1)+'…'
}
`,[
      [['A😀BC',6],'A…'],
      [['é雪',5],'é雪']
    ],[
      [['hello',4],'h…','reserve bytes for the ellipsis'],
      [['🙂abcde',7],'🙂…','astral character in the retained prefix'],
      [['äü雪abc',8],'äü…','stop at a code point boundary'],
      [['雪',2],'','ellipsis exceeds budget'],
      [['hi',2],'hi','small string fits intact'],
      [['x\u0301zzz',3],'…','zero remaining prefix bytes']
    ]),
  fixture('Stacked chart pixels','segments.js','widths',
    'Give every stacked bar an exact integer pixel total. Allocate pixels in proportion to each weight. Floor each share, then award leftover pixels one apiece by descending fractional remainder, breaking ties left to right. When the total weight is zero, use zero for every width.',
    `// Positive integer pixels. Nonnegative integer weights. All products fit in 32 bits.
export function widths(weights,pixels) {
  const total=weights.reduce((sum,n)=>sum+n,0)
  return weights.map(w=>Math.round(w*pixels/total))
}
`,[
      [[[1,1,1],10],[4,3,3]],
      [[[2,3,5],7],[1,2,4]]
    ],[
      [[[1,2,3],8],[1,3,4],'award two different remainders'],
      [[[0,0],4],[0,0],'all weights zero'],
      [[[],7],[],'empty bar'],
      [[[0,4,0,1],8],[0,6,0,2],'zero weights stay empty'],
      [[[4,4,4,4],2],[1,1,0,0],'fewer pixels than categories'],
      [[[1,11,21],10],[0,3,7],'largest fractional share beats the smallest']
    ]),
  fixture('Help center links','links.js','resolveLink',
    'Resolve internal help links against the folder of the base page. A leading slash starts at the root. Preserve the suffix from the earliest of ? and # exactly. An empty path keeps the base page. Collapse repeated slashes and dot segments, apply .. without crossing root, drop trailing slashes outside root and leave percent escapes intact.',
    `// Base is a normalized absolute file path. Links are always internal.
export function resolveLink(base,link) {
  return link.startsWith('/') ? link : base.slice(0,base.lastIndexOf('/')+1)+link
}
`,[
      [['/ui/menu/index','../tips?x=../b#hi'],'/ui/tips?x=../b#hi'],
      [['/a/page','#intro'],'/a/page#intro']
    ],[
      [['/a/b','../../../x/'],'/x','root clamp'],
      [['/a/b','/foo//bar/../.'],'/foo','absolute path'],
      [['/x','./../'],'/','root survives'],
      [['/p/q','%2E%2E/%2F'],'/p/%2E%2E/%2F','encoded components'],
      [['/p/q','?theme=dark//light'],'/p/q?theme=dark//light','query only'],
      [['/a/b/c','d#z?../'],'/a/b/d#z?../','fragment starts the opaque suffix']
    ]),
  fixture('Spreadsheet row paste','paste.js','cells',
    'Parse one spreadsheet CSV row into cell strings. Commas separate fields outside double quotes. Quoted cells may include commas and line breaks. Decode doubled double quotes within them. Preserve spaces and empty fields, including the last field.',
    `// Input is one valid record without a terminating line break. Quotes only wrap entire cells.
export function cells(row) {
  return row.split(',').map(value=>value.trim())
}
`,[
      [['one,"two,three",'],['one','two,three','']],
      [['"say ""hi""", ok'],['say "hi"',' ok']]
    ],[
      [[''],[''],'empty row is one blank cell'],
      [[',,'],['','',''],'adjacent empty cells'],
      [['"a\r\nb",z'],['a\r\nb','z'],'preserve embedded line break'],
      [['"","""",x'],['','"','x'],'literal quote cell'],
      [[' a ,b ,  '],[' a ','b ','  '],'preserve unquoted spaces'],
      [['"p,""q"",r","x,y"'],['p,"q",r','x,y'],'commas around escaped quotes']
    ]),
  fixture('Plugin startup order','startup.js','startup',
    'Build the startup list for the requested plugins. Visit roots left to right. For each plugin, recursively visit its prerequisites in listed order, then append that plugin once. Shared prerequisites run once. Return null if a reachable dependency is missing, including a requested root. Also return null for a reachable cycle. Skip disconnected components.',
    `// graph maps unique plugin names to arrays of prerequisite names.
export function startup(graph,roots) {
  return [...new Set(roots.flatMap(id=>[...(graph[id]||[]),id]))]
}
`,[
      [[{editor:['theme','sync'],theme:['base'],sync:['base'],base:[]},['editor']],['base','theme','sync','editor']],
      [[{a:['b'],b:['a']},['a']],null]
    ],[
      [[{a:[],b:['a'],c:['a']},['c','b','c']],['a','c','b'],'shared dependency and repeated roots'],
      [[{a:['b'],b:['c']},['a']],null,'missing deep dependency'],
      [[{a:[]},['x']],null,'missing root'],
      [[{a:[],z:['z']},['a']],['a'],'skip disconnected cycle'],
      [[{a:['a']},['a']],null,'self edge'],
      [[{a:['missing']},[]],[],'empty request']
    ]),
  fixture('Autosave status chip','status.js','status',
    'Replay the autosave events for my status chip. Start saved at revision zero. Every edit sets a new dirty revision and supersedes pending work. A send for that revision changes dirty and failed states to saving. Only while saving may a matching ok set saved and a matching error set failed. Skip all other events. Return the final state and revision as a pair.',
    `// Event tuples have a type and a positive integer revision. Edit revisions strictly increase.
export function status(events) {
  const [type,rev]=events.at(-1)??['ok',0]
  return [{edit:'dirty',send:'saving',ok:'saved',error:'failed'}[type],rev]
}
`,[
      [[[['edit',1],['send',1],['edit',2],['ok',1]]],['dirty',2]],
      [[[['edit',4],['send',4],['error',4],['send',4]]],['saving',4]]
    ],[
      [[[]],['saved',0],'empty log'],
      [[[['edit',2],['ok',2]]],['dirty',2],'unsolicited acknowledgement'],
      [[[['edit',1],['send',1],['ok',1],['error',1]]],['saved',1],'late error after success'],
      [[[['edit',2],['send',2],['error',2],['ok',2]]],['failed',2],'success needs a fresh send'],
      [[[['edit',3],['send',3],['edit',9],['send',9],['error',3]]],['saving',9],'old response during another save'],
      [[[['edit',6],['send',6],['error',6],['send',6],['ok',6]]],['saved',6],'successful retry']
    ]),
  fixture('Nested preference patch','prefs.js','patch',
    'Apply a JSON settings patch recursively. A plain object patch merges into the existing object, starting with an empty object for any other base type. A null value inside a patch object deletes that key. Arrays replace whole values and keep their null entries. At the root, a null patch yields null. All other scalar patches replace their base.',
    `// Inputs are JSON data. Keys are simple lowercase words.
export function patch(base,delta) {
  return { ...base, ...delta }
}
`,[
      [[{ui:{size:2,theme:'light'},data:1},{ui:{theme:null,font:'a'}}],{ui:{size:2,font:'a'},data:1}],
      [[{pins:[1,2]},{pins:[null]}],{pins:[null]}]
    ],[
      [[{a:[1,2]},{a:{b:3,c:null}}],{a:{b:3}},'array to object'],
      [[{p:{q:{x:1,y:2}}},{p:{q:{x:null,y:false}}}],{p:{q:{y:false}}},'deep delete and false'],
      [[{a:1},null],null,'root deletion'],
      [[{a:1},[0,null,{x:null}]],[0,null,{x:null}],'whole array replacement'],
      [[null,{a:null,b:{missing:null}}],{b:{}},'missing keys and empty object'],
      [[true,0],0,'scalar root']
    ])
]
