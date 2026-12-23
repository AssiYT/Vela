import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
import {cleanPicked} from '../ui/picker.js'
import {Workspace} from '../server/workspace.mjs'
import {locate} from '../server/locate.mjs'

function project(files,reads=[]) {
  return {
    list:()=>Object.keys(files),
    read(path) {
      reads.push(path)
      if (!Object.hasOwn(files,path)) throw Error('unavailable')
      return files[path]
    }
  }
}

test('finds the Still start button and its own rules, skipping descendant icons',()=>{
  const w=new Workspace(fileURLToPath(new URL('../starter',import.meta.url)))
  const pick=cleanPicked({selector:'button#toggle',text:'Start',container:'controls'})
  const result=locate(w,pick)
  assert.equal(result[0].path,'index.html')
  assert.match(result[0].excerpt,/^<button id="toggle"/)
  assert.match(result[1].excerpt,/^#toggle \{/)
  assert.ok(!result.some(r=>r.excerpt.includes('#toggle svg')))
  for (const {path,line,excerpt} of result) {
    assert.ok(w.read(path).split('\n')[line-1].includes(excerpt.split(' ')[0]))
  }
  const tab=locate(w,cleanPicked({selector:'button',text:'Short break'}))
  assert.match(tab[0].excerpt,/Short break/)
  assert.match(tab[1].excerpt,/nav button/)
  assert.ok(!tab.some(r=>r.excerpt.includes('aria-pressed=true')))
})

test('disambiguates repeated labels with a parent, then follows data attributes into inline CSS',()=>{
  const w=project({'index.html':[
    '<!-- <button id="misleading">Save</button> -->',
    '<section class="footer"><button data-action="ignore">Save</button></section>',
    '<section class="editor selected">',
    '  <button data-action="commit"><span>Save</span></button>',
    '</section>',
    '<style>',
    '  [data-action="ignore"] { color: red }',
    '  [data-action="commit"] { color: green }',
    '</style>'
  ].join('\r\n')})
  const hits=locate(w,{selector:'button',text:'Save',container:'editor selected'})
  assert.deepEqual(hits.map(h=>h.line),[4,8])
  assert.match(hits[0].reason,/container/)
  assert.match(hits[1].reason,/attribute/)
})

test('matches multiline React markup, literal props, placeholders, and scoped CSS modules',()=>{
  const w=project({
    'src/Search.tsx':[
      'export const Search = () => <div>',
      '  <input',
      '    onChange={e => setQuery(e.target.value)}',
      '    className={styles.query}',
      '    placeholder={"Find products"} />',
      '  <Button aria-label="Clear search" />',
      '</div>'
    ].join('\n'),
    'src/Search.module.css':'/* .query { display:none } */\n.queryBox {}\n.query { width: 240px; }'
  })
  const result=locate(w,{selector:'input._query_ae18f_1',text:'Find products',size:'240 × 36'})
  assert.deepEqual(result.map(h=>[h.path,h.line]),[['src/Search.tsx',2],['src/Search.module.css',3]])
  assert.match(result[1].reason,/size/)
  assert.equal(locate(w,{selector:'button',text:'Clear search'})[0].line,6)
})

test('prefers exact classes and matching dimensions, avoids substring matches, deduplicates and caps results',()=>{
  const w=project({
    'src/Card.jsx':'<div className="card-title" />\n<div className="card primary">Tea &amp; coffee</div>',
    'style.css':[
      '.card-title { width: 72px }',
      '.card { width: 10px }',
      '.card.primary { width: 10px }',
      '.card.primary { width: 72px } .primary { height: 24px }',
      '.card:hover { color: red }',
      '.card { font-weight: bold }'
    ].join('\n')
  })
  const pick={selector:'div.card.primary',text:'Tea & coffee',size:'72 × 24'}
  const hits=locate(w,pick)
  assert.equal(hits.length,4)
  assert.equal(hits[0].line,2)
  assert.equal(hits[1].line,4)
  assert.equal(new Set(hits.map(h=>h.path+':'+h.line)).size,4)
  assert.ok(!hits.some(h=>h.excerpt.includes('card-title')))
  assert.deepEqual(locate(w,pick),hits)
})

test('ignores malformed picks, unrelated text, bare generic tags and protected files',()=>{
  const reads=[]
  const w=project({'index.html':'<button id="other">Close</button>', 'notes.md':'#start', 'private/App.jsx':'<button id="start" />'},reads)
  for (const picked of [null,{}, {selector:[]},{selector:'button'},{selector:'button[.*]'}, {selector:'button#'}]) {
    assert.deepEqual(locate(w,picked),[])
  }
  assert.equal(reads.length,0)
  assert.deepEqual(locate(w,{selector:'button#start',text:'Close'}),[])
  assert.deepEqual(reads,['index.html'])
  const hostile=cleanPicked({selector:'button#start',text:'(a+)+$\n../../private/App.jsx'})
  assert.deepEqual(locate(w,hostile,['../bad.html','C:/temp/file.css','src/missing.jsx','index.html']),[])
  assert.deepEqual(reads.slice(1).sort(),['index.html','src/missing.jsx'])
})

test('limits actual reads and accepts approved paths beyond the ordinary project list',()=>{
  const paths=Array.from({length:2000},(_,i)=>'src/Widget'+i+'.tsx')
  const reads=[]
  const w=project({'deep/View.tsx':'<p id="status">Ready</p>'},reads)
  w.list=()=>assert.fail('cached list supplied')
  const result=locate(w,{selector:'p#status'},['deep/View.tsx',...paths])
  assert.equal(result[0].path,'deep/View.tsx')
  assert.ok(reads.length<=24)
  let count=0
  const large=' '.repeat(512*1024)
  w.read=()=>{ count++; return large }
  assert.deepEqual(locate(w,{selector:'p#status'},paths),[])
  assert.equal(count,2)
})

test('reads the current staged source on every pick without applying it',()=>{
  const w=new Workspace(fileURLToPath(new URL('../starter',import.meta.url)))
  const pick={selector:'button#staged',text:'Demo'}
  assert.deepEqual(locate(w,pick),[])
  w.stage('src/Staged.tsx','\n\n<button id="staged">Demo</button>',true)
  const hit=locate(w,pick)[0]
  assert.equal(hit.path,'src/Staged.tsx')
  assert.equal(hit.line,3)
  w.discard()
  assert.deepEqual(locate(w,pick),[])
})

test('handles escaped utility classes, a text-only heading and literal selector punctuation',()=>{
  const w=project({
    'index.html':'<h1>Планы</h1>\n<button class="sm:p-2">A + B?</button>',
    'app.css':'h1 { margin: 0 }\n.sm\\:p-2:hover { padding: 2px }'
  })
  const heading=locate(w,{selector:'h1',text:'Планы'})
  assert.deepEqual(heading.map(r=>r.reason),['label','CSS tag'])
  const button=locate(w,{selector:'button.sm:p-2',text:'A + B?'})
  assert.deepEqual(button.map(r=>r.line),[2,2])
})

test('collapses repeated rules on one generated line and skips malformed tags',()=>{
  const w=project({
    'src/App.tsx':'<style '.repeat(4000),
    'app.css':'.btn{color:red;}'.repeat(10000)
  })
  const hits=locate(w,{selector:'button.btn',text:'Save'})
  assert.equal(hits.length,1)
  assert.equal(hits[0].line,1)
  assert.ok(hits[0].excerpt.length<=170)
})
