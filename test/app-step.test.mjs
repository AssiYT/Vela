import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {appStep} from '../bench/app-step.mjs'

// Avoid sharing any helper with the serialized benchmark. Only DOM-shaped
// fixtures and Event are available in this context.
function page() {
  const all=[]
  class Control {
    get value(){return this.raw}
    set value(v){this.raw=this.type==='number' && !Number.isFinite(Number(v))?'':v}
    get textContent(){return this.childNodes.map(n=>n.nodeValue??n.textContent).join('')}
    getAttribute(key){return this.attrs[key]??null}
    getBoundingClientRect(){return {width:this.width??100,height:28}}
    checkVisibility(){return !this.unrendered}
    matches(query){
      if(query===':disabled')return this.disabled||this.disabledAncestor
      return query.split(',').some(q=>{
        const [tag,attr]=q.replace(']','').split('[')
        const [k,v]=(attr||'').split('=')
        return (!tag||tag===this.localName) && (!k || (k==='type'?this.type===v:this.attrs[k]===v))
      })
    }
    closest(query){
      if(query==='[hidden]' && this.hidden)return this
      if(query==='optgroup[disabled]'&&this.localName==='optgroup'&&this.disabled)return this
      return this.parentElement?.closest(query)
    }
    dispatchEvent(e){this.events.push([e.type,e.bubbles])}
    click(){this.clicks++;if(this.type==='checkbox')this.checked=!this.checked}
  }
  function node(localName, label='', props={},parentElement=null) {
    const el=Object.assign(new Control(),{localName,nodeType:1,parentElement,childNodes:[],attrs:{},
      style:{display:localName==='span'?'inline':'block'},events:[],clicks:0},props)
    if(label)el.childNodes.push({nodeType:3,nodeValue:label})
    parentElement?.childNodes.push(el)
    all.push(el)
    return el
  }
  const body=node('body')
  const document={body,querySelectorAll:s=>all.filter(n=>n.matches(s)),getElementById:id=>all.find(n=>n.id===id)}
  const action=runInNewContext('('+appStep.toString()+')',{document,getComputedStyle:el=>el.style,Event})
  const step=(op,subject,value)=>structuredClone(action({op,name:subject,text:subject,value}))
  const strict=(op,subject,expectCheckboxLabel=false)=>structuredClone(action({op,name:subject,text:subject},true,expectCheckboxLabel))
  const add=(tag,label,props,parent=body)=>node(tag,label,props,parent)
  return {add,step,strict}
}

test('a whitespace mismatch remains a failure with a precise, fixed hint',()=>{
  const {add,strict}=page()
  add('button','Only me')
  add('output','Order: A B B')
  assert.equal(strict('visible','Order: ABB').reason,'text-spacing')
  assert.equal(strict('visible','Order: ABC').reason,'not-visible')
  assert.equal(strict('visible','Onlyme').reason,'not-visible')
  assert.equal(strict('visible','Order: A B B').ok,true)
  assert.equal(strict('absent','Order: ABB').ok,true)
})

test('strict wording matches complete words and numbers without changing the public substring checks',()=>{
  for(const [actual,expected] of [
    ['Score 10','Score 1'],['11 items','1 item'],['Unpaid','Paid'],['Unlocked','Lock'],
    ['ÀParis','Paris'],['e\u0301','e'],['名字','名'],['A1','1'],['-7','7'],
    ['$2.59','$2.5'],['$2.50','$2'],['2,50','50'],['2.50','50']
  ]) {
    const {add,step,strict}=page()
    add('output',actual)
    assert.equal(step('visible',expected).ok,true,actual)
    assert.equal(strict('visible',expected).reason,'not-visible',actual)
    assert.equal(strict('absent',expected).ok,true,actual)
    assert.equal(strict('visible',actual).ok,true,actual)
  }
  for(const label of ['Total $2.50','A+B (2)','Café','3.14','A [1]','Résultat.','a^b|c']){
    const {add,strict}=page()
    add('output','Status: '+label+'!')
    assert.equal(strict('visible',label).ok,true,label)
  }
})

test('strict assertions need independent status text beyond command labels and choices',()=>{
  for(const [tag,attrs] of [['button',{}],['a',{href:'#'}],['summary',{}],['div',{role:'tab'}]]) {
    const {add,step,strict}=page()
    const control=add(tag,'Mark ',{attrs})
    add('span','paid',{},control)
    assert.equal(step('visible','Paid').ok,true)
    assert.deepEqual(strict('visible','Paid'),{ok:false,reason:'control-only'})
    assert.equal(strict('absent','Paid').reason,'still-visible')
    add('output','Paid')
    assert.equal(strict('visible','Paid').ok,true)
  }
  const {add,strict}=page()
  const menu=add('select')
  menu.selectedOptions=[add('option','Blue',{label:'Blue'},menu)]
  assert.equal(strict('visible','Blue').reason,'control-only')
  add('label','Shade')
  assert.equal(strict('visible','Shade').ok,true)
})

