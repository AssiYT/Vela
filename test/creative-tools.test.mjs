import {test} from 'node:test'
import {EventEmitter} from 'node:events'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,realpathSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

// Invoke the same action dispatcher used by the desktop and HTTP transports.
// Seed real persisted turns so branching needs neither a model nor a listener.
async function fixture(t,setup) {
  const dir=mkdtempSync(join(tmpdir(),'vela-creative-'))
  const projects=join(dir,'projects'),root=join(projects,'Sample')
  mkdirSync(join(root,'src'),{recursive:true})
  const env={VELA_DATA:dir,VELA_PROJECTS:projects,VELA_EMBEDDED:'1',VELA_MODELS:join(dir,'no-models'),
    VELA_LLAMA:join(dir,'no-engine'),VELA_TUNED_BINARY:'',VELA_FLYX_BINARY:'',VELA_MTP:'0',
    VELA_BASE_URL:'',VELA_MODEL:'',VELA_API_KEY:''}
  const prior={...process.env}
  let service
  t.after(async()=>{
    try { await service?.shutdown() }
    finally {
      for (const key of Object.keys(env)) {
        if (prior[key]===undefined) delete process.env[key]
        else process.env[key]=prior[key]
      }
      rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
    }
  })
  Object.assign(process.env,env)
  const turns=['First idea','Try a different layout','Keep this version'].map((prompt,i)=>({
    prompt,answer:'Reply '+i,route:'chat',mode:'chat',tools:[],stats:[],time:100+i,elapsed:20
  }))
  setup?.(turns[0])
  const thread={id:'original',title:'Design',turns}
  const project={id:'p',root:realpathSync.native(root),memory:false,pending:[],threads:[thread]}
  writeFileSync(join(dir,'history.json'),JSON.stringify({active:'p',projects:[project]}))
  writeFileSync(join(root,'index.html'),[
    '<!doctype html>', '<link rel="stylesheet" href="style.css">', '<main>',
    '<button id="save">Save</button>', '<script type="module" src="src/app.js"></script>', '</main>'
  ].join('\n'))
  writeFileSync(join(root,'style.css'),'#save { color: blue }')
  writeFileSync(join(root,'src/app.js'),"// Entry\nimport {label} from './label.js'\nconsole.log(label)")
  writeFileSync(join(root,'src/label.js'),"export const label = 'Save'")
  const action=async(op,body={},res)=>structuredClone(await service.action(op,{id:'p',...body},res))
  const mutate=(state,op,args)=>action(op,{revision:state.revision,...args})
  async function restart() {
    await service?.shutdown()
    service=await import('../server/index.mjs?creative='+randomUUID())
    return action('state')
  }
  const initial=await restart()
  assert.deepEqual(initial.models,[])
  return {root,thread,action,mutate,restart,initial,setPreview:fn=>service.setPreviewCheck(fn)}
}

test('Try checks the current draft offline with no selected model and saves only a verified replay',async t=>{
  const {thread,action,mutate,restart,initial,setPreview}=await fixture(t)
  const content='<button>Save</button><output>Idle</output>'
  let state=await mutate(initial,'stage',{path:'index.html',content})
  const attempts=[]
  setPreview(async(files,steps,signal,{width})=>{
    attempts.push({files,steps,width})
    return {count:steps.length}
  })
  async function send(prompt,mode='auto'){
    const events=[]
    const res=Object.assign(new EventEmitter(),{writeHead(){},write(data){events.push(JSON.parse(data))},end(){this.writableEnded=true;this.emit('close')}})
    await action('run',{revision:state.revision,thread:thread.id,mode,web:'on',model:'',prompt},res)
    assert.equal(events.at(-1).type,'finish')
    state=events.at(-1).state
    return state.threads[0].turns.at(-1)
  }
  const text='Try: click "Save" → see "Saved"'
  const turn=await send(text)
  assert.equal(turn.localCheck,true)
  assert.equal(turn.model,'')
  assert.deepEqual(turn.stats,[])
  assert.match(turn.answer,/Passed 2 steps/)
  assert.deepEqual(attempts.map(r=>r.width),[390,1040])
  assert.deepEqual(Object.keys(attempts[0].files),['index.html','style.css'])
  assert.equal(attempts[0].files['index.html'],content)
  assert.deepEqual(turn.tools.map(t=>t.name),['Try app'])
  assert.deepEqual(turn.tools[0].trial.steps,[['click','Save'],['visible','Saved']])
  const unusable=await send('Try: click "Save" → see "Saved" → click "Save"')
  assert.equal(unusable.tools[0].status,'error')
  assert.ok(!unusable.tools[0].trial)
  assert.equal(attempts.length,2)
  for(const [prompt,mode] of [[text,'chat'],['Explain this screen','auto'],['Build this\n'+text,'auto']])
    await assert.rejects(send(prompt,mode),/Select an available model/)
  const reopened=await restart()
  assert.equal(reopened.changes[0].after,content)
  setPreview(async()=>({count:1,reason:'not-visible'}))
  const result=await mutate(reopened,'recheck',{thread:thread.id,tool:turn.tools[0].id})
  assert.equal(result.ok,false)
  assert.match(result.detail,/Step 2 at 390 px/)
})

