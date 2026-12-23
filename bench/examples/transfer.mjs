// Separate transfer tasks. Every initial implementation fails at least one
// explicit example. Grade the repair against further inputs and frozen values.
export const tasks=[],reference=new Map(),normal=[]
function add(label,name,entry,modules,changes,shown,held){
 const source=name+'.js'
 const files={[source]:entry.join('\n')+'\n',...modules}
 const target={...files}
 for(const [path,needle,replacement] of changes){
  const key=path||source
  if(target[key].split(needle).length!==2)throw Error(label)
  target[key]=target[key].replace(needle,()=>replacement)
 }
 const request=shown.map(([args,res])=>name+'('+JSON.stringify(args).slice(1,-1)+') -> '+JSON.stringify(res)).join('\n')
 const checks='import {'+name+" as fn} from './"+source+"'\n"+
  'function freeze(v){if(v&&typeof v==="object"){for(const k of Object.keys(v))freeze(v[k]);Object.freeze(v)}return v}\n'+
  'const eq=(a,b)=>a===b||!!(a&&b&&typeof a==="object"&&typeof b==="object"&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&eq(a[k],b[k])))\n'+
  [...shown,...held].map(([args,res],i)=>'verify(eq(fn(...freeze('+JSON.stringify(args)+')),'+JSON.stringify(res)+'),"case '+(i+1)+'")').join('\n')
 const task={task:label,files,prompt:'Fix these function examples.\nTry: '+source+'\n'+request,tests:checks}
 reference.set(label,target)
 tasks.push(task)
 normal.push({...task,prompt:'Fix '+source+' and its local helpers to satisfy these function examples. Keep unrelated behavior intact.\n'+request})
}

add('Contact tags','tags',[
 "import {key} from './rules.js'",
 "export function tags(text){",
 "  const seen=new Set(), out=[]",
 "  for(const s of text.split(',').map(s=>s.trim())) {",
 "    if(!s || seen.has(key(s)))continue",
 "    out.push(s);seen.add(key(s))",
 "  }",
 "  return out",
 "}"
],{'rules.js':'export const key=text=>text\n'},[['rules.js','=>text','=>text.toLowerCase()']],
 [[['Red, red, Blue'],['Red','Blue']],[[' blue , BLUE, red '],['blue','red']],[['Red,RED,Red'],['Red']]],
 [[[''],[]],[['a ,a,,b,c, A'],['a','b','c']],[['a b,A B,a'],['a b','a']],[['One, Two, one, THREE'],['One','Two','THREE']]])

add('Title crop','shortTitle',[
 "import {symbols} from './strings.js'",
 "export function shortTitle(text,n){",
 "  const parts=symbols(text)",
 "  if(n<=0)return ''",
 "  return parts.length<=n ? text : parts.slice(0,n-1).join('')+'…'",
 "}"
],{'strings.js':"export function symbols(text){return text.split('')}\n"},[['strings.js',"text.split('')","Array.from(text)"]],
 [[['🐝art',3],'🐝a…'],[['a🐝',2],'a🐝'],[['abc',0],'']],
 [[['🔵x💙',2],'🔵…'],[['A🍊B',3],'A🍊B'],[['🇩🇪',2],'🇩🇪'],[['space bar',5],'spac…']])

add('Gallery reorder','move',[
 'export function move(rows,from,to){',
 '  if(from<0||to<0||to>=rows.length||from>=rows.length)return rows.slice()',
 '  const copy=rows.slice()',
 '  const [picked]=copy.splice(from,1)',
 '  copy.splice(to>from?to-1:to,0,picked)',
 '  return copy',
 '}'
],{},[['','to>from?to-1:to','to']],
 [[[[1,2,3,4],0,2],[2,3,1,4]],[[[5,6,7],2,0],[7,5,6]],[[[1,2],0,1],[2,1]]],
 [[[[3,3,2],1,2],[3,2,3]],[[[2,5,8],2,2],[2,5,8]],[[[4,5],0,2],[4,5]],[[[],0,1],[]]])

add('Search history','history',[
 "import {latest} from './latest.js'",
 "export function history(items,limit){ return latest(items).slice(0,limit) }"
],{'latest.js':"import {distinct} from './unique.js'\nexport function latest(items){return distinct(items).reverse()}\n",'unique.js':'export const distinct=list=>[...new Set(list)]\n'},[['latest.js','distinct(items).reverse()','distinct(items.slice().reverse())']],
 [[[[1,2,1],2],[1,2]],[[[5,6,7,5],2],[5,7]],[[[1,2,3,2],3],[2,3,1]]],
 [[[[1,1,1],0],[]],[[[],2],[]],[[['a','b','a','c','c','b'],3],['b','c','a']],[[[1,2,3],8],[3,2,1]]])

add('Shipping minimum','invoice',[
 "import {delivery} from './fees.js'",
 "import {total} from './prices.js'",
 "export function invoice(lines){",
 "  const sub=total(lines)",
 "  return sub+delivery(sub)",
 "}"
],{'fees.js':"import {freeFrom} from './settings.js'\nexport const delivery=sub=>sub===0||sub>freeFrom?0:400\n",'settings.js':'export const freeFrom=2500\n','prices.js':'export const total=lines=>lines.reduce((s,[unit,qty])=>s+unit,0)\n'},
 [['prices.js','s+unit','s+unit*qty'],['fees.js','>freeFrom','>=freeFrom']],
 [[[[[1000,2]]],2400],[[[[2500,1]]],2500],[[[[1000,3]]],3000],[[[]],0]],
 [[[[[100,2],[850,3]]],2750],[[[[500,5]]],2500],[[[[600,0]]],0],[[[[2400,1],[99,1]]],2899]])

