import test from 'node:test'
import assert from 'node:assert/strict'
import {pageImports} from '../server/page-imports.mjs'

const entry='src/App.tsx'
function collect(files,edges,room=18000){
  const imports=new Map(Object.entries(edges).map(([p,children])=>[p,new Set(children)]))
  const selected=new Set([entry])
  const result=pageImports({files,imports},selected,room)
  assert.deepEqual([...selected],[entry])
  assert.ok(Buffer.byteLength(result.text)<=Math.min(2600,room))
  assert.ok(result.paths.length<=4)
  return result
}

test('include only the selected exported constants, including a named alias through a barrel',()=>{
  const files={
    [entry]:"import type {Line} from './types'\nimport React from 'react'\nimport {tariff as rate} from '@/rules'\n"+
      "import {summary} from './terms'\nexport function Bill(n:number){return <p>{summary} {rate*n}</p>}",
    'src/rules/index.ts':"export {amount as tariff} from '../terms'\nexport {other} from './inactive'",
    'src/rules/inactive.ts':'export const other="Unused"',
    'src/terms.ts':'export const log="'+('Large'.repeat(500))+'"\n'+
      'export const amount = {\n  price: 4\n}\nexport const summary = "Each extra item costs four."\nexport const internal=7'
  }
  const edges={
    [entry]:['src/rules/index.ts','src/terms.ts'],
    'src/rules/index.ts':['src/terms.ts','src/rules/inactive.ts']
  }
  const {paths,text}=collect(files,edges)
  assert.deepEqual(paths,['src/terms.ts'])
  assert.match(text,/amount as tariff/)
  assert.match(text,/price: 4/)
  assert.match(text,/Each extra item costs four/)
  assert.doesNotMatch(text,/Unused|Large|internal/)
})

test('incomplete, forbidden, ambiguous and cyclic dependencies add no evidence',()=>{
  const files=Object.assign(Object.create({'inherited.ts':'Bad'}),{
    [entry]:"import {cost} from './rates'\nimport {a} from './a'",
    'src/rates.ts':"export {cost} from './fees'",
    'src/fees.ts':'export const cost=1',
    'src/fees.js':'export const cost=2',
    'src/a.ts':"export {a} from './b'",
    'src/b.ts':"export {a} from './a'",
    'credentials.json':'Bad','../escape.ts':'Bad','notes.txt':'Bad','unlinked.js':'Bad'
  })
  const edges={
    [entry]:['credentials.json','../escape.ts','missing.ts','inherited.ts','src/rates.ts','src/a.ts'],
    'src/rates.ts':['src/fees.js','src/fees.ts'],
    'src/a.ts':['src/b.ts'],'src/b.ts':['src/a.ts']
  }
  assert.equal(collect(files,edges).text,'')
  assert.equal(collect(files,{[entry]:['notes.txt']}).text,'')
  assert.equal(collect(files,{}).text,'')
})

test('read-only evidence obeys per-file, count and UTF-8 byte caps',()=>{
  const files={[entry]:'', 'big.json':JSON.stringify('🌲'.repeat(400))}
  const keys=['a','b','c','d','e'].map(name=>name+'.json')
  const edges={[entry]:['big.json',...keys]}
  for(const key of keys)files[key]=JSON.stringify({name:'座'})
  const result=collect(files,edges)
  assert.deepEqual(result.paths,keys.slice(0,4))
  const bytes=Buffer.byteLength(result.text)
  assert.equal(collect(files,edges,bytes-1).paths.length,3)
  for(const key of keys)files[key]=JSON.stringify('🌲'.repeat(250))
  assert.deepEqual(collect(files,edges).paths,keys.slice(0,2))
})
