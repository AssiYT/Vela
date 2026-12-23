import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runAgent} from '../server/agent.mjs'
import {Workspace} from '../server/workspace.mjs'

const claim='Done. Both files were updated.'
const done={answer:claim}
const widget={path:'widget.js',content:'let count = 0\n'}
const update={path:'existing.js',find:'count = 1',replace:'count = 2'}
const original='let count = 1\n'

test('single-file adapters receive createOnly and reject a partial batch before writing',async()=>{
  const staged=[]
  const workspace={list:()=>staged.map(x=>x[0]),changes:()=>staged.map(([path,after])=>({path,after})),
    stage(...args){staged.push(args)}}
  const replies=[{edits:[widget,{path:'more.js',content:'export {}'}]},done]
  const run=()=>runAgent({workspace,model:'fixture',prompt:'Add files.',web:'off',
    check:async()=>({ok:true}),infer:async()=>({text:JSON.stringify(replies.shift())})})
  assert.match(await run(),/cannot stage multiple files/)
  assert.deepEqual(staged,[])
  replies.push({edits:[widget],summary:'Created.'})
  assert.equal(await run(),'Created.')
  assert.deepEqual(staged,[[widget.path,widget.content,true]])
})

async function attempt(t,replies,source=original) {
  const root=mkdtempSync(join(tmpdir(),'vela-rejections-'))
  t.after(()=>rmdirSync(root))
  const project=new Workspace(root)
  project.stage('existing.js',source)
  const draft=project.isolateDraft()
  const initial=project.changes()
  const answer=await runAgent({
    workspace:draft.workspace,model:'fixture',prompt:'Update existing.js and add widget.js.',web:'off',
    check:async()=>({ok:true,checked:1,detail:'Static checks passed.'}),
    infer:async(_model,_messages,opts)=>{
      assert.ok(replies.length,'unexpected model call')
      const next=replies.shift()
      const text=typeof next==='string'?next:JSON.stringify(next)
      opts.delta(text)
      return {text,stats:{stop:'stop'}}
    }
  })
  draft.accept()
  return {answer,initial,changes:project.changes()}
}

test('a later edit restoring a prior draft cannot be summarized as new work',async t=>{
  const {initial,changes,answer}=await attempt(t,[
    {edits:[update],more:true},
    {edits:[{path:update.path,content:original}],summary:claim}
  ])
  assert.deepEqual(changes,initial)
  assert.match(answer,/earlier draft is unchanged/)
})

test('mixed line endings cannot target the wrong copy of a repeated block',async t=>{
  for(const find of ['one\ntwo','one\r\ntwo']){
    const source='// first\r\none\r\ntwo\r\n// second\none\ntwo\n'
    const {changes,initial,answer}=await attempt(t,[{edits:[{...update,find,replace:'red\nblue'}]},done],source)
    assert.deepEqual(changes,initial)
    assert.match(answer,/multiple matches/)
  }
})

test('edits in mixed line endings preserve neighboring text and use the local newline',async t=>{
  for(const [source,find,replace,want] of [
    ['a\r\nb\nc\n','b\nc','B\r\nC','a\r\nB\nC\n'],
    ['a\nb\r\nc\nd','b\nc\nd','B\nC\nD','a\nB\r\nC\nD'],
    ['a\r\nb\nc','b','B\nB','a\r\nB\nB\nc'],
    ['a\nb\r\nc','c','C\nD','a\nb\r\nC\r\nD']
  ]) {
    const {changes}=await attempt(t,[{edits:[{...update,find,replace}]}],source)
    assert.equal(changes[0].after,want)
  }
})

test('unsupported file operations never become partial copies or zero-byte rewrites',async t=>{
  const erase={path:'existing.js',content:''}
  for (const command of [
    {edits:[widget],deletes:['existing.js']},
    {edits:[widget],renames:[{from:'existing.js',to:'widget.js'}]},
    {move:{from:'existing.js',to:'widget.js'}},
    ...[{op:'delete'},{delete:true},{type:'remove'},{action:'rename'},{renameTo:'widget.js'},
      {operation:'move_file'},{newPath:'widget.js'},{append:true}].map(extra=>({edits:[widget,{...erase,...extra}]}))
  ]){
    const {answer,initial,changes}=await attempt(t,[command,done])
    assert.deepEqual(changes,initial)
    assert.match(answer,/unsupported file operation/i)
  }
})

