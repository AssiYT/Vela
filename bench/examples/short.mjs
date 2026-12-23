// Frozen before any model runs. Every task has three visible examples,
// three held-out examples and a reference repair. Examples use JSON only.
export const tasks=[],reference=new Map(),normal=[]
function add(label,name,args,wrapper,inner,wrong,right,cases,helper=''){
 const entry=name+'.js',path=inner?'formula.js':entry
 const sources={}
 const text=(fn,params,s)=>'export function '+fn+'('+params+') {\n  '+s+'\n}\n'
 if(inner)sources[entry]="import {calculate} from './formula.js'\n"+text(name,args,wrapper)
 if(helper)sources['units.js']=helper+'\n'
 sources[path]=(helper?"import {unit} from './units.js'\n":"")+text(inner?'calculate':name,inner||args,inner?wrong[0]:wrapper)
 const [from,to]=inner?[wrong[1],right]:[wrong,right]
 if(sources[path].split(from).length!==2)throw Error(label)
 reference.set(label,{...sources,[path]:sources[path].replace(from,to)})
 const requests=cases.slice(0,3).map(([v,r])=>name+'('+JSON.stringify(v).slice(1,-1)+') -> '+JSON.stringify(r)).join('\n')
 const checks='import {'+name+" as fn} from './"+entry+"'\n"+
  'function freeze(v){if(v&&typeof v==="object"){for(const k of Object.keys(v))freeze(v[k]);Object.freeze(v)}return v}\n'+
  cases.map(([v,r],i)=>'verify(JSON.stringify(fn(...freeze('+JSON.stringify(v)+')))===JSON.stringify('+JSON.stringify(r)+'),"case '+(i+1)+'")').join('\n')
 const task={task:label,files:sources,prompt:'Fix these function examples.\nTry: '+entry+'\n'+requests,tests:checks}
 tasks.push(task)
 normal.push({...task,prompt:'Fix '+entry+' and its local helpers to satisfy these function examples. Keep unrelated behavior intact.\n'+requests})
}

add('Ticket packs','packs','tickets, size','return Math.floor(tickets / size)','','floor','ceil',[
 [[7,3],3],[[6,3],2],[[0,4],0],[[5,12],1],[[10,2],5],[[16,5],4]])
add('Timer label','clock','seconds',"return Math.floor(seconds/60)+':'+String(seconds%60).padEnd(2,'0')",'','padEnd','padStart',[
 [[65],'1:05'],[[78],'1:18'],[[0],'0:00'],[[3661],'61:01'],[[9],'0:09'],[[599],'9:59']])
add('Feed history','history','events,n','return events.slice(-n)','','events.slice(-n)','n===0?[]:events.slice(-n)',[
 [[[1,2],0],[]],[[[4,5,6],2],[5,6]],[[[5],8],[5]],[[[1,2],1],[2]],[[[],3],[]],[[[1,2,3],0],[]]])
add('PIN display','mask','text',"return '*'.repeat(Math.max(0,text.length-3))+text.slice(-2)",'','text.length-3','text.length-2',[
 [['5829'],'**29'],[['03'],'03'],[['7'],'7'],[[''],''],[['987654'],'****54'],[['911'],'*11']])
add('Step snapping','snap','n,step','return Math.round(n / step) + step','','+ step','* step',[
 [[13,5],15],[[4,3],3],[[0,2],0],[[-7,2],-6],[[8,2],8],[[29,10],30]])
add('Initials','initials','name',"return name.trim().split(' ').map(w=>w[0]).join('').toLowerCase()",'','toLowerCase','toUpperCase',[
 [['Ada Lee'],'AL'],[['jia'],'J'],[[' Jo  Van K '],'JVK'],[[''],''],[['Ali Noor'],'AN'],[['iván di lo'],'IDL']])

add('Muted channels','audible','ids,muted','return ids.filter(id=>calculate(id,muted))','id,muted',['return muted.includes(id)','muted.includes(id)'],'!muted.includes(id)',[
 [[[1,2,3],[2]],[1,3]],[[[1],[]],[1]],[[[4],[4]],[]],[[[],[]],[]],[[[2,2,7],[7]],[2,2]],[[[1,3,7],[5,3]],[1,7]]])
