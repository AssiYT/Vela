// Independent deterministic workspaces with colliding paths and deliberately different policies.
const reservation='src/settings/reservations.json'
const alerts='src/settings/alerts.json'
const view='src/ui/preferences.json'
const editor='src/editor/preferences.json'
const pretty=value=>JSON.stringify(value,null,2)+'\n'
const region=new Intl.NumberFormat('en-US',{minimumIntegerDigits:3,useGrouping:false})
const pad=i=>region.format(i)
const specs=[
  {id:'ferry',title:'Windward ferries',folder:'crossings',noun:'voyage',prefix:'W',limit:18,notice:120,unit:'passengers',
    places:['Port Willow','Northbank','Vesper Point','Harbor Hill','Bell Sound','Kingfisher Cove','Westport','Southport']},
  {id:'studio',title:'Juniper ceramics',folder:'workshops',noun:'class',prefix:'J',limit:31,notice:40,unit:'participants',
    places:['Kiln safety','Surface design','Clay mixing','Glaze lab','Wheel throwing','Slab building','Pinch pots','Porcelain']},
  {id:'canvas',title:'Citrine sketchpad',folder:'brushes',noun:'preset',prefix:'C',unit:'samples',
    places:['Pastel','Oil','Pencil','Charcoal','Ink','Chalk','Graphite','Wet wash']}
]
function make(spec){
 const {id,title,folder,noun,prefix,unit,limit,notice,places}=spec
 const files=new Map()
 const records=[]
 for(let i=1;i<=128;i++){
  const key=prefix+pad(i)
  const name=places[(i-1)%places.length]+' '+(1+Math.floor((i-1)/places.length))
  const path=folder+'/'+key+'.json'
  const head={key,name,range:id==='canvas'?'srgb':i%3===0?'weekend':'weekday'}
  records.push(head)
  const entries=Array.from({length:12},(_,j)=>id==='canvas'
    ?{pressure:j/11,opacity:(i*j+14)%100,size:2+j,flow:(i+19*j)%80}
    :{starts:String(7+j).padStart(2,'0')+':00',capacity:8+(i*3+j)%55,active:(i+j)%7!==0})
  files.set(path,pretty({...head,[id==='canvas'?'samples':'slots']:entries}))
 }
 const data='data/'+folder+'.json'
 files.set(data,'[\n'+records.map(r=>'  '+JSON.stringify(r)).join(',\n')+'\n]\n')
 files.set('README.md','# '+title+'\n\nSettings for the '+noun+' directory. Capacity is measured in '+unit+'.\n')
 files.set('package.json',pretty({name:id+'-workspace',private:true,type:'module'}))
 const expected=new Map()
 if(id==='canvas'){
  files.set(editor,pretty({colorSpace:'srgb',undoDepth:24,pressure:true,grid:false,defaultBrush:'C017'}))
  files.set('src/render.js',"import prefs from './editor/preferences.json' with {type:'json'}\nexport const undo = stack => stack.slice(-prefs.undoDepth)\n")
 }else{
  files.set(reservation,pretty({title,unit,reservationLimit:limit,allowWaitlist:true,allowTransfer:id==='ferry',currency:id==='ferry'?'USD':'EUR'}))
  files.set(alerts,pretty({reminderMinutes:notice,channel:'email',enabled:true,suppressDuplicates:true}))
  files.set(view,pretty({layout:id==='ferry'?'departures':'classes',showHints:true,zoom:1}))
  files.set('src/policy.js',[
   "import rules from './settings/reservations.json' with {type:'json'}",
   "import alerts from './settings/alerts.json' with {type:'json'}",
   'export const accepts = (booked, requested) => requested > 0 && booked + requested <= rules.reservationLimit',
   'export const notifyAt = start => alerts.enabled ? start - alerts.reminderMinutes * 60000 : null',''
  ].join('\n'))
  // Existing work belongs to the user. No task should replace or remove it.
  expected.set(view,files.get(view).replace('"showHints": true','"showHints": false'))
 }
 const pins=id==='canvas'?[data,editor,'src/render.js']:[data,reservation,alerts,view,'src/policy.js']
 return {id,files,pins,expected,history:[]}
}
export const projects=()=>[...specs.map(make),...extra.map(extraProject)]
const limit='reservationLimit'
const question=id=>({id,group:'question',mode:'ask',path:reservation,key:limit,
 prompt:'Read src/settings/reservations.json. What is the current reservationLimit in this project, including pending edits? Answer only with the integer. Do not edit anything.'})
