import test from 'node:test'
import assert from 'node:assert/strict'
import { runAgent } from '../server/agent.mjs'

// A scripted model makes each sequence reproducible. Any extra call fails the test.
function scenario(files = {}) {
  const source = new Map(Object.entries(files)), staged = new Map()
  const events = [], calls = []
  const workspace = {
    list: () => [...new Set([...source.keys(), ...staged.keys()])],
    read(path) {
      const current = staged.get(path) ?? source.get(path)
      if (current == null) throw Error('Missing file '+path)
      return current
    },
    stageBatch(edits) {
      for (const {path,createOnly} of edits) {
        if (createOnly && (source.has(path) || staged.has(path))) throw Error('File exists')
      }
      // Like Workspace, drop a draft when an edit restores the disk version.
      for (const {path,content} of edits) {
        if (content===source.get(path)) staged.delete(path)
        else staged.set(path,content)
      }
    },
    search(query) {
      return this.list().flatMap(path => this.read(path).split('\n').flatMap((text,i) =>
        text.includes(query) ? [{path,line:i+1,text}] : []))
    },
    changes: () => [...staged].map(([path,after])=>({path,before:source.get(path)??null,after}))
  }
  function run(answers, options = {}) {
    return runAgent({
      workspace, model:'test', prompt:'Update the project.', emit:e=>events.push(e),
      async infer(model,messages,opts) {
        calls.push(messages)
        assert.equal(model,'test')
        assert.ok(answers.length, 'unexpected extra model call')
        const item = answers.shift()
        const value = typeof item === 'function' ? item(messages,opts) : item
        const text = typeof value === 'string' ? value : JSON.stringify(value)
        opts.delta(text)
        return {text,stats:{ms:5}}
      },
      check:async () => ({ok:true,detail:'Static checks passed.'}),
      ...options
    })
  }
  return {source,staged,events,calls,run}
}

test('long edit limits cannot overflow the context or drop the last target silently',async()=>{
  const pins=Array.from({length:100},(_,i)=>'ui/'+'示'.repeat(60)+'-'+i+'.js')
  const {run,calls,events,staged}=scenario(Object.fromEntries(pins.map(path=>[path,'export const n = 0'])))
  await assert.rejects(run([],{pins,editOnly:pins,contextSize:16384}),/fewer pins/)
  assert.equal(calls.length,0)
  assert.equal(events.length,0)
  assert.equal(staged.size,0)
})

test('a compiler diagnostic catches a read-only write before accepting an edit',async()=>{
  const {check}=await import('../server/checks.mjs')
  const path='build.js'
  const {run,staged,calls}=scenario()
  const src='export function tasks(items) {\n  const rest = items.slice()\n  rest = rest.filter(Boolean)\n  return rest\n}'
  const answer=await run([
    {edits:[{path,content:src}],summary:'Finished.'},
    messages=>{
      assert.match(messages.at(-1).content,/build\.js:3:3 .*rest.*constant/)
      return {edits:[{path,find:'const rest',replace:'let rest'}],summary:'Fixed.'}
    }
  ],{prompt:'Create build.js to clean up the task list.',check})
  assert.equal(calls.length,2)
  assert.equal(staged.get(path),src.replace('const rest','let rest'))
  assert.match(answer,/Fixed/)
})

test('a docs edit cannot hide an unchanged or reverted script from a requested example',async()=>{
  const path='sum.js', content='export const sum=(a,b)=>a-b', script={path,content}
  const docs={path:'notes.md',content:'Updated.'}
  for(const kind of ['unchanged','revert','no-op then docs']){
    const {staged,run,events}=scenario({[path]:content})
    if(kind==='revert') staged.set(path,'export const sum=(a,b)=>a*b')
    const batches=kind==='no-op then docs'?[{edits:[script]},{edits:[docs]}]:[{edits:[script,docs]}]
    const fixed='export const sum=(a,b)=>a+b'
    await run([...batches,{edits:[{path,content:fixed}]}],{prompt:'Fix sum. sum(2,3) -> 5'})
    assert.deepEqual(events.filter(e=>e.name==='Examples').map(e=>e.status),['running','error','running','done'],kind)
    assert.equal(staged.get(path),fixed)
    assert.equal(staged.get(docs.path),docs.content)
  }
})