add('Dialog state','escape',[
 "import {dismiss} from './actions.js'",
 "export function escape(state,key){",
 "  if(key!=='Escape' || state.locked)return state",
 "  return dismiss(state)",
 "}"
],{'actions.js':'export function dismiss(state){return {open:false}}\n'},[['actions.js','{open:false}','{...state,open:false}']],
 [[[ {open:true,id:1},'Escape'],{open:false,id:1}],[[{open:true,tab:'help',locked:false},'Escape'],{open:false,tab:'help',locked:false}],[[{open:true,locked:true},'Escape'],{open:true,locked:true}]],
 [[[ {open:true,id:1},'Enter'],{open:true,id:1}],[[{open:true,color:'pink'},'Escape'],{open:false,color:'pink'}],[[{open:false},'Escape'],{open:false}],[[{open:true,items:[1,2]},'Escape'],{open:false,items:[1,2]}]])

add('Grid page','pageAt',[
 "import {group} from './pages.js'",
 "export const pageAt=(index,perPage)=>group(Math.max(0,index),perPage)+1"
],{'pages.js':'export const group=(offset,count)=>Math.ceil(offset/count)\n'},[['pages.js','ceil','floor']],
 [[[0,10],1],[[1,10],1],[[10,10],2],[[15,10],2]],
 [[[-3,5],1],[[9,5],2],[[37,6],7],[[1,1],2]])

add('Daily open hours','isOpen',[
 "import {sameDay,overnight} from './hours.js'",
 "export function isOpen(start,end,time){",
 "  return start<=end?sameDay(start,end,time):overnight(start,end,time)",
 "}"
],{'hours.js':'export const sameDay=(lo,hi,x)=>x>=lo&&x<hi\nexport const overnight=(lo,hi,x)=>x>=lo&&x<hi\n'},[['hours.js','overnight=(lo,hi,x)=>x>=lo&&x<hi','overnight=(lo,hi,x)=>x>=lo||x<hi']],
 [[[22,6,23],true],[[22,6,3],true],[[22,6,6],false],[[22,6,14],false]],
 [[[21,7,21],true],[[9,16,16],false],[[8,8,8],false],[[16,3,0],true]])

add('Literal token fill','fill',[
 "import {token} from './constants.js'",
 "export const fill=(template,value)=>template.replaceAll(token,value)"
],{'constants.js':"export const token='[name]'\n"},[['','replaceAll(token,value)','replaceAll(token,()=>value)']],
 [[['Hi [name]','$&'],'Hi $&'],[['[name], [name]','$$'],'$$, $$'],[['A [name]','Sam'],'A Sam']],
 [[['Welcome','ok'],'Welcome'],[['[name]','[name]'],'[name]'],[['[name]','$1'],'$1'],[['x[name]',"$'"],"x$'"]])

add('Team summary','active',[
 "import {include} from './people.js'",
 "export function active(rows,team){return rows.filter(r=>include(r,team)).map(r=>r.id)}"
],{'people.js':"import {visible} from './status.js'\nexport function include(r,team){return visible(r) || r.team===team}\n",'status.js':'export const visible=r=>r.active===true\n'},
 [['people.js','||','&&']],
 [[[[{id:1,team:'A',active:true},{id:2,team:'B',active:true}],'A'],[1]],[[[{id:3,team:'C',active:false}],'C'],[]],[[[{id:7,team:'A',active:true}],'A'],[7]]],
 [[[[{id:2,team:'C',active:true},{id:3,team:'C'}],'C'],[2]],[[[],'D'],[]],[[[{id:1,team:'C',active:1}],'C'],[]],[[[{id:1,team:'A',active:false},{id:2,team:'A',active:true}],'A'],[2]]])

add('Stable ratings','best',[
 "import {byRating} from './order.js'",
 "export const best=rows=>rows.slice().sort(byRating).map(row=>row[0])"
],{'order.js':"export function byRating(a,b){return b[1]-a[1] || a[0]-b[0]}\n"},[['order.js',' || a[0]-b[0]','']],
 [[[[[3,5],[2,5],[1,1]]],[3,2,1]],[[[[7,4],[5,4],[9,4]]],[7,5,9]],[[[[8,2],[9,3]]],[9,8]]],
 [[[[[23,65],[1,80],[6,65]]],[1,23,6]],[[[]],[]],[[[[1,0]]],[1]],[[[[9,0],[4,2],[7,0]]],[4,9,7]]])

add('Discount stacking','net',[
 "import {rebate} from './loyalty.js'",
 "export function net(cents,points){return cents-rebate(points)}"
],{'loyalty.js':"import {rate} from './config.js'\nexport const rebate=points=>Math.ceil(points/10)*rate\n",'config.js':'export const rate=25\n'},
 [['loyalty.js','ceil','floor'],['','cents-rebate(points)','Math.max(0,cents-rebate(points))']],
 [[[100,9],100],[[100,12],75],[[12,20],0],[[60,10],35]],
 [[[50,0],50],[[250,99],25],[[0,99],0],[[500,15],475]])