test('check a saved interaction on a different revision without editing or loading a model',async t=>{
  const steps=[['visible','Total 0'],['click','Add'],['visible','Total 1']]
  const {thread,action,mutate,restart,initial,setPreview}=await fixture(t,turn=>{
    turn.prompt='Add one with "Add". Begin at "Total 0".'
    turn.tools=[{id:'proof',name:'Try app',status:'done',trial:{paths:['index.html'],steps}}]
  })
  const page='<button>Add</button><output>Total 0</output>'
  const staged=await mutate(initial,'stage',{path:'index.html',content:page})
  const state=await restart()
  const identity={thread:thread.id,tool:'proof'}
  const widths=[]
  setPreview(async(files,checked,signal,{width})=>{
    assert.deepEqual(Object.keys(files),['index.html'])
    assert.equal(files['index.html'],page)
    assert.equal(checked[1].name,'Add')
    widths.push(width)
    return {count:3}
  })
  await assert.rejects(mutate(initial,'recheck',identity),/changed/)
  await assert.rejects(mutate(state,'recheck',{...identity,tool:'not-stored',trial:{steps}}),/no longer/)
  const reply=await mutate(state,'recheck',identity)
  assert.equal(reply.ok,true)
  assert.deepEqual(widths,[390,1040])
  const after=await action('state')
  assert.equal(after.revision,state.revision)
  assert.deepEqual(after.changes,staged.changes)
  assert.deepEqual(after.threads,state.threads)
  assert.deepEqual(after.models,[])
})

test('original preview compiles imports from the disk view and rejects stale comparisons',async t=>{
  const {root,action,mutate,initial}=await fixture(t)
  writeFileSync(join(root,'show.js'),"import {label} from './src/label.js'; console.log(label)")
  const draft=await mutate(initial,'stage',{path:'src/label.js',content:"export const label = 'NeonDraft'"})
  const revision=draft.revision
  const entry='show.js'
  assert.match((await action('compile',{entry})).code,/NeonDraft/)
  const original=await action('compile',{entry,original:true,revision})
  assert.doesNotMatch(original.code,/NeonDraft/)
  assert.match(original.code,/Save/)
  assert.equal((await action('read',{path:'src/label.js',original:true,revision})).content,"export const label = 'Save'")
  const newFile=await mutate(draft,'stage',{path:'new.js',content:'export const color=1'})
  await assert.rejects(action('read',{path:'new.js',original:true,revision:newFile.revision}),/not found/i)
  await assert.rejects(action('compile',{entry,original:true,revision}),/changed/i)
  writeFileSync(join(root,'src/label.js'),"export const label = 'External'")
  await assert.rejects(action('read',{path:'src/label.js',original:true,revision:newFile.revision}),/changed/i)
  assert.deepEqual((await action('state')).changes,newFile.changes)
})

test('on-demand impact check points to an unchanged caller with a missing import',async t=>{
  const {action,mutate,initial}=await fixture(t)
  const draft=await mutate(initial,'stage',{path:'src/label.js',content:"export const name = 'Save'"})
  const res=await action('impact',{review:true,revision:draft.revision})
  assert.ok(res.risks.items.some(item=>item.path==='src/app.js'&&item.line===2&&item.message.includes('label')))
  await assert.rejects(action('impact',{review:true,revision:initial.revision}),/changed/i)
  assert.deepEqual((await action('state')).changes,draft.changes)
})