test('body assertions join inline text and skip hidden subtrees, scripts and options',()=>{
  const {add,step}=page()
  const p=add('p','Total  $')
  add('span','2.50',{},p)
  for(const style of [{display:'none'},{opacity:'0'},{visibility:'hidden'},{contentVisibility:'hidden'}]){
    add('span','private',{},add('section','',{style}))
  }
  add('p','private',{hidden:true})
  add('p','private',{attrs:{'aria-hidden':'true'}})
  add('option','private',{},add('select'))
  for(const tag of ['template','script','style','textarea'])add(tag,'private')
  assert.equal(step('visible','  TOTAL\n$2.50 ').ok,true)
  assert.equal(step('absent','2.5').reason,'still-visible')
  assert.equal(step('absent','PRIVATE').ok,true)
  assert.equal(step('visible','private').reason,'not-visible')
  assert.equal(step('absent','  ').reason,'invalid-step')
})

test('click matches exact visible or accessible names once and refuses ambiguous matches',()=>{
  const {add,step}=page()
  const target=add('button','  Cancel\n  Mina  ',{attrs:{'aria-label':'Remove Mina'}})
  add('button','Cancel Mina',{width:0})
  add('button','Cancel Mina',{unrendered:true})
  add('button','Cancel Mina',{},add('div','',{hidden:true}))
  assert.equal(step('click','cancel').reason,'not-found')
  assert.equal(step('click','CANCEL mina').ok,true)
  assert.equal(target.clicks,1)
  assert.equal(step('click','remove mina').ok,true)
  add('button','Cancel Mina')
  assert.equal(step('click','cancel mina').reason,'ambiguous')
  assert.equal(target.clicks,2)
})

test('a read-only preview can show live output, while editable fields cannot prove success',()=>{
  const {add,step,strict}=page()
  const result=add('textarea','initial',{readOnly:true,raw:'Nothing saved'})
  add('textarea','',{raw:'Typed by the test'})
  add('input','',{readOnly:true,raw:'Not evidence',type:'password'})
  assert.ok(strict('visible','Nothing saved').ok)
  result.raw='Saved draft'
  assert.ok(step('visible','Saved draft').ok)
  for(const s of ['Nothing saved','initial','Typed by the test','Not evidence'])assert.ok(strict('absent',s).ok)
})

test('fill bypasses instance value trackers and dispatches input then change without trimming',()=>{
  const {add,step}=page()
  const label=add('label','Guest name')
  const entry=add('input','',{type:'text',raw:'old',labels:[label]},label)
  Object.defineProperty(entry,'value',{get(){return this.raw},set(){throw Error('wrong setter')}})
  assert.equal(step('fill','guest  name','  RaE  ').ok,true)
  assert.equal(entry.value,'  RaE  ')
  assert.deepEqual(entry.events,[['input',true],['change',true]])
  add('span','Copies',{id:'title',hidden:true})
  const copies=add('input','',{type:'number',attrs:{'aria-labelledby':'title'}})
  assert.equal(step('fill','Copies',3).ok,true)
  assert.equal(copies.value,'3')
  assert.equal(step('fill','Copies','abc').reason,'value-rejected')
  assert.equal(copies.events.length,2)
})

test('choose matches displayed option labels and rejects hidden, disabled and duplicate options',()=>{
  const {add,step}=page()
  const label=add('label','Finish')
  const finish=add('select','',{labels:[label],options:[]},label)
  function option(label,value,props={}){
    finish.options.push(add('option',label,{label,value,index:finish.options.length,...props},finish))
  }
  option('Matte','Satin')
  option('Satin','2',{hidden:true})
  option('  satin  ','3')
  option('Bronze','4',{disabled:true})
  finish.selectedOptions=[finish.options[0]]
  assert.equal(step('visible','Matte').ok,true)
  assert.equal(step('absent','Satin').ok,true)
  assert.equal(step('choose','FINISH','Satin').ok,true)
  assert.equal(finish.selectedIndex,2)
  assert.deepEqual(finish.events,[['input',true],['change',true]])
  assert.equal(step('choose','Finish','3').reason,'option-not-found')
  assert.equal(step('choose','Finish','Bronze').reason,'option-disabled')
  option('Satin','5')
  assert.equal(step('choose','Finish','Satin').reason,'ambiguous')
  assert.equal(finish.selectedIndex,2)
  assert.equal(finish.events.length,2)
})

