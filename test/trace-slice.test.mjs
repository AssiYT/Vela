import test from 'node:test'
import assert from 'node:assert/strict'
import { makeCase } from '../bench/long.mjs'
import { traceSlice } from '../bench/trace-slice.mjs'

const sourceFiles = prompt => prompt.slice(0,prompt.lastIndexOf('\n\n')).split(/\n\n(?=\/\/ FILE )/)
const record = source => JSON.parse(source.slice(source.indexOf('({')+1,-1))
function replaceUser([system,user],content) { return [system,{...user,content}] }

test('Only original reachable files survive. Order, system, question and alternatives are intact', () => {
  for (const sections of [3,4,5,9,20,61,420,1200]) {
    for (const position of ['early','middle','end']) {
      const {messages}=makeCase({sections,position})
      const before=structuredClone(messages)
      const result=traceSlice(messages)
      assert.deepEqual(messages,before)
      assert.deepEqual(traceSlice(result),result)
      assert.equal(result[0].content,messages[0].content)
      const full=messages[1].content
      const question=full.slice(full.lastIndexOf('\n\n'))
      assert.ok(result[1].content.endsWith(question))
      const files=sourceFiles(result[1].content)
      assert.deepEqual(files,sourceFiles(full).filter(s=>files.includes(s)))
      const rows=files.map(record)
      const page=rows.find(x=>x.menu)
      assert.ok(question.includes(page.path))
      const menu=rows.find(x=>x.id===page.menu)
      const targets=new Set(Object.values(menu.items).map(i=>i.operation))
      assert.equal(Object.keys(menu.items).length,4)
      assert.equal(files.length,2+targets.size)
      if(sections>=10)assert.equal(files.length,6)
      for (const id of targets) {
        const target=rows.find(x=>x.id===id)
        assert.ok(target.production.path && target.preview.path)
      }
    }
  }
})

test('Changing the requested path alone changes the slice. Descendants ignore action and HTTP verb', () => {
  const {messages}=makeCase({sections:30})
  const orig=messages[1].content
  const files=sourceFiles(orig)
  const cut=orig.lastIndexOf('\n\n')
  const question=orig.slice(cut)
  const another=files.map(record).find(x=>x.menu&&!question.includes(x.path))
  const swapped=question.replace(/\/studio\/collections\/\d+\/items/,another.path)
  const newPrompt=replaceUser(messages,orig.slice(0,cut)+swapped)
  const sliced=traceSlice(newPrompt)[1].content
  assert.ok(sourceFiles(sliced).map(record).some(x=>x.path===another.path))
  const change=text=>text.replaceAll(/"primary": "\w+"/g,'"primary": "unrecognized"')
    .replaceAll(/"method": "\w+"/g,'"method": "MOCK"')
  assert.equal(traceSlice(replaceUser(newPrompt,change(newPrompt[1].content)))[1].content,change(sliced))
})

test('Malformed or incomplete fixture falls back intact, including a missing competing endpoint',()=>{
  const {messages}=makeCase({sections:60})
  const input=messages[1].content
  const kept=sourceFiles(traceSlice(messages)[1].content)
  const page=kept.map(record).find(x=>x.menu)
  const menu=kept.map(record).find(x=>x.id===page.menu)
  const alternate=kept.find(s=>record(s).id===menu.items[page.secondary].operation)
  const cut=input.lastIndexOf('\n\n')
  const question=input.slice(cut)
  for(const broken of [
    'normal chat',
    input+' '+page.path,
    input.replace('define','unknown'),
    input.replace('({','({bad'),
    kept[0]+'\n\n'+input,
    input.replace(alternate,alternate.replace('"preview":','"disabled":')),
    sourceFiles(input).filter(s=>s!==alternate).join('\n\n')+question
  ]) {
    const sample=replaceUser(messages,broken)
    assert.equal(traceSlice(sample),sample)
  }
})