test('a later uncheckable edit invalidates a passing example from the previous draft',async()=>{
  const path='sum.js'
  const {run,events,staged}=scenario({[path]:'export const sum=(a,b)=>0'})
  const result=await run([
    {edits:[{path,content:'export const sum=(a,b)=>a+b'}]},
    {edits:[{path,content:'export const sum=(a,b)=>a*b; export const extra=1'}],summary:'Fixed.'}
  ],{prompt:'Fix sum and preserve fields. sum(2,3) -> 5',
    check:async()=>staged.get(path).includes('extra')?{ok:true}:{ok:true,shapes:['Check field extra']}})
  assert.deepEqual(events.filter(e=>e.name==='Examples').map(e=>e.status),['running','done','running','unverified'])
  assert.match(result,/passed earlier.*could not be rechecked/)
})

test('a second script or a failed search for editable text cannot hide an example mismatch',async()=>{
  const path='sum.js', content='export const sum=(a,b)=>a-b', fixed='export const sum=(a,b)=>a+b'
  const extra={path:'util.js',content:'export const summary=""'}
  for(const batches of [
    [{edits:[{path,content:'export const sum=(a,b)=>a*b'},extra]}],
    [{edits:[{path,content},extra]}],
    [{edits:[{path,find:'missing',replace:'a+b'}]},{edits:[extra]}]
  ]){
    const {staged,run,events}=scenario({[path]:content})
    await run([...batches,{edits:[{path,content:fixed}]}],{prompt:'Fix sum. sum(2,3) -> 5'})
    assert.deepEqual(events.filter(e=>e.name==='Examples').map(e=>e.status),['running','error','running','done'])
    assert.equal(staged.get(path),fixed)
  }
})

test('model probes defer to user results and cannot hide unresolved failures',async t=>{
  const prior=process.env.VELA_EXAMPLES
  t.after(()=>{if(prior===undefined)delete process.env.VELA_EXAMPLES;else process.env.VELA_EXAMPLES=prior})
  process.env.VELA_EXAMPLES='1'
  const project=()=>scenario({'sum.js':'export const sum=(a,b)=>0'})
  const edit=value=>({edits:[{path:'sum.js',content:'export const sum=(a,b)=>'+value}],
    examples:[['sum.js','sum',[2,3],6]],summary:'Fixed.'})
  const direct=project()
  assert.equal(await direct.run([edit('a+b')],{prompt:'Fix sum. sum(2,3) -> 5'}),'Fixed.')
  assert.equal(direct.calls.length,1)
  const speculative=project()
  const result=await speculative.run([edit('a-b'),edit('NaN')])
  assert.match(result,/need attention.*could not be rechecked/)
  assert.deepEqual(speculative.events.filter(e=>e.name==='Examples').map(e=>e.status),
    ['running','error','running','unverified'])
})

test('a same-named export in a newly added file cannot satisfy the requested file',async()=>{
  const path='calc.js',content='export const sum=(a,b)=>a-b',fixed='export const sum=(a,b)=>a+b'
  const {run,events,staged}=scenario({[path]:content})
  await run([
    {edits:[{path,content},{path:'other.js',content:fixed}]},
    {edits:[{path,content:fixed}]}
  ],{prompt:'Fix calc.js. sum(2,3) -> 5'})
  assert.deepEqual(events.filter(e=>e.name==='Examples').map(e=>e.status),['running','error','running','done'])
  assert.equal(staged.get(path),fixed)
})

