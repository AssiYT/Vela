'use strict'

// Each edit targets the original fixture and passes its public walks.
// Start each additional walk in a fresh preview, including for the reference.
const walk=(text,...buttons)=>[
  ...buttons.map(name=>({op:'click',name})),
  {op:'visible',text}
]
const cases={
  postage:[
    'delivery charge on empty basket','units * 14 + (pickup ? 0 : 5)',
    walk('Total: $0','Add print','Remove print')
  ],
  tabs:[
    'active tab toggles off',"setActive(active==='Notes'?'Outline':'Notes')}>Notes",
    walk('Sketch ideas','Notes','Notes')
  ],
  undo:[
    'removes every matching block','blocks.filter(block=>block!==blocks[blocks.length-1])',
    walk('Layout: Photo / Heading (2)','Add photo','Add heading','Add photo','Undo')
  ],
  pagination:[
    'counts an extra page','Math.ceil(length/size)+1',
    walk('Page: 3','Next','Next','Next')
  ],
  weekday:[
    'Monday treated as missing','day && day<4 ? day+1 : 0',
    walk('Ships: Tuesday','Next business day','Next business day','Next business day')
  ],
  bookmarks:[
    'removes oldest instead of selected','list.slice(1)',
    walk('Saved: Birch','Toggle Birch','Toggle Elm','Toggle Elm')
  ],
  playlist:[
    'only wraps backward','index+delta<0 ? total-1 : index+delta',
    walk('Playing: Dawn Rain','Previous track','Next track')
  ],
  laps:[
    'minimum one relay lap','relay ? Math.max(1,laps)*6 : laps*3',
    walk('Score: 0','Toggle relay','Finish lap','Reset laps')
  ],
  inbox:[
    'toggles filter instead of selecting read',"setFilter(filter==='new'?'read':'new')}>Read only",
    walk('Files received','Read only')
  ],
  clock:[
    'drops zero minutes',"minutes ? minutes + ':' + String(remainder).padStart(2,'0') : String(remainder)",
    walk('Timer: 0:45','Subtract time','Subtract time')
  ]
}

module.exports=()=>require('./flows.cjs')().filter(f=>Object.hasOwn(cases,f.name)).map(f=>{
  const [kind,replace,...extraSteps]=cases[f.name]
  const find=f.name==='bookmarks'?'list.filter(item=>item===key)':f.find
  if(f.files[f.brokenPath].split(find).length!==2)throw Error('Ambiguous mutant for '+f.name)
  return {...f,mutants:[{path:f.brokenPath,find,replace,kind}],extraSteps:structuredClone(extraSteps)}
})
