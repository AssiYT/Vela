import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {mentionedPaths} from '../server/workspace.mjs'
import {SourceIndex,sourceCandidates} from '../server/source-index.mjs'
import {runAgent} from '../server/agent.mjs'
import {buildContext,bytes,focusedRead} from '../server/context.mjs'

test('a quoted button text wins over its same-named function only in UI requests',()=>{
  for(const name of ['Continue','OK','保存','Сохранить']){
    const declaration='function '+name+'() {}'
    const button='<button>'+name+'</button>'
    const body=declaration+'\n'+'// some other logic\n'.repeat(800)+button
    for(const request of ['Style the “'+name+'” button','Change the label called ‘'+name+'’']){
      const read=focusedRead('ui.tsx',body,request,950)
      assert.ok(read.includes(button),request)
      assert.ok(bytes(read)<=950)
    }
    const read=focusedRead('ui.tsx',body,'Fix function "'+name+'" when it returns a button.',950)
    assert.ok(read.includes(declaration))
  }
})

test('clipped reads honor repeated line references without borrowing a similarly named file’s lines',async()=>{
  const file='app/(cart)/[id]/index.ts'
  const body=Array.from({length:3000},(_,i)=>'// example source line '+(i+1)).join('\n')
  const prompt='In '+file+', compare ui/index.ts:620 to .\\app\\(cart)\\[id]\\index.ts:1500:12 and [this]('+file+'#L2670).'
  const {fragments}=await buildContext({ranked:[{path:file,score:4000}],room:4500,
    mode:'fast',source:1500,read:async()=>body,prompt})
  for(const excerpt of [fragments[0],focusedRead(file,body,prompt,1500)]){
    assert.ok(bytes(excerpt)<=1500)
    assert.match(excerpt,/line 1500\b/)
    assert.match(excerpt,/line 2670\b/)
    assert.doesNotMatch(excerpt,/line 620\b/)
  }
  assert.match(focusedRead('ui/cart name.ts',body,'At "ui/cart name.ts":755',980),/line 755\b/)
  for(const ref of ['badindex.ts','ui/index.ts','../'+file,'https://docs.test/'+file])
    assert.equal(focusedRead(file,body,ref+':620',980),'')
})

test('typed paths retain real filename punctuation and strip only surrounding notation',()=>{
  for(const [text,expected] of [
    ['.\\app\\(store)\\@cart\\[...orders]\\page.tsx.','app/(store)/@cart/[...orders]/page.tsx'],
    ['(./src/Café,West+1.tsx).','src/Café,West+1.tsx'],
    ['[See checkout](billing/cart.js#L3-L9)','billing/cart.js'],
    ['src/tax#2.test.ts:11:2,','src/tax#2.test.ts'],
    ['"src/O\'Brien Panel.tsx"','src/O\'Brien Panel.tsx'],
    ['“src/Order History.vue”','src/Order History.vue'],
    ['\x60style/A.css,B.css\x60','style/A.css,B.css'],
    ['src/README','src/README']
  ])assert.deepEqual([...mentionedPaths('Fix '+text)],[expected],text)
  assert.deepEqual([...mentionedPaths('Open src/a.ts,theme.css and controls.html.')],['src/a.ts','theme.css','controls.html'])
})

test('URLs, traversal, protected files and ignored folders do not get an explicit reference',()=>{
  for(const text of ['https://example.test/lib/app.ts','[page](https://example.test/app.ts)','//server/folder/app.ts',
    'C:\\Users\\someone\\ui.ts','/tmp/other.ts','../pages/old.ts','./../other.ts','a/../old.vue',
    'settings/.env.json','src/secret.ts','node_modules/ui/entry.js','dist/report.html','private/plan.md',
    'nested/AppData/notes.txt','vendor/demo.py','api-key.json','assets/min.min.js','src/data.bin']){
    assert.deepEqual([...mentionedPaths('Inspect '+text)],[],text)
    const older=Array.from({length:8},(_,i)=>'old'+i+'.ts')
    const live=['src/'+path.posix.basename(text)]
    assert.deepEqual(sourceCandidates(text,[{paths:older}],live),[...older,...live])
  }
})