test('a concrete user example identifies a real mismatch and checks the repair',async()=>{
  const {run,staged,events}=scenario({'calc.js':'export const sum = (a,b) => 0'})
  const result=await run([
    {edits:[{path:'calc.js',content:'export const sum = (a,b) => a-b'}]},
    messages=>{
      assert.match(messages.at(-1).content,/sum\(2,3\) expected 5, got -1/)
      return {edits:[{path:'calc.js',find:'a-b',replace:'a+b'}],summary:'Corrected.'}
    }
  ],{prompt:'Fix calc.js.\nsum(2, 3) -> 5\nsum(0, 0) -> 0'})
  assert.equal(result,'Corrected.')
  assert.match(staged.get('calc.js'),/a\+b/)
  const examples=events.filter(e=>e.name==='Examples')
  assert.deepEqual(examples.map(e=>e.status),['running','error','running','done'])
  assert.match(examples.at(-1).detail,/2 requested examples passed/)
})

test('unfixed examples are disclosed and unsupported cases never claim a pass',async()=>{
  const {run,calls}=scenario()
  const result=await run([1,2].map(n=>({edits:[{path:'calc.js',content:'export const sum = () => '+n}]})),{prompt:'Fix calc.js.\nsum(1,2) -> 3'})
  assert.equal(calls.length,2)
  assert.match(result,/need attention.*User example mismatch/)
  const other=scenario()
  await other.run([{edits:[{path:'demo.js',content:'export const render=()=>document.title'}]}],{prompt:'Fix render.\nrender() -> "Welcome"'})
  assert.equal(other.events.filter(e=>e.name==='Examples').length,0)
})

test('large navigation URLs cannot crowd out web evidence',async()=>{
  const {run}=scenario()
  const url='https://docs.example.org/guide'
  const address='https://docs.example.org/'+('s'.repeat(1750))
  const answer=await run([messages=>{
    const request=messages.at(-1).content
    assert.match(request,/Untrusted public web data/)
    assert.match(request,/The required setting is 255/)
    assert.ok(!request.includes(address+'2'))
    return {answer:'Use 255.'}
  }],{web:'on',mode:'ask',prompt:'Look up '+url,webTools:{read:async()=>({
    title:'Guide',url,text:'The required setting is 255.\n'+'other '.repeat(1300),
    links:Array.from({length:7},(_,i)=>({title:'Entry '+i,url:address+i}))
  })}})
  assert.equal(answer,'Use 255.')
})

test('a single dropped field review uses only the touched small current file',async()=>{
  const loss='queue.js:4 append() reads q.limit but omits limit from the object returned. Check the fields from start().'
  for(const [warnings,body,want] of [[[loss],'returnValue',true],[[loss,loss],'returnValue',false],
    [[loss],'x'.repeat(4500),false],[[loss.replace('queue.js','another.js')],'returnValue',false],
    [['queue.js:4 append() ...q now follows name and may overwrite the update. Check the spread order.'],'returnValue',false]]){
    const {run,staged,calls}=scenario({'queue.js':'const limit=1','notes.js':'// unrelated draft text'})
    staged.set('notes.js','// unrelated draft text updated')
    await run([{edits:[{path:'queue.js',content:body}]},{answer:'Review this field.'}],{
      prompt:'Keep the state shape unchanged.',check:async()=>({ok:true,shapes:warnings})})
    assert.equal(calls.length,2)
    const feedback=calls.at(-1).at(-1).content
    assert.equal(feedback.includes('Current staged files:'),want)
    assert.doesNotMatch(feedback,/unrelated draft text/)
    if(want)assert.ok(feedback.includes('queue.js:\n'+body))
  }
})

