// Twelve new user requests for changes to a shared helper. Only prompts and the
// unmodified projects go to the agent. Checks remain in the harness.
const features=[
 ['tax','Compute a 7.5 percent service fee in cents rounded to the nearest cent. The fee can never be negative.', 'Math.ceil(x * 0.1)','Math.max(0, Math.round(x * 0.075))',[0,200,101,15,20,-21]],
 ['labels','Strip spaces from both ends of a project name. If the result is empty, use the title Untitled. Preserve the case and interior spaces.', 'x.toLowerCase()','x.trim() || "Untitled"',[""," XX  ","a b","  ","Z1"," Hi  Jo "]],
 ['cards','Cap the progress percentage to the closed range 0 to 100. Keep decimals in range, including values below one.', 'Math.min(100, Math.round(x))','Math.max(0,Math.min(100,x))',[-8,0,0.5,33.66,100,222]],
 ['members','Return the first three distinct names in order of appearance, with case-sensitive matching.', 'x.slice(0, 3)','[...new Set(x)].slice(0,3)',[[],["A","a"],["a","a","b","a","c","d"],["y","y","y"],["b","a","c","b"],["x","y","z","w"]]],
 ['calendar','A slot is available when it has at least two seats left. The helper should return a boolean.', 'x > 2','x >= 2',[0,1,2,3,20,99]],
 ['tracker','Given a nonnegative number of seconds, report the number of started minutes. Zero seconds gives zero minutes.', 'Math.floor(x / 60)','Math.ceil(x / 60)',[0,1,59,60,61,721]],
 ['map','Get the last nonempty slash-separated part of the path. For a path containing only slashes, give the empty string.', 'x.split("/").pop()','x.split("/").filter(Boolean).pop() || ""',["//","/shop/item/","art","/a//b///","/a/",""]],
 ['buffers','Retain the newest three events in their original order. The newest event is last. Do not mutate the source array.', 'x.slice(0,3)','x.slice(-3)',[[],[1],[1,2],[3,2,1],[9,8,7,6],[1,1,0,2,3,4]]],
 ['seat','Convert a zero-based seat position to a one-based row. Each row has eight seats.', 'Math.ceil(x / 8)','Math.floor(x / 8) + 1',[0,1,7,8,15,24]],
 ['levels','Convert an integer to a nonnegative remainder modulo 12. Negative inputs must wrap into 0 through 11.', 'x % 12','((x%12)+12)%12',[0,-1,-12,-25,12,23]],
 ['inventory','Sum only the positive quantities, excluding negative and zero values. An empty list gives zero.', 'x.reduce((s,n)=>s+n,0)','x.reduce((s,n)=>n>0?s+n:s,0)',[[],[2,0],[1,-5,2],[-8,-2],[1,1,-1,1],[0,2,3]]],
 ['address','Normalize a username by trimming surrounding whitespace, dropping one initial @ sign if present, and converting to lowercase.', 'x.toLowerCase()','x.trim().replace(/^@/,"").toLowerCase()',["A "," @Albert ","@@M"," @","a@B",""]]
]
export const files=new Map()
function put(path,body) { files.set(path,body) }
for(let i=0;i<3024;i++){
 const app='catalog/team'+String(i%56).padStart(3,'0')+'/'
 const stub=i<56?'screen':i<112?'index':'module-'+i
 put(app+stub+'.js','export const compute'+i+' = x => x * '+(i%56+2)+'\n')
}
export const cases=features.map(([name,request,old,fixed,xs],id)=>{
 const dir='workspace/'+name+'/'
 const ext=id%3===0?'.ts':'.js'
 const file=dir+'views/screen'+ext,mid=dir+'main/index'+ext,leaf=dir+'shared/'+name+'Rule'+ext
 const fn=name+'Rule',target=name+'Output'
 put(file,"import {pick as readValue} from '../main/index"+ext+"'\nexport function "+target+"(value){return readValue(value)}\n")
 const mod="'../shared/"+fn+ext+"'"
 put(mid,id%2===0?'export {'+fn+' as pick} from '+mod+'\n':'import {'+fn+'} from '+mod+'\nexport const pick = value => '+fn+'(value)\n')
 const source=expr=>'export function '+fn+'(x){ return '+expr+' }\n'
 put(leaf,source(old))
 const pinned=id%3===2
 const prompt='Fix the shared helper behind '+(pinned?'the attached screen':file)+'. '+request+' Change only the helper where the calculation is defined. Keep the public functions, imports, and other files unchanged.'
 return {id,name,prompt,file,mid,leaf,pins:pinned?[file]:[],fix:source(fixed),target,fn,xs}
})

export const catalog=[...files.keys()].sort().slice(0,2000)
export async function examples(run,w,c){
 const expects={tax:[0,15,8,1,2,0],labels:['Untitled','XX','a b','Untitled','Z1','Hi  Jo'],cards:[0,0,0.5,33.66,100,100],
  members:[[],['A','a'],['a','b','c'],['y'],['b','a','c'],['x','y','z']],calendar:[false,false,true,true,true,true],tracker:[0,1,1,1,2,13],
  map:['','item','art','b','a',''],buffers:[[],[1],[1,2],[3,2,1],[8,7,6],[2,3,4]],seat:[1,1,1,2,2,4],
  levels:[0,11,0,11,0,11],inventory:[0,2,3,0,3,5],address:['a','albert','@m','','a@b','']}
 const request=c.xs.map((x,i)=>c.target+'('+JSON.stringify(x)+') → '+JSON.stringify(expects[c.name][i])).join('\n')
 const result=await run(w,{file:c.file,request},AbortSignal.timeout(3000))
 return result
}
