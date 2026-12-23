import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {transform} from 'esbuild'
import {setupFrameForms} from '../ui/frame-forms.js'

// Model browser capture, application listeners and the deferred queue separately.
// No native navigation or submission capability exists in this fixture.
function fixture(install=setupFrameForms) {
  const handlers={}, queue=[], events=[], controls=[]
  const root={querySelectorAll:()=>controls}
  function fire(target,type,props={}) {
    const event={target,type,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},...props}
    for (const listener of handlers[type]||[]) listener(event)
    target['on'+type]?.(event)
    return event
  }
  function flush() {
    let remaining=30
    while (queue.length) {
      assert.ok(--remaining,'unexpected recursive activation')
      queue.shift()()
    }
  }
  class Target {
    dispatchEvent(event) {
      events.push({form:this,...event})
      return !fire(this,event.type,event).defaultPrevented
    }
  }
  class Element extends Target {
    hasAttribute(name) {return name==='novalidate'&&!!this.noValidate}
  }
  class Form extends Element {
    isConnected=true
    validations=0
    reportValidity(){this.validations++;this.onvalidate?.();return !this.invalid}
    submit(){assert.fail('native submission')}
  }
  class Control extends Element {
    constructor(form,type,extra) {
      super()
      this.form=form
      this.type=type
      this.clicks=0
      Object.assign(this,extra)
      controls.push(this)
    }
    matches(query) {return query===':disabled' && !!(this.disabled||this.disabledAncestor)}
    closest(){return this}
    click(){this.clicks++;fire(this,'click')}
    getRootNode(){return root}
  }
  class Button extends Control {}
  class Input extends Control {}
  class SubmitEvent {
    constructor(type,options){Object.assign(this,{type},options)}
  }
  const view={
    HTMLFormElement:Form, HTMLInputElement:Input, HTMLButtonElement:Button, DOMException,
    Element, EventTarget:Target, SubmitEvent, setTimeout:fn=>queue.push(fn),
    addEventListener(type,listener,capture) {
      assert.equal(capture,true)
      ;(handlers[type]??=[]).push(listener)
    }
  }
  install(view)
  const form=new Form()
  return {form,Form,Input,Button,events,fire,flush,
    button:(props={})=>new Button(form,'submit',props),
    enter:(target,props={})=>fire(target,'keydown',{key:'Enter',...props})}
}

test('default submit buttons, nested icon clicks and image inputs emit exactly one local event per activation',()=>{
  const {form,button,Input,events,fire,flush}=fixture()
  const save=button()
  const image=new Input(form,'image')
  fire({closest:()=>save},'click')
  image.click()
  save.click()
  assert.equal(events.length,0)
  flush()
  assert.deepEqual(events.map(e=>e.submitter),[save,image,save])
  assert.ok(events.every(e=>e.form===form&&e.type==='submit'&&e.bubbles&&e.cancelable))
  assert.equal(form.validations,3)
})

test('cancellation, disabled and changed controls, non-submit types and detached forms do not submit',()=>{
  const {form,button,Input,events,fire,flush}=fixture()
  button({onclick:e=>e.preventDefault()}).click()
  button({disabled:true}).click()
  button({disabledAncestor:true}).click()
  for (const type of ['button','reset','image']) button({type}).click()
  for (const type of ['button','reset','text','checkbox']) new Input(form,type).click()
  fire(button(),'click',{button:2})
  const changed=button()
  changed.click()
  changed.type='button'
  const removed=button()
  removed.click()
  removed.form=null
  flush()
  button().click()
  form.isConnected=false
  flush()
  assert.equal(events.length,0)
  assert.equal(form.validations,0)
})

test('requestSubmit enforces type and ownership, including image inputs and explicit null',()=>{
  const {form,Form,Input,Button,events,flush}=fixture()
  const image=new Input(form,'image')
  for(const fake of [{form,type:'submit'},new Button(form,'button'),new Input(form,'reset')]){
    assert.throws(()=>form.requestSubmit(fake),TypeError)
  }
  assert.throws(()=>form.requestSubmit(new Button(new Form(),'submit')),{name:'NotFoundError'})
  assert.throws(()=>Form.prototype.requestSubmit.call({}),TypeError)
  form.requestSubmit()
  form.requestSubmit(null)
  form.requestSubmit(image)
  // Disabled controls cannot be activated by click. Explicit requestSubmit
  // checks submitter type and form ownership, independent of activation.
  image.disabled=true
  form.requestSubmit(image)
  flush()
  assert.deepEqual(events.map(e=>e.submitter),[null,null,image,image])
})