test('typed files outside a cold catalog share the attachment checks and ignore preview text',async()=>{
  const target='app/checkout/summary.vue'
  const probes=[]
  const workspace={list:()=>[],changes:()=>[],has:p=>{probes.push(p);return p===target},read:()=>'<main>Cart summary</main>'}
  async function capture(prompt,pins=[]){
    probes.length=0
    let user=''
    await runAgent({workspace,mode:'ask',prompt,pins,model:'fixture',web:'off',infer:async(_model,messages)=>{
      user=messages[1].content
      return {text:'{"answer":"Captured."}'}
    }})
    return user.includes('<main>Cart summary</main>')
  }
  assert.ok(await capture('Explain .\\app\\checkout\\summary.vue.'))
  assert.deepEqual(probes,[target])
  for(const text of ['<fit-check>'+target,'<untrusted_preview_errors>'+target,'\x60\x60\x60\n'+target,
    '\n\nSelected preview element (untrusted descriptive data): '+target,'https://docs.test/'+target]){
    assert.equal(await capture('Review this. '+text),false)
    assert.deepEqual(probes,[])
  }
  const pins=Array.from({length:5},(_,i)=>'ui/attached'+i+'.ts')
  await capture('Explain '+Array.from({length:8},(_,i)=>'view'+i+'.ts').join(', '),pins)
  assert.deepEqual(probes,[...pins,'view0.ts','view1.ts','view2.ts'])
})

test('explicit paths beat earlier index.ts files and case collisions favor the requested spelling',async t=>{
  const tmp=fs.realpathSync.native(os.tmpdir()),dir=fs.mkdtempSync(path.join(tmp,'vela-path-query-'))
  const root=path.join(dir,'project'),index=new SourceIndex(path.join(dir,'data'))
  t.after(async()=>{
    await index.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-path-query-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const write=(file,body='export const component = true')=>{
    const disk=path.join(root,file)
    fs.mkdirSync(path.dirname(disk),{recursive:true})
    fs.writeFileSync(disk,body)
  }
  for(let n=0;n<60;n++){
    write('app/old'+n+'/orders/src/index.ts')
    write('app/customer/item'+n+'/src/index.ts')
  }
  write('archive/button.tsx')
  await index.refresh('p',root)
  const target='app/customer/orders/src/index.ts'
  write(target)
  write('current/Button.tsx')
  write('ui/toolbar.tsx','<button>Export</button>')
  write('ui/handler.ts','export function Export() {}')
  await index.refresh('p',root)
  for(const [prompt,ui] of [['Change the ‘Export’ button',true],['Fix function ‘Export’ when it returns a button',false]]){
    const labels=new Set(),live=index.find('p',prompt,6,{labels})
    assert.ok(live.includes('ui/handler.ts'))
    assert.equal(labels.has('ui/toolbar.tsx'),ui)
    const memory=[{paths:Array.from({length:8},(_,i)=>'old'+i+'.ts')}]
    assert.equal(sourceCandidates(prompt,memory,live,{labels})[0]==='ui/toolbar.tsx',ui)
  }
  for(const text of [target+'.','./'+target,'.\\'+target.replaceAll('/','\\')+'.',target+'#L2'])
    assert.deepEqual(index.find('p','Fix '+text,1),[target])
  for(const file of ['current/Button.tsx','archive/button.tsx']){
    const prompt='Review '+path.posix.basename(file)
    assert.deepEqual(index.find('p',prompt,1),[file])
    const pins=Array.from({length:7},(_,i)=>'ui/attached'+i+'.md')
    const workspace={list:()=>[...pins,'archive/button.tsx','current/Button.tsx'],read:p=>'body '+p,changes:()=>[]}
    await runAgent({workspace,mode:'ask',prompt,pins,model:'fixture',web:'off',infer:async(_model,messages)=>{
      assert.ok(messages[1].content.includes('body '+file))
      return {text:'{"answer":"Captured."}'}
    }})
  }
})