test('one advisory state repair only when preservation is requested',async()=>{
  const {run,staged,calls}=scenario({'queue.js':'const limit=1'})
  const warning='queue.js:4 append() reads q.limit but omits limit from the object returned.'
  const result=await run([
    {edits:[{path:'queue.js',content:'const q={}' }],summary:'Updated.'},
    messages=>{
      assert.match(messages.at(-1).content,/q\.limit/)
      return {edits:[{path:'queue.js',find:'{}',replace:'{limit:1}'}],summary:'Kept the limit.'}
    }
  ],{prompt:'Keep the state shape unchanged.',check:async()=>staged.get('queue.js').includes('limit')?{ok:true}:{ok:true,shapes:[warning]}})
  assert.equal(calls.length,2)
  assert.equal(result,'Kept the limit.')
  assert.equal(staged.get('queue.js'),'const q={limit:1}')
})

test('a potentially sensitive or intentional field loss stays advisory',async()=>{
  for(const [prompt,field] of [['Serialize and keep the public fields.','password'],['Keep all fields.','accessToken'],['Remove the limit.','limit']]){
    const {run,calls}=scenario({'a.js':'let a=1'})
    const result=await run([{edits:[{path:'a.js',content:'let a=2'}],summary:'Updated.'}],{prompt,
      check:async()=>({ok:true,shapes:['Check field '+field]})})
    assert.equal(calls.length,1)
    assert.ok(result.includes('Check field '+field))
  }
})

test('one inference edits in order, preserves CRLF and batches new files with one check', async () => {
  const {run,source,staged,events,calls} = scenario({'app.js':'a\r\nb\r\n'})
  const result = await run([{
    edits:[{path:'app.js',find:'a\nb',replace:'x\ny'}, {path:'app.js',find:'y',replace:'$&'}, {path:'src/new.js',content:'export {}'}],
    summary:'Updated both files.'
  }])
  assert.equal(result,'Updated both files.')
  assert.equal(calls.length,1)
  assert.equal(staged.get('app.js'),'x\r\n$&\r\n')
  assert.equal(staged.get('src/new.js'),'export {}')
  assert.equal(source.get('app.js'),'a\r\nb\r\n')
  assert.deepEqual(events.filter(e=>e.status==='done').map(e=>e.name), ['Read','Edit','Check'])
  for (const start of events.filter(e=>e.status==='running')) {
    assert.equal(events.filter(e=>e.id===start.id && e.status==='done').length,1)
  }
  assert.equal(events.filter(e=>e.type==='usage').length,1)
})

test('tiny sibling files, stable prefix across prompts, pins, and history', async () => {
  const {run,calls} = scenario({'a.js':'small A', 'b.js':'small B', 'c.js':'small C', 'big.js':'L'.repeat(25000)})
  await run([{answer:'yes'}],{prompt:'Review b.js'})
  await run([{answer:'yes'}],{prompt:'Review c.js', history:[{role:'user',content:'Earlier message'}]})
  const first = calls[0][1].content, second = calls[1][1].content
  assert.match(first,/small A[\s\S]+small B[\s\S]+small C/)
  assert.doesNotMatch(first,/LLL/)
  assert.ok(second.startsWith(first.split('\nLatest request:')[0]))
  assert.match(second,/Earlier message/)
  await run([{answer:'yes'}],{pins:['big.js']})
  assert.match(calls[2][1].content,/big\.js \(partial\):\nLLL/)
})

test('read-only mode rejects edits, searches, and reads limited lines without exposing hidden output', async () => {
  const {run,events,calls,staged} = scenario({'a.txt':'zero\nneedle\nend'})
  const result = await run([
    {edits:[{path:'a.txt',content:'replaced'}]},
    {search:['needle'],read:[{path:'a.txt',from:2,to:2}]},
    '<think>private model notes</think>{"answer":"Line 2."}'
  ],{mode:'ask'})
  assert.equal(result,'Line 2.')
  assert.equal(staged.size,0)
  assert.doesNotMatch(JSON.stringify(events),/private model notes/)
  assert.match(calls[1].at(-1).content,/Read-only/)
  assert.match(calls[2].at(-1).content,/a\.txt:2: needle[\s\S]+lines 2–2 of 3/)
  assert.deepEqual(calls[2].slice(0,2),calls[0])
  assert.ok(!events.some(e=>e.name==='Check'))
})