test('native disabled controls including fieldsets cannot be activated and check toggles once',()=>{
  const {add,step}=page()
  const control=add('button','Undo',{disabledAncestor:true})
  assert.equal(step('disabled','Undo').ok,true)
  assert.equal(step('enabled','Undo').reason,'not-enabled')
  assert.equal(step('click','Undo').reason,'disabled')
  assert.equal(control.clicks,0)
  control.disabledAncestor=false
  control.attrs['aria-disabled']='true'
  assert.equal(step('enabled','Undo').ok,true)
  assert.equal(step('disabled','Undo').reason,'not-disabled')
  const rush=add('input','',{type:'checkbox',labels:[add('label','Rush')],checked:false})
  for(const expected of [true,false]){
    assert.equal(step('check','Rush').ok,true)
    assert.equal(rush.checked,expected)
  }
  assert.equal(rush.clicks,2)
})

test('a failed click cannot leak page text and is never retried',()=>{
  const {add,step}=page()
  const broken=add('button','Secret',{click(){this.clicks++;throw Error('private data')}})
  assert.deepEqual(step('click','Secret'),{ok:false,reason:'exception'})
  assert.equal(broken.clicks,1)
  assert.deepEqual(step('constructor','Secret'),{ok:false,reason:'invalid-step'})
})

test('a checkbox caption alone cannot prove its state in strict previews',()=>{
  const {add,step,strict}=page()
  const caption=add('label','Paid')
  caption.control=add('input','',{type:'checkbox',checked:false,labels:[caption]},caption)
  assert.equal(step('visible','Paid').ok,true)
  assert.equal(strict('visible','Paid').reason,'control-only')
  assert.equal(strict('check','Paid').ok,true)
  assert.equal(strict('visible','Paid').reason,'control-only')
  add('output','Paid')
  assert.equal(strict('visible','Paid').ok,true)
})

test('strict previews skip aria-disabled actions and notice cancelled checkbox changes',()=>{
  const {add,strict}=page()
  const submit=add('div','Confirm',{attrs:{role:'button','aria-disabled':'true'}})
  assert.equal(strict('click','Confirm').ok,false)
  assert.equal(submit.clicks,0)
  const box=add('input','',{type:'checkbox',checked:true,attrs:{'aria-label':'Rush'},click(){this.clicks++}})
  assert.equal(strict('check','Rush').reason,'value-rejected')
  assert.equal(box.checked,true)
  assert.equal(box.clicks,1)
})

test('a transparent checkbox needs a unique visible linked caption that actually toggles it',()=>{
  const {add,strict}=page()
  const caption=add('label','Skip breaks')
  const box=caption.control=add('input','',{checked:false,type:'checkbox',labels:[caption],
    style:{opacity:'0',pointerEvents:'none'}},caption)
  assert.equal(strict('check','Skip breaks').reason,'value-rejected')
  assert.equal(box.clicks,0)
  caption.click=()=>{box.checked=!box.checked}
  assert.equal(strict('check','Skip breaks').ok,true)
  assert.ok(box.checked)
  box.hidden=true
  assert.equal(strict('check','Skip breaks').ok,false)
  box.hidden=false
  caption.hidden=true
  assert.equal(strict('check','Skip breaks').ok,false)
  caption.hidden=false
  caption.control=null
  assert.equal(strict('check','Skip breaks').ok,false)
  assert.ok(box.checked)
})

test('a checkbox caption cannot absorb the first word of an adjacent inline result',()=>{
  const {add,strict}=page()
  const label=add('label','Include tax',{style:{display:'inline'}})
  label.control=add('input','',{type:'checkbox',checked:true,labels:[label]},label)
  add('output','Total 110',{style:{display:'inline'}})
  assert.equal(strict('visible','Total 110').ok,true)
  assert.equal(strict('visible','Include tax').reason,'control-only')
})

test('trusted checkbox presence assertions require an exact label on a visible checkbox',()=>{
  const {add,strict}=page()
  const label=add('label','Translation ready')
  const box=label.control=add('input','',{type:'checkbox',checked:false,labels:[label]},label)
  assert.equal(strict('visible','Translation ready',true).ok,true)
  assert.equal(strict('visible','ready',true).reason,'control-only')
  assert.equal(strict('visible','Translation ready').reason,'control-only')
  box.hidden=true
  assert.equal(strict('visible','Translation ready',true).reason,'control-only')
  add('button','Publish')
  assert.equal(strict('visible','Publish',true).reason,'control-only')
})