for(const review of [false,true])test('inspecting dependencies cannot authorize overwriting an external edit, review='+review,async t=>{
  const {root,action,mutate,initial}=await fixture(t)
  const draft=await mutate(initial,'stage',{path:'src/label.js',content:"export const latest = 'Save'"})
  const path='src/app.js'
  const {content}=await action('read',{path})
  writeFileSync(join(root,path),content+'\n// Changed outside the editor')
  const res=await action('impact',review?{review,revision:draft.revision}:{})
  assert.ok(res.items.some(item=>item.path===path))
  if(review)assert.ok(res.risks.items.some(item=>item.path===path))
  else assert.equal(res.risks,undefined)
  await assert.rejects(mutate(draft,'stage',{path,content:content+'\n// My edit'}),/changed/i)
})

test('repeating a review sees callers added or fixed by another editor without a new draft',async t=>{
  const {root,action,mutate,initial}=await fixture(t)
  const draft=await mutate(initial,'stage',{path:'src/label.js',content:"export const latest = 'Save'"})
  const inspect=()=>action('impact',{review:true,revision:draft.revision})
  const path='outside.js'
  assert.ok(!(await inspect()).items.some(item=>item.path===path))
  writeFileSync(join(root,path),"import {label} from './src/label.js'; console.log(label)")
  const added=await inspect()
  assert.ok(added.items.some(item=>item.path===path))
  assert.ok(added.risks.items.some(item=>item.path===path))
  writeFileSync(join(root,path),"import {latest} from './src/label.js'; console.log(latest)")
  const fixed=await inspect()
  assert.ok(fixed.items.some(item=>item.path===path))
  assert.ok(!fixed.risks.items.some(item=>item.path===path))
  assert.equal((await action('state')).revision,draft.revision)
})

test('named takes survive a restart and restore a multi-file draft without writing it to the project',async t=>{
  const {root,action,mutate,restart,initial}=await fixture(t)
  const css=await mutate(initial,'stage',{path:'style.css',content:'#save { color: orange }'})
  const draft=await mutate(css,'stage',{path:'new.js',content:'export const hue = 24'})
  const saved=await mutate(draft,'take',{command:'save',name:'  Tangerine  '})
  assert.deepEqual(saved.changes,draft.changes)
  const [{id:takeId,name,files}]=saved.takes
  assert.equal(name,'Tangerine')
  assert.equal(files,2)
  assert.deepEqual(Object.keys(saved.takes[0]).sort(),['files','id','name','time'])
  await mutate(saved,'discard')
  const reopened=await restart()
  assert.deepEqual(reopened.takes,saved.takes)
  assert.deepEqual(reopened.changes,[])
  const restored=await mutate(reopened,'take',{command:'restore',takeId})
  assert.deepEqual(restored.changes,draft.changes)
  assert.equal((await action('read',{path:'new.js'})).content,'export const hue = 24')
  const deleted=await mutate(restored,'take',{command:'delete',takeId})
  assert.deepEqual(deleted.takes,[])
  assert.deepEqual(deleted.changes,restored.changes)
  await assert.rejects(mutate(deleted,'take',{command:'restore',takeId}),/no longer available/)
  assert.equal(existsSync(join(root,'new.js')),false)
  assert.equal(readFileSync(join(root,'style.css'),'utf8'),'#save { color: blue }')
})

test('stale tab actions and an externally modified take base preserve the live draft and revision',async t=>{
  const {root,action,mutate,initial}=await fixture(t)
  const before=await mutate(initial,'stage',{path:'style.css',content:'#save { color: purple }'})
  const saved=await mutate(before,'take',{command:'save',name:'Purple'})
  const takeId=saved.takes[0].id
  for (const command of ['save','restore','delete'])
    await assert.rejects(mutate(before,'take',{command,name:'Stale',takeId}),/another tab/)
  await assert.rejects(mutate(before,'branch',{thread:'original',index:0}),/another tab/)
  const empty=await mutate(saved,'discard')
  const current=await mutate(empty,'stage',{path:'notes.md',content:'Latest draft'})
  writeFileSync(join(root,'style.css'),'/* external edit */')
  await assert.rejects(mutate(current,'take',{command:'restore',takeId}),/Changed on disk/)
  const now=await action('state')
  assert.equal(now.revision,current.revision)
  assert.deepEqual(now.takes,current.takes)
  assert.deepEqual(now.changes,current.changes)
  assert.deepEqual(now.threads,initial.threads)
  assert.equal(readFileSync(join(root,'style.css'),'utf8'),'/* external edit */')
})

