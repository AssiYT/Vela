// node bench/mixed.mjs report.json [--flyx]
// One private project, one thread, no web or remote provider, no Apply.
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {EventEmitter} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const model='Qwen3.8-27B-UD-Q3_K_XL.gguf'
const html='<!doctype html>\n<title>Studio showcase</title>\n<button type="button">Go</button>\n'
const note='Keep the existing poster.\n'
export const steps=[
  {prompt:'In index.html change only the button text from Go to Reserve a seat so visitors know they can book a place.',label:'Reserve a seat'},
  {prompt:'thanks',chat:true},
  {prompt:'why?',topic:/seat|reserv|book|button|label|visitor|call to action/i},
  {prompt:'Explain physics in 100 words.',chat:true,words:100},
  {prompt:'Got it.',chat:true},
  {prompt:'…why?',chat:true,topic:/physic|matter|energ|universe|natural|natur[e]|law|motion|force|phenomen|scient|reality/i},
  {prompt:'No, I meant gravity.',chat:true,topic:/gravit|spacetime|attract|mass|falling/i,flip:true},
  {prompt:'Back to our project. Change only the button label in index.html to Book a seat.',label:'Book a seat'},
  {prompt:'No, I meant Join the waitlist.',label:'Join the waitlist',flip:true}
]

export async function exercise(service,engine,save,checkBusy){
  const report={model,engine,rows:[],flips:[],ok:false}
  let state=await service.action('new',{name:'Showcase'})
  const change=(op,data)=>service.action(op,{id:state.id,revision:state.revision,...data})
  const page=join(state.root,'index.html'),notes=join(state.root,'notes.md')
  writeFileSync(page,html)
  writeFileSync(notes,note)
  state=await change('stage',{path:'notes.md',content:note+'Doors open at seven.\n'})
  const initial=state.changes
  assert.equal(initial.length,1)
  const checkDraft=()=>{
    assert.deepEqual(state.changes.filter(c=>c.path!=='index.html'),initial,'An unrelated edit changed')
    assert.equal(readFileSync(page,'utf8'),html,'The page changed on disk')
    assert.equal(readFileSync(notes,'utf8'),note,'The note changed on disk')
  }
  let previous,thread
  for(const step of steps){
    checkBusy()
    const events=[],before=state.changes
    const out=Object.assign(new EventEmitter(),{writeHead(){},write(data){events.push(JSON.parse(data))},
      end(){this.writableEnded=true;this.emit('close')}})
    await service.action('run',{id:state.id,revision:state.revision,thread,model,engine,web:'off',mode:'auto',prompt:step.prompt},out)
    checkBusy()
    const finish=events.at(-1)
    assert.equal(finish.type,'finish')
    thread??=finish.thread
    assert.equal(finish.thread,thread)
    state=finish.state
    const turn=state.threads.find(t=>t.id===thread).turns.at(-1)
    const {prompt,route,answer,elapsed,stats}=turn
    const tools=turn.tools.map(t=>t.name)
    const row={prompt,route,tools,answer,elapsed,stats}
    report.rows.push(row)
    save(report)
    assert.equal(prompt,step.prompt)
    assert.ok(!turn.error&&answer.trim(),'Model request failed')
    assert.ok(stats.length&&stats.every(c=>c.engine===engine&&(engine!=='flyx'||c.depth==='adaptive')),'Unexpected engine')
    assert.equal(route,step.chat?'chat':'workspace')
    assert.ok(!tools.some(name=>/web|open page/i.test(name)),'Unexpected web action')
    if(step.chat){
      assert.equal(tools.length,0)
      assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join('').trim(),answer)
      assert.doesNotMatch(answer,/reserve a seat|book a seat|index\.html/i)
    }
    checkDraft()
    if(step.label){
      const source=state.changes.find(c=>c.path==='index.html')?.after||''
      row.label=source.match(/<button\b[^>]*>([\s\S]*?)<\/button>/i)?.[1].trim()
      assert.equal(row.label,step.label,'Wrong button label')
      assert.deepEqual(state.replyEdit,{thread,time:turn.time,redo:false})
      previous=before
    }else assert.deepEqual(state.changes,before,'A question edited the draft')
    if(step.topic)row.topicMatch=step.topic.test(answer)&&!/\b(?:you asked me to|you requested a \d+[- ]word|because you asked (?:for|me)|my word count)\b/i.test(step.chat?answer:'')
    if(step.words)row.wordCount=answer.trim().split(/\s+/u).length
    if(step.flip){
      const edited=state.changes,edit=state.replyEdit
      assert.equal(edit.thread,thread)
      assert.equal(edit.redo,false)
      for(const redo of [false,true]){
        state=await change('replyEdit',state.replyEdit)
        assert.deepEqual(state.changes,redo?edited:previous,'Reply edit changed the wrong draft')
        assert.deepEqual(state.replyEdit,{...edit,redo:!redo})
        checkDraft()
        report.flips.push({afterTurn:report.rows.length,action:redo?'redo':'undo',matched:true})
      }
    }
    console.log(report.rows.length,route,tools.length,'tools',elapsed+'ms')
    save(report)
  }
  report.ok=report.rows.every((row,i)=>row.topicMatch!==false&&row.wordCount===steps[i].words)
  save(report)
  assert.ok(report.ok,'Review the topic or length checks in the report')
}

const count=()=>process.platform==='win32'?(execFileSync('tasklist.exe',['/fo','csv','/nh'],{encoding:'utf8',windowsHide:true})
  .match(/"(?:flyx-standalone|llama-server)\.exe"/gi)||[]).length:0
async function main(){
  const file=process.argv[2]
  if(!file||file.startsWith('--'))throw Error('Provide a report filename before --flyx.')
  if(count())throw Error('Another model is active.')
  const profile=mkdtempSync(join(tmpdir(),'vela-mixed-'))
  Object.assign(process.env,{VELA_EMBEDDED:'1',VELA_DATA:profile,VELA_PROJECTS:join(profile,'projects'),
    VELA_BASE_URL:'',VELA_MODEL:'',VELA_API_KEY:''})
  let service,guard,busy=false
  try{
    service=await import('../server/index.mjs')
    if(count())throw Error('Another model is active.')
    guard=setInterval(()=>{
      if(count()>1){busy=true;service.action('stop').catch(()=>{})}
    },2000)
    const save=r=>writeFileSync(file,JSON.stringify(r,(_k,v)=>typeof v==='string'?
      v.replaceAll(profile,'[profile]').replace(/\b[A-Z]:[\\/][^\n]*/gi,'[local path]'):v,2))
    await exercise(service,process.argv.includes('--flyx')?'flyx':'tuned',save,()=>assert.ok(!busy,'Another model became active'))
  }finally{
    clearInterval(guard)
    try{await service?.shutdown()}finally{rmSync(profile,{recursive:true,force:true,maxRetries:4})}
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
