import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {fileURLToPath} from 'node:url'
import {buildSync} from 'esbuild'
import {scanLayout,fitResult,fitReport,controlHints} from '../ui/fit.js'

function fixture() {
  const nodes=[]
  const root={clientWidth:320,scrollWidth:320,style:{}}
  const body={getElementsByTagName:()=>nodes,style:{}}
  const doc={documentElement:root,body}
  const view={getComputedStyle:(el,pseudo)=>pseudo ? {content:el.pseudo || 'none'} : el.style}
  function add(tag,{id='action',w=48,h=32,parent=body,text='',attrs={},css={},disabled=false,
    hidden=false,childName=false,wrapped=false,pseudo,props={}}={}){
    const node={
      localName:tag,id,parentElement:parent,classList:[],pseudo,
      getAttribute:name=>attrs[name],hasAttribute:name=>Object.hasOwn(attrs,name),
      get value(){throw Error('Control value must not be accessed')},
      querySelector:()=>childName?{}:null,
      matches:query=>query===':disabled,[aria-disabled="true"]' ? disabled :
        query.includes('[hidden]') ? hidden : query==='[role="button"]' && attrs.role==='button',
      getBoundingClientRect:()=>({left:8,right:8+w,width:w,height:h}),
      style:{color:'rgb(0, 0, 0)',backgroundColor:'rgba(0, 0, 0, 0)',backgroundImage:'none',
        boxShadow:'none',textShadow:'none',opacity:'1',...css},
      textContent:text,childElementCount:0,childNodes:text?[{nodeType:3,nodeValue:text}]:[],
      labels:wrapped?[{}]:[],clientWidth:w,clientHeight:h,scrollWidth:w,scrollHeight:h,...props
    }
    nodes.push(node)
    return node
  }
  return {doc,view,add,scan:()=>scanLayout(doc,view)}
}

test('samples a missing name without copying visible text or form contents',()=>{
  const {add,scan}=fixture()
  add('button',{attrs:{'aria-label':'private aria label'}})
  add('button',{attrs:{'aria-labelledby':'outside'}})
  add('button',{text:'screen-reader-only text'})
  add('button',{childName:true})
  add('button',{attrs:{title:'private title'}})
  add('button',{pseudo:'"Menu"'})
  add('input',{wrapped:true})
  add('textarea',{attrs:{placeholder:'private placeholder'}})
  add('input',{props:{type:'submit'}})
  add('button',{disabled:true})
  add('button',{parent:add('div',{hidden:true})})
  add('button',{id:'share'})
  add('button',{id:'second'})
  assert.deepEqual(scan(),{partial:false,issues:[],checks:[{selector:'#share',kind:'name'}]})
})

test('interactive links, text fields and selects can lack names even when they have values',()=>{
  for (const [tag,attrs,text] of [['a',{href:'/'},''],['input',{},''],['select',{},'First option'],
    ['textarea',{},'a private entry'],['div',{role:'button'},'']]) {
    const {add,scan}=fixture()
    add('a')
    add(tag,{id:'unlabeled',attrs,text})
    assert.deepEqual(scan().checks,[{selector:'#unlabeled',kind:'name'}])
  }
})

test('limits size suggestions to small button boxes without known hit-area extensions',()=>{
  const {add,scan}=fixture()
  const tiny={w:14,h:14,text:'+'}
  add('a',{...tiny,attrs:{href:'/'}})
  add('button',{...tiny,wrapped:true})
  add('button',{...tiny,pseudo:'""'})
  add('button',{...tiny,props:{scrollWidth:28}})
  add('button',{...tiny,css:{pointerEvents:'none'}})
  add('button',{...tiny,w:20})
  add('button',{...tiny,h:20})
  assert.equal(scan().checks,undefined)
  add('button',{...tiny,id:'tiny',w:16})
  assert.deepEqual(scan().checks,[{selector:'#tiny',kind:'small',w:16,h:14}])
})

test('very faint text on its own solid background is reported, complex or uncertain surfaces are skipped',()=>{
  const {add,scan}=fixture()
  const ink={color:'rgb(200, 200, 200)',backgroundColor:'rgb(255, 255, 255)'}
  for (const extra of [{backgroundColor:'transparent'},{color:'rgba(200, 200, 200, .8)'},
    {color:'rgb(0, 0, 0)'},{opacity:'.7'},{filter:'blur(1px)'},{mixBlendMode:'difference'},
    {backgroundImage:'linear-gradient(black,white)'},{textShadow:'black 1px 1px'},
    {boxShadow:'inset 0 0 10px black'},{webkitTextStrokeWidth:'1px'},{webkitTextFillColor:'rgb(1, 2, 3)'}]) {
    add('p',{text:'Body',css:{...ink,...extra}})
  }
  add('p',{text:'Pseudo-element',css:ink,pseudo:'""'})
  add('p',{text:'Layered',css:ink,parent:add('div',{css:{opacity:'0.3'}})})
  add('p',{text:'Container',css:ink,props:{childElementCount:1}})
  assert.equal(scan().checks,undefined)
  add('p',{id:'hint',text:'Sensitive details',css:ink})
  assert.deepEqual(scan().checks,[{selector:'#hint',kind:'faint',tenths:17}])
})

test('only bounded findings survive the frame boundary and repeated hints collapse across widths',()=>{
  const source={}
  const validate=(checks,width=320)=>{
    const size={width,height:640}
    return fitResult({source,origin:'null',data:{token:'run',...size,issues:[],partial:false,checks}},source,'run',size)
  }
  const name={selector:'#share',kind:'name',privateValue:'ignore'}
  const small={selector:'.',kind:'small',w:13,h:17}
  const faint={selector:'p.tip',kind:'faint',tenths:16}
  for (const item of [small,{...name,selector:'</fit-check>'},{...name,kind:'constructor'},
    {...small,selector:'button',h:500},{...faint,tenths:NaN},{...faint,tenths:26}]){
    assert.equal(validate([item]),undefined)
  }
  assert.equal(validate([name,name]),undefined)
  assert.equal(validate('text'),undefined)
  const first=validate([name,{...small,selector:'button'},faint])
  const other=validate([name],390)
  assert.equal(first.state,'issue')
  assert.equal(JSON.stringify(first).includes('ignore'),false)
  const hints=controlHints([first,other])
  assert.equal(hints.length,3)
  assert.deepEqual(hints[0].widths,[320,390])
  const report=fitReport([first,other])
  assert.equal(report.match(/#share/g).length,1)
  assert.match(report,/13×17 px/)
  assert.match(report,/1\.6:1/)
  assert.doesNotMatch(report,/ignore/)
  assert.ok(report.endsWith('</fit-check>'))
})

test('the serialized minified scan keeps usability examples separate from layout findings',async()=>{
  const build=buildSync({entryPoints:[fileURLToPath(new URL('../ui/fit.js',import.meta.url))],
    format:'esm',bundle:true,target:'es2022',write:false,minify:true})
  const mod=await import('data:text/javascript;base64,'+Buffer.from(build.outputFiles[0].contents).toString('base64'))
  const {doc,view,add}=fixture()
  add('div',{id:'wide',w:352})
  add('button',{id:'icon',w:17,h:18})
  const result=runInNewContext('('+mod.scanLayout.toString()+')(doc,view)',{doc,view})
  assert.deepEqual(JSON.parse(JSON.stringify(result)),{issues:[{selector:'#wide',kind:'right',px:40}],
    checks:[{selector:'#icon',kind:'name'},{selector:'#icon',kind:'small',w:17,h:18}],partial:false})
})