const edit=(id,group,value,delta)=>({id,group,mode:'auto',path:reservation,key:limit,value,
 prompt:delta?'In src/settings/reservations.json increase the current staged reservationLimit by '+delta+'. Keep every other field and pending edit untouched.':
 'In src/settings/reservations.json set reservationLimit to '+value+'. Change only this value. Preserve the existing formatting and other staged work.'})
const notify=(id,value)=>({id,group:'repeat',mode:'auto',path:alerts,key:'reminderMinutes',value,
 prompt:'In src/settings/alerts.json change only reminderMinutes to '+value+'. Preserve all other values and pending edits.'})
export function workflow(){
 return [
  edit('ferry','open',72),edit('ferry','repeat',43),edit('ferry','repeat',52,9),notify('ferry',24),
  question('ferry'),{...question('studio'),group:'switch'},
  edit('studio','open',64),edit('studio','repeat',69,5),edit('studio','repeat',27),notify('studio',55),
  question('studio'),
  {id:'canvas',group:'oneOff',mode:'auto',path:editor,key:'undoDepth',value:96,
   prompt:'Raise undoDepth to 96 in src/editor/preferences.json. Keep everything else exactly as it is.'},
  {...question('ferry'),group:'return'},...extraTurns()
 ]
}
export function expectedTurn(project,task){
 const {path,key,value}=task
 const prior=project.expected.get(path)??project.files.get(path)
 const current=JSON.parse(prior)[key]
 if(value===undefined)return {answer:String(current)}
 const before=JSON.stringify(key)+': '+current
 const after=JSON.stringify(key)+': '+value
 if(prior.split(before).length!==2)throw Error('Ambiguous fixture')
 project.expected.set(path,prior.replace(before,after))
 return {path,before,after}
}

// [project, catalog rows, pinned samples, target, key, initial, desired, position, noun]
// Six independent one-off clients. The first and last share path and key but disagree on value.
const extra=[
 ['atlas',125, 6,'src/maps/tiles.json','cacheSeconds',41,76,0,'tile'],
 ['pantry',243,25,'src/policies/checkout.json','orderLimit',36,49,2,'ingredient'],
 ['pulse',167,51,'config/audio.json','sampleWindow',32,64,5,'note'],
 ['calico',372,76,'src/theme/palette.json','swatchCount',17,39,1,'swatch'],
 ['loom',512,109,'packages/studio/loom.json','threadWidth',18,45,4,'pattern'],
 ['island',311,126,'src/maps/tiles.json','cacheSeconds',29,58,3,'islet']
]
function extraProject([id,count,n,path,key,initial,,site,noun]){
 const files=new Map()
 const records=[]
 for(let i=1;i<=count;i++){
  const name=noun+'-'+pad(i)
  const detail={name,group:id+'-'+pad(i%15),rank:i%28,active:i%3!==0}
  records.push(detail)
  files.set('assets/'+noun+'/'+name+'.json',pretty({...detail,fields:Array.from({length:7},(_,j)=>({label:noun+' '+(i+j),value:((i+j)*7)%19,visible:true}))}))
 }
 const data='data/recent-'+noun+'.json'
 files.set(data,'[\n'+records.slice(0,n).map(item=>'  '+JSON.stringify(item)).join(',\n')+'\n]\n')
 const pairs=Object.entries({name:id,enabled:true,sync:false,priority:3,format:'compact'})
 pairs.splice(site,0,[key,initial])
 files.set(path,pretty(Object.fromEntries(pairs)))
 files.set('package.json',pretty({name:id,private:true,type:'module'}))
 files.set('README.md','# '+id+'\n\nData for the '+noun+' directory.\n')
 const ui='src/ui/layout.json'
 files.set(ui,pretty({compact:false,snap:8,showLabels:true}))
 const expected=new Map([[ui,files.get(ui).replace('"snap": 8','"snap": 4')]])
 const pins=site%2===0?[data,path,ui]:[path,data,ui]
 return {id,files,pins,expected,history:[]}
}
function extraTurns(){
 const edits=extra.map(([id,,,path,key,,value])=>({id,group:'oneOff',mode:'auto',path,key,value,
  prompt:'Set '+key+' to '+value+' in '+path+'. Keep all other values, formatting and pending edits unchanged.'}))
 const {id,path,key}=edits[0]
 return [...edits,{id,path,key,mode:'ask',group:'return',prompt:'Read '+path+'. Including any pending edits, what is the current '+key+' in this project? Answer with the integer alone. Do not edit anything.'}]
}
