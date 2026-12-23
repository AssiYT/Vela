// Independent temporary copy of the bundled timer, with its sample shortcuts thread.
import {strict as assert} from 'node:assert'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {execFileSync} from 'node:child_process'
const count=()=>process.platform==='win32'?(execFileSync('tasklist.exe',['/fo','csv','/nh'],{encoding:'utf8',windowsHide:true}).match(/"(?:flyx-standalone|llama-server)\.exe"/gi)||[]).length:0
if(count())throw Error('GPU busy')
const profile=mkdtempSync(join(tmpdir(),'vela-topic-'))
Object.assign(process.env,{VELA_EMBEDDED:'1',VELA_DATA:profile,VELA_PROJECTS:join(profile,'projects')})
const service=await import('../server/index.mjs')
const guard=setInterval(()=>{if(count()>1)service.action('stop')},2000)
try{
 let s=await service.action('state',{})
 const start=s.changes
 const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
 const rows=[]
 assert.ok(start.length&&s.threads[0]?.turns[0]?.sample)
 const prompts=['explain physics in 100 words','why?','why not']
 if(process.argv.includes('--long'))prompts.push('Give me an example.', 'How does it work?', 'Explain it like I’m five.',
   'Why does that happen?', 'Go deeper.', 'Shorter please', 'Give me another example please',
   'Why is that?', 'Is that important?', 'Explain it in 50 words.', 'Dlaczego?')
 for(const prompt of prompts){
   const events=[]
   const res=Object.assign(new EventEmitter(),{writeHead(){},write(data){events.push(JSON.parse(data))},end(){this.writableEnded=true;this.emit('close')}})
   await service.action('run',{id:s.id,thread:s.threads[0].id,revision:s.revision,prompt,model,mode:'auto',web:'auto',engine:process.argv.includes('--flyx')?'flyx':'tuned'},res)
   s=events.at(-1).state
   const turn=s.threads[0].turns.at(-1)
   rows.push({prompt,route:turn.route,tools:turn.tools,answer:turn.answer,elapsed:turn.elapsed,stats:turn.stats})
   console.log(prompt,turn.route,turn.tools.length,turn.answer.slice(0,170))
   writeFileSync(process.argv[2]||'followups.json',JSON.stringify({model,rows},null,2))
   assert.ok(!turn.error)
   if(process.argv.includes('--flyx'))assert.ok(turn.stats.length&&turn.stats.every(c=>c.engine==='flyx'&&c.depth==='adaptive'))
   assert.equal(turn.route,'chat')
   assert.equal(turn.tools.length,0)
   assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join('').trim(),turn.answer)
   assert.deepEqual(s.changes,start)
   assert.doesNotMatch(turn.answer,/timer|shortcuts|start.pause|reset key/i)
 }
}finally{clearInterval(guard);await service.shutdown();rmSync(profile,{recursive:true,force:true,maxRetries:4})}