test('validation runs once even with requestSubmit inside onclick and honors both noValidate flags',()=>{
  const {form,button,flush,events}=fixture()
  form.invalid=true
  const save=button()
  save.onclick=()=>form.requestSubmit(save)
  save.click()
  flush()
  assert.equal(form.validations,1)
  assert.equal(events.length,0)
  save.formNoValidate=true
  save.click()
  flush()
  form.noValidate=true
  form.requestSubmit()
  assert.equal(form.validations,1)
  assert.deepEqual(events.map(e=>e.submitter),[save,null])
})

test('local submit is reentry-safe during validation or submit and supports controls shadowing form methods',()=>{
  const {form,button,events,flush}=fixture()
  form.dispatchEvent=form.reportValidity=button({type:'button'})
  form.onvalidate=()=>form.requestSubmit()
  form.onsubmit=e=>{e.preventDefault();form.requestSubmit();button().click()}
  form.requestSubmit()
  flush()
  assert.equal(events.length,1)
  assert.equal(form.validations,1)
  form.onsubmit=null
  form.requestSubmit()
  assert.equal(events.length,2)
})

test('a submit event that already reached the form suppresses the deferred duplicate',()=>{
  const {form,button,events,flush,fire}=fixture()
  let observed=0
  form.onsubmit=e=>{observed++;e.preventDefault()}
  button({onclick:()=>fire(form,'submit')}).click()
  flush()
  assert.equal(observed,1)
  assert.equal(events.length,0)
})

test('Enter uses the first submit button in tree order and never skips a disabled default',()=>{
  const {form,Input,Form,Button,button,enter,events,flush}=fixture()
  new Button(new Form(),'submit')
  const first=new Input(form,'image',{disabled:true})
  const second=button()
  const field=new Input(form,'text')
  new Input(form,'number')
  enter(field)
  flush()
  assert.equal(first.clicks+second.clicks,0)
  first.disabled=false
  enter(field)
  flush()
  assert.equal(first.clicks,1)
  assert.equal(second.clicks,0)
  assert.equal(events[0].submitter,first)
})

test('implicit submission without a submitter needs a single eligible input, no cancellation and no IME',()=>{
  const {form,Input,button,enter,events,flush}=fixture()
  const field=new Input(form,'search')
  button({type:'reset'})
  enter(field).preventDefault()
  enter(field,{isComposing:true})
  enter(field,{ctrlKey:true})
  enter(field,{key:'Tab'})
  enter(new Input(form,'checkbox'))
  enter({form,type:'textarea'})
  flush()
  assert.equal(events.length,0)
  enter(field)
  flush()
  assert.equal(events[0].submitter,null)
  new Input(form,'email')
  enter(field)
  flush()
  assert.equal(events.length,1)
})

test('Enter followed by a native click or explicit requestSubmit never retries a canceled action',()=>{
  const {form,Input,button,enter,events,flush}=fixture()
  const field=new Input(form,'text')
  const save=button()
  enter(field)
  save.click()
  flush()
  assert.equal(save.clicks,1)
  assert.equal(events.length,1)
  save.onclick=e=>e.preventDefault()
  enter(field)
  save.click()
  flush()
  assert.equal(save.clicks,2)
  assert.equal(events.length,1)
  field.onkeydown=()=>form.requestSubmit()
  enter(field)
  flush()
  assert.equal(save.clicks,2)
  assert.equal(events.length,2)
})

test('trusted Enter allows a late native click or canceled keypress before falling back',()=>{
  const {form,Input,button,enter,events,flush,fire}=fixture()
  const field=new Input(form,'text'), button1=button()
  const key={key:'Enter',isTrusted:true}
  enter(field,key)
  flush()
  assert.equal(button1.clicks,0)
  fire(field,'keypress',key).preventDefault()
  fire(field,'keyup',key)
  flush()
  assert.equal(button1.clicks,0)
  enter(field,key)
  fire(field,'keypress',key)
  button1.click()
  flush()
  fire(field,'keyup',key)
  flush()
  assert.equal(button1.clicks,1)
  assert.equal(events.length,1)
  enter(field,key)
  fire(field,'keyup',key)
  flush()
  assert.equal(button1.clicks,2)
  assert.equal(events.length,2)
})

test('the serialized minified helper runs without host globals',async()=>{
  const {code}=await transform('('+setupFrameForms.toString()+')(view)',{minify:true,target:'es2022'})
  const {events,button,flush}=fixture(view=>runInNewContext(code,{view}))
  button().click()
  flush()
  assert.equal(events.length,1)
})
