import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogKey,messageKey} from '../ui/keyboard.js'

function key(values={}){
  return {key:'Enter',nativeEvent:{},preventDefault(){this.prevented=true},...values}
}

test('the composer sends once, preserving Shift+Enter and IME confirmation',()=>{
  let sends=0
  const send=()=>sends++
  const enter=key(),held=key({repeat:true})
  for(const event of [key({nativeEvent:{isComposing:true}}),key({nativeEvent:{keyCode:229}}),key({shiftKey:true})]){
    messageKey(event,send)
    assert.equal(event.prevented,undefined)
  }
  messageKey(enter,send)
  messageKey(held,send)
  assert.equal(enter.prevented,true)
  assert.equal(held.prevented,true)
  assert.equal(sends,1)
})

function fixture(count,selected=false){
  const events=[]
  const field={value:'file',focus:()=>events.push('input')}
  const rows=Array.from({length:count},(_,i)=>({
    focus:()=>events.push('focus '+i),click:()=>events.push('select '+i),
    closest:()=>true,getAttribute:()=>selected?'true':'false'
  }))
  const root={querySelector:s=>s.endsWith('input')?field:s.endsWith('.results')?
    (count==null?null:{querySelectorAll:()=>rows}):{click:()=>events.push('done')}}
  const press=(overrides={})=>dialogKey(key({currentTarget:root,target:field,...overrides}))
  return {events,rows,press}
}

test('Enter picks a unique result and never unpins a selected file',()=>{
  for(const [count,selected,expected] of [[0,false,[]],[1,false,['select 0','done']],[1,true,['done']],[2,false,['focus 0']]]){
    const f=fixture(count,selected)
    f.press()
    assert.deepEqual(f.events,expected)
  }
})

test('dialog navigation returns from the first row to the input',()=>{
  const {events,rows,press}=fixture(2)
  press({key:'ArrowDown'})
  press({key:'ArrowDown',target:rows[0]})
  press({key:'ArrowUp',target:rows[1]})
  press({key:'ArrowUp',target:rows[0]})
  assert.deepEqual(events,['focus 0','focus 1','focus 0','input'])
})

test('dialog primary actions wait for a deliberate Enter after composition',()=>{
  const {events,press}=fixture(null)
  press({nativeEvent:{isComposing:true}})
  press({nativeEvent:{keyCode:229}})
  press({repeat:true})
  assert.deepEqual(events,[])
  press()
  assert.deepEqual(events,['done'])
})
