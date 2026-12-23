import {exactEdit} from '../server/exact-edit.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('mixed line-ending aliases are ambiguous, including overlapping matches',()=>{
 for(const find of ['one\ntwo','one\r\ntwo'])
   assert.deepEqual(exactEdit('one\ntwo\r\none\r\ntwo',find,'red'),{error:'multiple matches'})
 assert.equal(exactEdit('a\r\na\na','a\na','b').error,'multiple matches')
 assert.equal(exactEdit('A\r\nB\nC','x\ny','').error,'no match')
})
test('new lines follow the edited line, and mixed multiline edits keep the original sequence',()=>{
 for(const [src,find,put,out] of [
  ['a\r\nb\nc','b','B\nB','a\r\nB\nB\nc'],
  ['a\nb\r\nc','b','B\nB','a\nB\r\nB\r\nc'],
  ['a\nb\r\nc','c','C\nD','a\nb\r\nC\r\nD'],
  ['a\r\nb\nc','a\nb\r\nc','A\nB\nC\nD','A\r\nB\nC\nD'],
  ['a\r\nb\nc','\nb\n','!','a!c'],
  ['a\nb\r\nc','\nb\n','\nB\n','a\nB\r\nc'],
  ['a\r\nb\nc','a\nb','x','x\nc'],
  ['a\r\nb\nc','b\nc','B\r\nC','a\r\nB\nC'],
  ['a\r\nb\r\nc','b\nc','B\nC','a\r\nB\r\nC'],
  ['a\nb\nc','b\r\nc','B\r\nC','a\nB\nC'],
  ['a\r\nb\nc','b','$&$1','a\r\n$&$1\nc']
 ]) assert.equal(exactEdit(src,find,put).content,out)
})
test('exhaustive mixed span mapping, both styles of search text, all insertion and deletion boundaries',()=>{
 const letters=['a','b','Ä','北','x','y','z']
 for(let mask=0;mask<64;mask++){
   const units=letters.flatMap((s,i)=>i===6?[s]:[s,(mask>>i)&1?'\r\n':'\n'])
   const source=units.join(''),logical=units.map(s=>s==='\r\n'?'\n':s).join('')
   for(let i=0;i<units.length;i++)for(let j=i+1;j<=units.length;j++){
    const needle=logical.slice(i,j)
    for(const search of [needle,needle.replaceAll('\n','\r\n')]){
      if(logical.indexOf(needle)!==logical.lastIndexOf(needle)){
         assert.equal(exactEdit(source,search,'').error,'multiple matches');continue
      }
      for(const token of ['','🐋','##']){
       const expected=units.slice(0,i).join('')+token+units.slice(j).join('')
       assert.equal(exactEdit(source,search,token).content,expected)
      }
      assert.equal(exactEdit(source,search,search).content,source)
    }
   }
 }
})