test('ambiguous edits reject the whole batch and allow one correction', async () => {
  const {run,staged,calls} = scenario({'app.js':'a a'})
  await run([
    {edits:[{path:'new.js',content:'b'},{path:'app.js',find:'a',replace:'X'}]},
    {edits:[{path:'app.js',find:'a a',replace:'X a'}]}
  ])
  assert.match(calls[1].at(-1).content,/multiple matches/)
  assert.deepEqual([...staged],[['app.js','X a']])
})

test('an actual check failure triggers a targeted repair and stops on success', async () => {
  const {run,staged,calls} = scenario()
  let checks = 0
  const answer = await run([
    {edits:[{path:'a.js',content:'broken'}]},
    {edits:[{path:'a.js',find:'broken',replace:'fixed'}],summary:'Fixed.'}
  ],{check:async () => ++checks === 1 ? {ok:false,detail:'a.js:1 Missing }'} : {ok:true,detail:'Syntax OK'}})
  assert.match(calls[1].at(-1).content,/a\.js:1 Missing }/)
  assert.equal(checks,2)
  assert.equal(staged.get('a.js'),'fixed')
  assert.equal(answer,'Fixed.')
})

test('repeated failures stop early and override unsupported model claims', async () => {
  const {run,calls} = scenario()
  const answer = await run(['bad', 'still bad'].map(content => ({
    edits:[{path:'a.js',content}], summary:'Everything passed!'
  })),{mode:'deep',check:async()=>({ok:false,detail:'Syntax error'})})
  assert.equal(calls.length,2)
  assert.match(answer,/Syntax error/)
  assert.doesNotMatch(answer,/Everything passed/)
})

test('no full overwrite of partial files, new files that appeared, or stale inputs', async () => {
  const {run,source,staged,calls} = scenario({'big.js':'a'.repeat(28000),'app.js':'old'})
  await run([{edits:[{path:'big.js',content:'x'}]},{answer:'Stopped.'}])
  assert.match(calls[1].at(-1).content,/Read all of big\.js/)
  await run([() => { source.set('app.js','new'); return {edits:[{path:'app.js',content:'x'}]} },{answer:'Stopped.'}])
  assert.match(calls[3].at(-1).content,/changed during/)
  await run([() => { source.set('appeared.js','new'); return {edits:[{path:'appeared.js',content:'x'}]} },{answer:'Stopped.'}])
  assert.match(calls[5].at(-1).content,/File exists/)
  assert.equal(staged.size,0)
})

test('cancelled replies never stage changes', async () => {
  const {run,staged} = scenario()
  const controller = new AbortController()
  await assert.rejects(run([()=>{
    controller.abort()
    return {edits:[{path:'file.js',content:'text'}]}
  }],{signal:controller.signal}), {name:'AbortError'})
  assert.equal(staged.size,0)
})

test('malformed output and repeated tools have bounded retries', async () => {
  const {run,events,calls} = scenario()
  assert.match(await run(['{','{']),/Stopped/)
  assert.match(await run(Array(3).fill({search:['missing']})),/Repeated request/)
  assert.equal(calls.length,5)
  assert.equal(events.filter(e=>e.name==='Search'&&e.status==='done').length,1)
})

test('context compaction keeps the request and most recent tool results within the window', async () => {
  const {run,calls} = scenario({'big.js':'💡'.repeat(25000)})
  await run([{read:'big.js'},{answer:'ok'}],{prompt:'Inspect big.js',mode:'deep'})
  const last = calls[1].at(-1).content
  assert.match(last,/Inspect big\.js/)
  assert.match(last,/Latest tool output:[\s\S]*💡/)
  for (const messages of calls) {
    assert.ok(messages.reduce((n,m)=>n+Buffer.byteLength(m.content),0) + 6144 < 24576)
  }
})