test('impact follows runtime references and locate reads staged markup and styles without changing revision',async t=>{
  const {action,mutate,initial}=await fixture(t)
  assert.deepEqual((await action('impact')).items,[])
  const draft=await mutate(initial,'stage',{path:'src/label.js',content:"export const label = 'Publish'"})
  const report=await action('impact')
  assert.equal(report.partial,false)
  assert.deepEqual(report.items,[
    {path:'src/app.js',via:'src/label.js',line:2,depth:1},
    {path:'index.html',via:'src/app.js',line:5,depth:2}
  ])
  const picked={selector:'button#publish',text:'Publish'}
  assert.deepEqual(await action('locate',{picked}),[])
  const markup=await mutate(draft,'stage',{path:'index.html',content:'<main>\n<button id="publish">Publish</button>\n</main>'})
  const styled=await mutate(markup,'stage',{path:'style.css',content:'body {}\n\n#publish { color: green }'})
  const hits=await action('locate',{picked})
  assert.deepEqual(hits.map(h=>[h.path,h.line]),[['index.html',2],['style.css',3]])
  assert.match(hits[0].excerpt,/Publish/)
  assert.deepEqual(await action('locate',{picked:{selector:4}}),[])
  assert.deepEqual((await action('impact')).items.map(i=>i.path),['src/app.js'])
  const now=await action('state')
  assert.equal(now.revision,styled.revision)
  assert.deepEqual(now.changes,styled.changes)
})

test('branching persists only the chosen prefix, keeps the original and shares the current project draft',async t=>{
  const {thread,action,mutate,restart,initial}=await fixture(t)
  const draft=await mutate(initial,'stage',{path:'copy.txt',content:'Current draft'})
  for (const index of [-1,1.5,thread.turns.length])
    await assert.rejects(mutate(draft,'branch',{thread:thread.id,index}),/saved reply/)
  await assert.rejects(mutate(draft,'branch',{thread:'missing',index:0}),/saved reply/)
  assert.equal((await action('state')).revision,draft.revision)
  const branched=await mutate(draft,'branch',{thread:thread.id,index:1})
  const [copy,original]=branched.threads
  assert.notEqual(copy.id,original.id)
  assert.match(copy.title,/Try a different layout/)
  assert.deepEqual(copy.turns,thread.turns.slice(0,2))
  assert.deepEqual(original,thread)
  assert.deepEqual(branched.changes,draft.changes)
  const renamed=await mutate(branched,'rename',{thread:copy.id,title:'Alternate'})
  const reopened=await restart()
  assert.deepEqual(reopened.threads,renamed.threads)
  assert.equal(reopened.threads[0].title,'Alternate')
  assert.deepEqual(reopened.threads[1],thread)
  assert.deepEqual(reopened.changes,draft.changes)
})

test('reopened conflicts block take restoration and branching, while deleting the take preserves the external file',async t=>{
  const {root,mutate,restart,initial}=await fixture(t)
  const draft=await mutate(initial,'stage',{path:'style.css',content:'/* mine */'})
  const saved=await mutate(draft,'take',{command:'save',name:'Mine'})
  const takeId=saved.takes[0].id
  writeFileSync(join(root,'style.css'),'/* theirs */')
  const conflict=await restart()
  assert.equal(conflict.conflict,true)
  await assert.rejects(mutate(conflict,'take',{command:'restore',takeId}),/external file changes/)
  await assert.rejects(mutate(conflict,'branch',{thread:'original',index:0}),/changed outside/)
  const removed=await mutate(conflict,'take',{command:'delete',takeId})
  assert.deepEqual(removed.takes,[])
  assert.deepEqual(removed.changes,saved.changes)
  const discarded=await mutate(removed,'discard')
  assert.equal(discarded.conflict,false)
  assert.equal(readFileSync(join(root,'style.css'),'utf8'),'/* theirs */')
})