add('Basket subtotal','subtotal','lines','return lines.reduce((s,r)=>s+calculate(r[0],r[1]),0)','price,qty',['return price + qty','price + qty'],'price * qty',[
 [[[[2,3],[4,2]]],14],[[[[9,1]]],9],[[[]],0],[[[[8,0],[1,2]]],2],[[[[5,7]]],35],[[[[0,2]]],0]])
add('Capped badge','badge','n,limit',"return calculate(n,limit)?String(limit)+'+':String(n)",'n,limit',['return n >= limit','>='],'>',[
 [[4,4],'4'],[[5,4],'4+'],[[1,4],'1'],[[9,9],'9'],[[10,9],'9+'],[[0,1],'0']])
add('Schedule overlap','overlaps','a,b','return calculate(a[0],a[1],b[0],b[1])','x,y,p,q',['return x < q && p <= y','p <= y'],'p < y',[
 [[[1,3],[3,8]],false],[[[1,5],[2,4]],true],[[[6,8],[4,6]],false],[[[7,10],[2,8]],true],[[[2,4],[4,7]],false],[[[3,5],[7,10]],false]])
add('Search title','matches','title,query','return calculate(title).includes(calculate(query))','text',['return text.trim()','text.trim()'],'text.trim().toLowerCase()',[
 [['Vela Workspace','vela'],true],[['Cat',' dog '],false],[['News',' NEWS '],true],[['DOG','oG'],true],[['Tools',' olS '],true],[['Release','xx'],false]])
add('Player order','leaders','scores','return scores.slice().sort(calculate)','a,b',['return a - b','a - b'],'b - a',[
 [[[5,10,3]],[10,5,3]],[[[2,1]],[2,1]],[[[]],[]],[[[0,-5,9]],[9,0,-5]],[[[3,3]],[3,3]],[[[1,8,2]],[8,2,1]]])

add('Poll delay','delayMs','seconds','return Math.max(0,calculate(seconds))','seconds',['return seconds / unit','seconds / unit'],'seconds * unit',[
 [[3],3000],[[0],0],[[-8],0],[[0.25],250],[[12],12000],[[-1],0]],'export const unit=1000')
add('Transfer chunks','chunks','bytes','return bytes<1?0:calculate(bytes)','size',['return Math.round(size / unit)','round'],'ceil',[
 [[1025],2],[[1024],1],[[0],0],[[2049],3],[[512],1],[[1023],1]],'export const unit=1024')
add('Date grid','weekday','column','return calculate(column)+1','n',['return (n+unit)%unit','(n+unit)%unit'],'((n%unit)+unit)%unit',[
 [[0],1],[[-9],6],[[7],1],[[-15],7],[[-1],7],[[18],5]],'export const unit=7')
add('Progress percent','percent','part,total','return total===0?0:calculate(part/total)','ratio',['return Math.round(ratio)*unit','Math.round(ratio)*unit'],'Math.round(ratio*unit)',[
 [[1,4],25],[[2,3],67],[[1,0],0],[[4,5],80],[[0,10],0],[[8,8],100]],'export const unit=100')
add('Star clips','stars','values','return values.filter(calculate)','n',['return n > unit','n > unit'],'n >= unit',[
 [[[3,4,5]],[4,5]],[[[1,2]],[]],[[[5]],[5]],[[[4,4,1]],[4,4]],[[[]],[]],[[[2,5,3,4]],[5,4]]],'export const unit=4')
add('Receipt cents','currency','cents',"return '$'+calculate(cents)",'cents',['return String(cents/unit)','String(cents/unit)'],'(cents/unit).toFixed(2)',[
 [[500],'$5.00'],[[105],'$1.05'],[[0],'$0.00'],[[30],'$0.30'],[[1099],'$10.99'],[[10000],'$100.00']],'export const unit=100')

