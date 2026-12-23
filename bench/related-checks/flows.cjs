'use strict'
const see=text=>({op:'visible',text})
const walk=(...steps)=>steps.map(s=>typeof s==='string'?{op:'click',name:s}:s)
const quote=JSON.stringify
const palette=['#284f55','#704730','#394284','#315a42','#663c65']

// Every record is reachable through the library index.
function library(groups,titles) {
  const files={}, names=[]
  for(const group of groups)for(const title of titles) {
    const n=names.length
    const name='item'+n
    names.push(name)
    files['records/'+name+(n%2?'.ts':'.js')]='export default '+quote({title:group+' '+title,length:3+n%7})+'\n'
  }
  files['records/index.ts']=names.map(n=>'import '+n+' from "./'+n+'"').join('\n')+'\nexport const collection = ['+names.join(',')+']\n'
  return files
}

// Only files are project inputs. Start each walk on a fresh page.
module.exports=function flows(){
  const fixtures=[]
  function add(name,kind,title,lib,exports,helper,model,buttons,output,find,replace,steps,guardSteps,extras={}){
    const files={}
    const dir=kind==='vite'?'src/':''
    const ui=dir+'App.'+(kind==='jsx'?'jsx':'tsx')
    if(dir){
      files['index.html']='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      files['src/main.tsx']=`import React from 'react'
import {createRoot} from 'react-dom/client'
import App from './App'
createRoot(document.getElementById('root')!).render(<App />)
`
    }
    const tone=palette[fixtures.length%palette.length]
    files[dir+'Frame.jsx']=`import React from 'react'

export default function Frame({title,children}) {
  return <main>
    <style>{`+quote('body{margin:0;color:#242b33;background:#f4f4f6;font:16px/1.5 system-ui}main{max-width:34rem;margin:6vh auto;background:white;padding:22px;border-radius:20px}h1{font-size:26px;margin:0 0 16px}button{background:'+tone+';color:white;font:inherit;border:0;border-radius:9px;padding:8px 12px;margin:3px;cursor:pointer}button:focus-visible{outline:3px solid orange}output{display:block;font-weight:600;margin:18px 0}article{padding:10px 0;border-bottom:1px solid #ddd}')+`}</style>
    <h1>{title}</h1>
    {children}
  </main>
}
`
    files[ui]=[
      "import React, {useState} from 'react'",
      "import Frame from './Frame'",
      "import {"+exports+"} from './"+lib+"'",
      ...(extras['records/index.ts']?["import {collection} from './records'"]:[]),
      '', 'export default function App() {',
      ...model.split('\n').map(l=>'  '+l),
      '  return <Frame title='+quote(title)+'>',
      ...Object.entries(buttons).map(([label,action])=>'    <button onClick={()=>'+action+'}>'+label+'</button>'),
      ...output.split('\n').map(l=>'    '+l),
      '  </Frame>', '}', ''
    ].join('\n')
    const modulePath=dir+lib+(kind==='jsx'?'.js':'.ts')
    files[modulePath]=helper+'\n'
    for(const [path,code] of Object.entries(extras))files[dir+path]=code
    const brokenPath=helper.includes(find)?modulePath:ui
    if(files[brokenPath].split(find).length!==2)throw Error('Ambiguous correction in '+name)
    fixtures.push({name,files,steps,brokenPath,find,replace,guardSteps})
  }

  add('postage','vite','Print shop','shop/invoice','invoice',
    `export function invoice(units: number, pickup: boolean) {
  const postage = pickup || units===0 ? 0 : 5
  return units * (14 + postage)
}`,
    'const [prints,setPrints] = useState(0)\nconst [pickup,setPickup] = useState(false)',
    {'Add print':'setPrints(n=>n+1)','Remove print':'setPrints(n=>Math.max(0,n-1))','Collect in store':'setPickup(true)'},
    '<p>Art print $14 each. Delivery is $5 per order.</p>\n<output>Prints: {prints}</output>\n<output>Total: {"$" + invoice(prints,pickup)}</output>',
    'units * (14 + postage)','units * 14 + postage',
    walk('Add print',see('Total: $19'),'Add print',see('Prints: 2'),see('Total: $33')),
    walk('Collect in store','Add print','Add print',see('Total: $28'),'Remove print',see('Total: $14')))

  add('tabs','jsx','Project notebook','sections','sections',
    `export const sections = {Outline:'Brief ready',Notes:'Sketch ideas',Files:'Two attachments'}`,
    "const [active,setActive] = useState('Outline')",
    {Outline:"setActive('Outline')",Notes:"setActive('Outline')",Files:"setActive('Files')"},
    '<article>{sections[active]}</article>',
    "setActive('Outline')}>Notes","setActive('Notes')}>Notes",
    walk('Files',see('Two attachments'),'Notes',see('Sketch ideas')),
    walk('Files',see('Two attachments'),'Outline',see('Brief ready')))

  add('undo','tsx','Page builder','history','undo',
    'export const undo = (blocks: string[]) => blocks.slice(1)',
    'const [blocks,setBlocks] = useState<string[]>([])\nconst append = (kind:string)=>setBlocks(list=>[...list,kind])',
    {'Add heading':"append('Heading')",'Add photo':"append('Photo')",'Add quote':"append('Quote')",Undo:'setBlocks(undo)'},
    "<output>Layout: {blocks.join(' / ') || 'Empty'} ({blocks.length})</output>",
    'blocks.slice(1)','blocks.slice(0,-1)',
    walk('Add heading','Add photo','Add quote',see('Layout: Heading / Photo / Quote (3)'),'Undo',see('Layout: Heading / Photo (2)')),
    walk('Add quote',see('Layout: Quote (1)'),'Undo',see('Layout: Empty (0)'),'Add photo',see('Layout: Photo (1)')))

  add('pagination','vite','Trail directory','paging','pages',
    'export const pages=(length:number,size:number)=>Math.max(1, Math.floor(length/size))',
    'const [page,setPage] = useState(1)\nconst size=12, last=pages(collection.length,size)\nconst rows=collection.slice((page-1)*size,page*size)',
    {Previous:'setPage(p=>Math.max(1,p-1))',Next:'setPage(p=>Math.min(last,p+1))'},
    '<output>Page: {page}</output>\n{rows.map(r=><article key={r.title}>{r.title} · {r.length} km</article>)}',
    'Math.floor(length/size)','Math.ceil(length/size)',
    walk('Next',see('Page: 2'),'Next',see('Willow Marsh')),
    walk('Next',see('Oak Garden'),'Previous',see('Cedar Hollow'),'Previous',see('Page: 1')),
    library(['Cedar','Oak','Willow'],['Hollow','Garden','Falls','Vista','Grove','Bridge','Brook','Field','Summit','Cove','Marsh']))

  add('weekday','tsx','Dispatch date','dispatch','advance',
    'export const advance = (day:number) => (day+1)%6',
    "const weekdays = ['Monday','Tuesday','Wednesday','Thursday','Friday']\nconst [day,setDay] = useState(3)",
    {'Next business day':'setDay(advance)','Reset date':'setDay(3)'},
    '<p>We dispatch Monday through Friday.</p>\n<output>Ships: {weekdays[day]}</output>',
    '(day+1)%6','(day+1)%5',
    walk('Next business day',see('Ships: Friday'),'Next business day',see('Ships: Monday')),
    walk('Next business day',see('Ships: Friday'),'Reset date',see('Ships: Thursday')))

  add('bookmarks','jsx','Reading list','bookmarks','toggle',
    `export function toggle(list,key) {
  if (list.includes(key)) return list.filter(item=>item===key)
  return [...list,key]
}`,
    'const [saved,setSaved] = useState([])\nfunction save(key) { setSaved(current=>toggle(current,key)) }',
    {'Toggle Birch':"save('Birch')",'Toggle Elm':"save('Elm')",'Clear list':'setSaved([])'},
    "<output>Saved: {saved.join(', ') || 'None'}</output>",
    'item=>item===key','item=>item!==key',
    walk('Toggle Birch','Toggle Elm',see('Saved: Birch, Elm'),'Toggle Birch',see('Saved: Elm')),
    walk('Toggle Elm','Toggle Birch',see('Saved: Elm, Birch'),'Clear list',see('Saved: None')))

  add('playlist','tsx','Listening room','transport','move',
    'export const move=(index:number,delta:number,total:number)=>(index+delta)%total',
    'const [index,setIndex] = useState(0)\nconst skip=(by:number)=>setIndex(i=>move(i,by,collection.length))\nconst track=collection[index]',
    {'Previous track':'skip(-1)','Next track':'skip(1)',Restart:'setIndex(0)'},
    "<output>Playing: {track?.title ?? 'Paused'}</output>\n<p>Length: {track?.length || 0} min</p>",
    '(index+delta)%total','(index+delta+total)%total',
    walk('Next track',see('Playing: Dawn Echo'),'Restart',see('Playing: Dawn Rain'),'Previous track',see('Playing: Midnight Path')),
    walk('Next track','Next track',see('Playing: Dawn Clouds'),'Previous track',see('Playing: Dawn Echo')),
    library(['Dawn','Noon','Dusk','Midnight'],['Rain','Echo','Clouds','Air','Tide','Waves','Sun','Path']))

  add('laps','vite','Relay scoreboard','score','points',
    'export function points(laps:number,relay:boolean) {\n  return laps*3 + (relay ? 3 : 0)\n}',
    'const [laps,setLaps] = useState(0)\nconst [relay,setRelay] = useState(false)',
    {'Finish lap':'setLaps(n=>n+1)','Toggle relay':'setRelay(v=>!v)','Reset laps':'setLaps(0)'},
    '<p>Three points per lap. Relay laps count double.</p>\n<output>Score: {points(laps,relay)}</output>',
    'laps*3 + (relay ? 3 : 0)','laps*3 * (relay ? 2 : 1)',
    walk('Toggle relay','Finish lap',see('Score: 6'),'Finish lap',see('Score: 12')),
    walk('Finish lap','Finish lap',see('Score: 6'),'Reset laps',see('Score: 0')))

  add('inbox','tsx','Message desk','mail','messages',
    `export const messages = [
  {subject:'Recording ready',seen:false},
  {subject:'Files received',seen:true},
  {subject:'Invitation',seen:false}
]`,
    "const [filter,setFilter] = useState<'all'|'read'|'new'>('all')\nconst rows=messages.filter(m=>filter==='all'||(filter==='new'?!m.seen:m.seen))",
    {'All messages':"setFilter('all')",Unread:"setFilter('new')",'Read only':"setFilter('new')"},
    '<output>Showing: {rows.length}</output>\n{rows.map(m=><article key={m.subject}>{m.subject}</article>)}',
    "setFilter('new')}>Read only","setFilter('read')}>Read only",
    walk('Unread',see('Showing: 2'),'Read only',see('Showing: 1')),
    walk('Unread',see('Invitation'),'All messages',see('Showing: 3'),see('Files received')))

  add('clock','jsx','Kitchen timer','clock','format',
    `export function format(seconds) {
  const minutes=Math.floor(seconds/60)
  const remainder=seconds % 60
  return minutes + ':' + String(remainder)
}`,
    'const [seconds,setSeconds] = useState(75)',
    {'Subtract time':'setSeconds(t=>Math.max(0,t-15))','Add time':'setSeconds(t=>t+15)','Reset timer':'setSeconds(75)'},
    '<output>Timer: {format(seconds)}</output>',
    "minutes + ':' + String(remainder)","minutes + ':' + String(remainder).padStart(2,'0')",
    walk('Add time',see('Timer: 1:30'),'Subtract time','Subtract time',see('Timer: 1:00')),
    walk('Add time',see('Timer: 1:30'),'Reset timer',see('Timer: 1:15')))
  return fixtures
}
