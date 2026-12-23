import {readFileSync,writeFileSync,existsSync} from 'node:fs'
const groups=[
 ['Qwen 3.6 35B · IQ3_S',[['local','auto','Auto'],['local','fast','Fast'],['local','deep','Deep'],['guided','auto','With examples']]],
 ['Qwen 3.8 27B · Q3_K_XL',[['dense','auto','Auto'],['mtp','auto','Auto + MTP'],['guided-dense','auto','MTP + examples']]]
]
const read=file=>JSON.parse(readFileSync('docs/'+file+'.json','utf8'))
const summary=groups.map(([label,entries])=>({label,items:entries.filter(([file])=>existsSync('docs/'+file+'.json')).map(([file,mode,name])=>{
 const rows=read(file).runs[mode].rows
 const ms=rows.map(r=>r.ms).sort((a,b)=>a-b)
 const passed=rows.filter(r=>r.passed).length
 return {name,passed,time:(ms[Math.floor(ms.length/2)]/1000).toFixed(2)+'s'}
})}))
const arms=read('contracts').rows.filter(x=>x.attempt===1)
if(arms.length!==22||new Set(arms.map(r=>r.task+r.arm)).size!==22)throw Error('Incomplete paired comparison')
console.log(JSON.stringify(summary))
writeFileSync('ui/results.json',JSON.stringify(summary,null,2))