test('ordinary metadata and explicitly empty content still work after an operation rejection',async t=>{
  const {answer,changes}=await attempt(t,[
    {edits:[widget],delete:'existing.js'},
    {edits:[{...widget,content:'',language:'js',type:'text',delete:false},update],
      checks:[{action:'rename'}],deletes:[],summary:'Revision ready.'}
  ])
  assert.equal(answer,'Revision ready.')
  assert.equal(changes.find(c=>c.path==='widget.js')?.after,'')
  assert.equal(changes.find(c=>c.path==='existing.js')?.after,'let count = 2\n')
})

test('a rejected edit batch cannot publish its first edit or claim success',async t=>{
  for(const path of ['dir\\note.js','AUX.js']){
    const {answer,initial,changes}=await attempt(t,[{edits:[widget,update,{path,content:'x'}]},done])
    assert.deepEqual(changes,initial)
    assert.notEqual(answer,claim)
    assert.match(answer,/path|reject|fail|stopped|no (?:changes|edits|files)|not staged/i)
  }
})

test('a later full rewrite cannot silently discard earlier edits to the same file',async t=>{
  for(const first of [widget,update]){
    const overwrite={path:first.path,content:'const unrelated = 10\n'}
    const {answer,initial,changes}=await attempt(t,[{edits:[first,overwrite]},done])
    assert.deepEqual(changes,initial)
    assert.notEqual(answer,claim)
  }
})

test('a corrected batch clears the rejection and allows ordered exact edits',async t=>{
  const {answer,changes}=await attempt(t,[
    {edits:[widget,{...update,find:'missing'}]},
    {edits:[widget,{path:widget.path,find:'0',replace:'3'},update,
      {...update,find:'count = 2',replace:'count = 4'}],summary:'Corrected both counters.'}
  ])
  assert.equal(answer,'Corrected both counters.')
  assert.deepEqual(Object.fromEntries(changes.map(r=>[r.path,r.after])),
    {'widget.js':'let count = 3\n','existing.js':'let count = 4\n'})
})

test('a failed follow-up cannot label an earlier partial batch complete',async t=>{
  const {answer,changes}=await attempt(t,[
    {edits:[widget],more:true},{edits:[{...update,find:'missing'}]},done
  ])
  assert.notEqual(answer,claim)
  assert.match(answer,/partial|attention|fail|stopped|incomplete/i)
  assert.equal(changes.find(c=>c.path==='existing.js')?.after,original)
})

test('duplicate edit fields never redirect a write or publish an unsupported success message',async t=>{
  for(const raw of [
    '{"edits":[{"path":"existing.js","path":"widget.js","content":"let x=2"}]}',
    String.raw`{"edits":[{"path":"existing.js","p\u0061th":"widget.js","content":"let x=2"}]}`,
    '{"edits":[{"path":"widget.js","content":"first","content":"second"}]}',
    '{"edits":[{"path":"existing.js","find":"count = 1","replace":"count = 2","replace":"count = 3"}]}',
    '{"edits":[{"path":"existing.js","content":"first"}],"edits":[{"path":"widget.js","content":"second"}]}'
  ]){
    const {answer,initial,changes}=await attempt(t,[raw,done])
    assert.deepEqual(changes,initial,raw)
    assert.notEqual(answer,claim,raw)
    assert.match(answer,/duplicate|once|reject|stopped|not staged/i)
  }
})

test('a clean retry can recover a duplicate edit field or a duplicate answer',async t=>{
  const first='{"edits":[{"path":"widget.js","content":"first","content":"second"}]}'
  const fixed=await attempt(t,[first,{edits:[widget,update],summary:'Both counters corrected.'}])
  assert.equal(fixed.answer,'Both counters corrected.')
  assert.equal(fixed.changes.find(c=>c.path==='widget.js')?.after,widget.content)
  assert.equal(fixed.changes.find(c=>c.path==='existing.js')?.after,'let count = 2\n')
  const retried=await attempt(t,['{"answer":"First","answer":"Last"}',{answer:'Clarified.'}])
  assert.equal(retried.answer,'Clarified.')
  assert.deepEqual(retried.changes,retried.initial)
})

test('duplicate-looking example data, quoted source text and sibling edits retain their own scopes',async t=>{
  const content='const sample = '+JSON.stringify('{"edits":[{"path":"a","path":"b"}],"answer":"} \\" {"}')+'\n'
  const payload=JSON.stringify({edits:[{...widget,content},update],summary:'Fixture added.'})
  const raw='{"checks":[{"case":{"path":"a","path":"b"},"expected":2},{"x":1,"x":2}],'+payload.slice(1)
  const {answer,changes}=await attempt(t,[raw])
  assert.equal(answer,'Fixture added.')
  assert.equal(changes.find(c=>c.path==='widget.js')?.after,content)
  assert.equal(changes.find(c=>c.path==='existing.js')?.after,'let count = 2\n')
})
