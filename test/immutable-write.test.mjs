import test from 'node:test'
import assert from 'node:assert/strict'
import {check} from '../server/checks.mjs'

const inspect=(after,before=null,path='src/state.js')=>check({
  changes:()=>[{path,before,after}], list:()=>[path],
  read:()=>{throw Error('No external file should be read')}
})

test('new assignments to immutable names are actionable compiler diagnostics',async()=>{
  for(const [path,code] of [
    ['state.js','const remaining=[]\nremaining=remaining.filter(Boolean)'],
    ['state.ts','const count:number=0\ncount++'],
    ['state.jsx','const el=<div/>\nel=<span/>'],
    ['state.mjs','const {name}=user\nname=name.trim()'],
    ['state.tsx','const list: string[]=[]\nlist=[]'],
    ['state.cjs','const x=1\nx+=2'],
    ['state.js','const n=0\nfor(n of numbers) {}']
  ]){
    const r=await inspect(code,null,path)
    assert.equal(r.ok,false,r.detail)
    assert.match(r.detail,/:2:\d+ .*constant\. Use let/)
    assert.equal(r.unchecked,0)
  }
  const i=await inspect('import {count} from "lib"\ncount=2')
  assert.equal(i.ok,false)
  assert.match(i.detail,/is an import\. Use local state/)
  const page=await inspect('<main>Hi</main>\n<script>const i=0\ni++</script>',null,'index.html')
  assert.equal(page.ok,false)
  assert.match(page.detail,/index\.html:3:1 /)
})

test('prior code is compared only on a binding warning and repeated writes are counted',async()=>{
  const existing='const x=1\nx=2'
  const old=await inspect('// shifted lines\n'+existing,existing)
  assert.equal(old.ok,true,old.detail)
  assert.equal(old.warnings,0)
  const more=await inspect(existing+'\nx++',existing)
  assert.equal(more.ok,false)
  assert.match(more.detail,/state\.js:3:1 /)
  assert.equal((await inspect(existing,'let x=1\nx=2')).ok,false)
  assert.equal((await inspect('const ok=1',existing)).ok,true)
})

test('valid mutations, shadowing and text stay out of the diagnostics',async()=>{
  for(const code of ['const a=[];a.push(1)','const x={};x.a=2','let n=1;n++',
    'const n=1;function f(n){n+=1;return n}','const n=1;{ let n=0; n++ }',
    'const n=0; const comment="n=1"; // n++','const n=1; const ref={n};ref.n++']){
    const r=await inspect(code)
    assert.equal(r.ok,true,r.detail)
    assert.equal(r.warnings,0)
  }
})

test('conditional writes, test examples and uncertain baselines stay advisory',async()=>{
  for(const args of [
    ['const n=1;n ||= 2'],['const n=true;n ??= false'],['const n=false;n &&= true'],
    ['const n=1;try{n=2}catch{}'],['const n=1;if(false)n++'],
    ['const n=1;n++',null,'src/negative.test.ts'],['const n=1;n++','const ???'],
    ['<script>const n=1;n++</script>','<p>old</p>','index.html']
  ]){
    const r=await inspect(...args)
    assert.equal(r.ok,true,r.detail)
    assert.equal(r.warnings,1,r.detail)
  }
})

