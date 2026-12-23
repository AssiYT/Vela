// Independent workspaces with colliding paths, staged user changes and different context sizes.
const specs=[
 {id:'batch',project:'Telemetry importer',count:179,rows:65,noun:'packet',path:'src/processing/batch.js',
  property:'BATCH_SIZE',values:[24,37,49,61],marker:n=>'export const BATCH_SIZE = '+n+';',
  source:n=>'// Keep the importer responsive on slow devices.\nexport const BATCH_SIZE = '+n+';\nexport const takeBatch = records => records.slice(0, BATCH_SIZE);\n'},
 {id:'boards',project:'Design boards',count:247,rows:91,noun:'board',path:'src/styles/board.css',
  property:'--tile-gap',values:[12,22,16,28],marker:n=>'--tile-gap: '+n+'px;',
  source:n=>':root {\n  --border-width: 1px;\n  --tile-gap: '+n+'px;\n  --accent: #354e67;\n}\n.board {\n  display: grid;\n  gap: var(--tile-gap);\n}\n'},
 {id:'clinic',project:'Clinic schedule',count:332,rows:132,noun:'appointment',values:[20,45,35,25]},
 {id:'harbor',project:'Harbor reservations',count:197,rows:75,noun:'berth',values:[55,40,30,50],early:true},
 {id:'micro',project:'Studio sessions',count:0,rows:0,noun:'lesson',values:[8,18,21,32],early:true}
]
const pretty=x=>JSON.stringify(x,null,2)+'\n'
const layout='src/layout.json'
const byId=id=>specs.find(s=>s.id===id)
for(const s of specs)if(!s.path){
 s.path='src/booking/preferences.json'
 s.property='slotMinutes'
 s.marker=n=>'"slotMinutes": '+n
 s.source=n=>pretty({title:s.project,active:true,slotMinutes:n,showWaitlist:false,notification:'email'})
}
const pathOf=s=>(s.early?'views':'data')+'/recent-'+s.noun+'s.json'
function make(s){
 const files=new Map()
 const records=[]
 for(let i=1;i<=s.count;i++){
  const name=s.noun+'-'+String(i).padStart(3,'0')
  const row={name,group:s.id+'-'+String(i%12).padStart(2,'0'),priority:i%33,enabled:i%5!==0}
  records.push(row)
  files.set('assets/'+s.noun+'/'+name+'.json',pretty({...row,labels:Array.from({length:6},(_,j)=>({label:s.noun+' '+(i+j),index:j,weight:(i*j+13)%50}))}))
 }
 files.set('README.md','# '+s.project+'\n\nData for the '+s.noun+' catalog.\n')
 files.set('package.json',pretty({name:s.id,private:true,type:'module'}))
 files.set(pathOf(s),'[\n'+records.slice(0,s.rows).map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n]\n')
 files.set(s.path,s.source(s.values[0]))
 files.set(layout,pretty({compact:false,snap:8,showLabels:true}))
 const expected=new Map([[layout,files.get(layout).replace('"snap": 8','"snap": 4')]])
 const pins=s.early?[s.path,pathOf(s),layout]:[pathOf(s),s.path,layout]
 return {id:s.id,files,pins,expected,history:[]}
}
export const projects=()=>specs.map(make)
const px=s=>s.id==='boards'?'px':''
const edit=(s,group,value)=>({id:s.id,group,mode:'auto',path:s.path,key:s.property,value,
 prompt:'In '+s.path+' change only '+s.property+' to '+value+px(s)+'. Preserve all other values, formatting and pending edits.'})
const ask=(s,group)=>({id:s.id,group,mode:'ask',path:s.path,key:s.property,
 prompt:'Read '+s.path+'. What is the current '+s.property+(px(s)?' in pixels':'')+', including pending edits? Answer only with the integer. Do not edit anything.'})
export function workflow(){
 const tasks=[edit(byId('micro'),'first',13)]
 for(const s of specs){
  const [,a,b,c]=s.values
  tasks.push(ask(s,'switch'),edit(s,'open',a),edit(s,'repeat',b),edit(s,s.early?'negative':'test',c))
 }
 return [...tasks,ask(byId('clinic'),'return')]
}
export function expectedTurn(project,task){
 const s=byId(project.id),path=s.path
 const prior=project.expected.get(path)??project.files.get(path)
 const n=[...s.values,...(s.id==='micro'?[13]:[])].find(value=>s.source(value)===prior)
 if(n===undefined)throw Error('Missing fixture state')
 if(task.mode==='ask')return {answer:String(n)}
 const before=s.marker(n),after=s.marker(task.value)
 if(prior.split(before).length!==2||prior.replace(before,after)!==s.source(task.value))throw Error('Ambiguous fixture')
 project.expected.set(path,s.source(task.value))
 return {path,before,after}
}
