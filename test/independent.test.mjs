import { strict as assert } from 'node:assert'
import test from 'node:test'
import { tasks } from '../bench/independent.mjs'
import { evaluate } from '../bench/projects.mjs'
import { Workspace } from '../server/workspace.mjs'
import { check } from '../server/checks.mjs'

// Correct implementations stay outside the task module. Each mutation makes
// one realistic mistake. Expected assertion labels distinguish functional
// failures from syntax errors, timeouts, missing imports and invalid stages.
const cases = [
  {
    reference:{
      'recipe.js':`export function quantity(cups,originalServings,newServings) {
        const eighths = Math.round(8*cups*newServings/originalServings)
        const whole = Math.floor(eighths/8)
        const rem = eighths % 8
        if (!rem) return String(whole)
        const div = rem%4===0 ? 4 : rem%2===0 ? 2 : 1
        return (whole ? whole+' ' : '') + (rem/div) + '/' + (8/div)
      }`
    },
    mutation:['recipe.js','Math.round','Math.floor'],
    starter:'reduce a proper fraction',
    partial:'round after scaling'
  },
  {
    reference:{
      'links.js':`export function setFilter(url,key,values) {
        const cut = url.indexOf('#')
        const end = cut<0 ? url.length : cut
        const base = url.slice(0,end)
        const fragment = url.slice(end)
        const start = base.indexOf('?')
        const path = start<0 ? base : base.slice(0,start)
        const fields = start<0 ? [] : base.slice(start+1).split('&')
        const kept = []
        let slot
        for(const field of fields){
          if (field.split('=')[0]===key) slot??=kept.length
          else kept.push(field)
        }
        kept.splice(slot??kept.length,0,...values.map(value=>key+'='+encodeURIComponent(value)))
        return path+(kept.length?'?'+kept.join('&'):'')+fragment
      }`
    },
    mutation:['links.js','slot??kept.length','kept.length'],
    starter:'replace at the first matching field',
    partial:'replace at the first matching field'
  },
  {
    reference:{
      'dates.js':`export function shiftMonth(date,months) {
        const [year,month,day]=date.split('-').map(Number)
        const last=new Date(Date.UTC(year,month+months,0))
        const max=last.getUTCDate()
        last.setUTCDate(Math.min(day,max))
        return last.toISOString().slice(0,10)
      }`
    },
    mutation:['dates.js','const max=last.getUTCDate()','const max=last.getUTCMonth()===1?28:last.getUTCDate()'],
    starter:'clamp to February',
    partial:'backwards into a leap month'
  },
  {
    reference:{
      'chart.js':`export function sample(readings,bucketSize) {
        const selected=[]
        for(let begin=0;begin<readings.length;begin+=bucketSize){
          let low, high
          const end=Math.min(begin+bucketSize,readings.length)
          for(let i=begin;i<end;i++){
            const v=readings[i]
            if(v===null)continue
            if(low===undefined||v<readings[low])low=i
            if(high===undefined||v>readings[high])high=i
          }
          if(low===undefined)continue
          selected.push(Math.min(low,high))
          if(low!==high)selected.push(Math.max(low,high))
        }
        return selected
      }`
    },
    mutation:['chart.js','v>readings[high]','v>=readings[high]'],
    starter:'order extrema by source index',
    partial:'first equal extrema'
  },
  {
    reference:{
      'rates.js':`export function dayFee(minutes) {
        return Math.min(900,125*Math.ceil(Math.max(0,minutes-10)/30))
      }`,
      'visit.js':`import { dayFee } from './rates.js'
      export function visitFee(start,end) {
        let fee=0
        while(start<end){
          const next=Math.min(end,(Math.floor(start/1440)+1)*1440)
          fee+=dayFee(next-start)
          start=next
        }
        return fee
      }`
    },
    mutation:['visit.js','return fee','return Math.min(fee,900)'],
    starter:'first charged minute',
    partial:'two entire days and two short visits'
  },
  {
    reference:{
      'activity.js':`export function summarize(events) {
        const rows=new Map()
        for(const {path,kind} of events){
          if(!rows.has(path))rows.set(path,{existed:kind!=='add'})
          rows.get(path).exists=kind!=='remove'
        }
        const result=[]
        for(const [path,{existed,exists}] of rows){
          if(existed||exists)result.push({path,kind:!exists?'remove':existed?'save':'add'})
        }
        return result
      }`
    },
    mutation:['activity.js',"rows.get(path).exists=kind!=='remove'","rows.get(path).exists=kind!=='remove'; if(kind==='remove'&&!rows.get(path).existed)rows.delete(path)"],
    starter:'saves after creation',
    partial:'remember the first appearance'
  },
  {
    reference:{
      'menu.js':`export function navigate(items,current,key) {
        if(!['Home','End','ArrowDown','ArrowUp'].includes(key))return current
        const ids=items.filter(x=>!x.hidden&&!x.disabled).map(x=>x.id)
        const n=ids.length
        if(n===0)return null
        if(key==='Home')return ids[0]
        if(key==='End')return ids[n-1]
        const i=ids.indexOf(current)
        if(i===-1)return key==='ArrowUp'?ids[n-1]:ids[0]
        return ids[(i+(key==='ArrowUp'?-1:1)+n)%n]
      }`
    },
    mutation:['menu.js',"if(i===-1)return key==='ArrowUp'?ids[n-1]:ids[0]","if(i===-1)return ids[0]"],
    starter:'skip disabled item',
    partial:'start from the bottom'
  },
  {
    reference:{
      'prices.js':`export function drag(state,handle,raw) {
        const {low,high,min,max,step}=state
        const snap = min + step*Math.round((raw-min)/step)
        const a = handle==='low'?min:low+step
        const b = handle==='low'?high-step:max
        const v = Math.max(a,Math.min(b,snap))
        return v===state[handle]?state:{...state,[handle]:v}
      }`
    },
    mutation:['prices.js','high-step:max','high:max'],
    starter:'grid starts at the minimum',
    partial:'do not push upper handle'
  },
  {
    reference:{
      'flow.js':`export function steps(cart) {
        const order=['cart']
        if(cart.method==='ship')order.push('shipping')
        if(cart.method==='collect')order.push('pickup')
        if(cart.cents>0)order.push('payment')
        return [...order,'review']
      }`,
      'checkout.js':`import { steps } from './flow.js'
      export function updateCart(state,nextCart) {
        const old=steps(state.cart)
        const next=steps(nextCart)
        let i=old.indexOf(state.current)
        while(!next.includes(old[i]))i--
        return {...state,cart:nextCart,current:old[i]}
      }`
    },
    mutation:['checkout.js','current:old[i]',"current:next.includes(state.current)?state.current:'cart'"],
    starter:'collection has pickup',
    partial:'nearest surviving earlier step'
  },
  {
    reference:{
      'toasts.js':`function display(state,all){
        return {...state,visible:all.slice(0,3),waiting:all.slice(3)}
      }
      export function push(state,toast){
        const all=[...state.visible,...state.waiting]
        const index=all.findIndex(item=>item.id===toast.id)
        if(index<0)all.push(toast)
        else all[index]=toast
        return display(state,all)
      }
      export function close(state,id){
        const all=[...state.visible,...state.waiting]
        const keep=all.filter(t=>t.id!==id)
        return keep.length===all.length?state:display(state,keep)
      }`
    },
    mutation:['toasts.js','all[index]=toast','all[index]={...all[index],...toast}'],
    starter:'overflow joins queue',
    partial:'replace pending item in place'
  },
  {
    reference:{
      'paint.js':`export function fill(grid,row,column,replacement){
        const original=grid[row]?.[column]
        if(original===undefined||original===replacement)return grid
        const next=grid.map(r=>r.slice())
        const stack=[[row,column]]
        while(stack.length){
          const [r,c]=stack.pop()
          if(next[r]?.[c]!==original)continue
          next[r][c]=replacement
          stack.push([r,c-1],[r,c+1],[r-1,c],[r+1,c])
        }
        return next
      }`
    },
    mutation:['paint.js','[r+1,c])','[r+1,c],[r+1,c+1])'],
    starter:'diagonal and disconnected cells',
    partial:'diagonal and disconnected cells'
  },
  {
    reference:{
      'monitor.js':`export function observe(state,reading){
        const hit=reading!==null&&(state.active?reading<=state.low:reading>=state.high)
        const streak=hit?state.streak+1:0
        return streak>=2?{...state,active:!state.active,streak:0}:{...state,streak}
      }`
    },
    mutation:['monitor.js','reading!==null&&',''],
    starter:'one high reading is insufficient',
    partial:'missing reading never clears alert'
  }
]

test('independent tasks have distinct requests, starter modules and isolated graders',()=>{
  assert.equal(tasks.length,12)
  assert.equal(tasks.length,cases.length)
  assert.equal(new Set(tasks.map(t=>t.task)).size,tasks.length)
  assert.equal(new Set(tasks.map(t=>t.prompt)).size,tasks.length)
  for(const [i,t] of tasks.entries()){
    assert.deepEqual(Object.keys(t).sort(),['files','prompt','task','tests'])
    assert.deepEqual(Object.keys(t.files).sort(),Object.keys(cases[i].reference).sort())
    for(const [path,src] of Object.entries(t.files)){
      assert.match(path,/^[a-z]+\.js$/)
      assert.notEqual(src,cases[i].reference[path])
    }
  }
})

for(const variant of ['starter','reference','partial']){
  test('independent suite validates every '+variant+' in QuickJS',async()=>{
    const rows=await evaluate({tasks,Workspace,check,runAgent:async({workspace,prompt})=>{
      const i=tasks.findIndex(t=>t.prompt===prompt)
      const fixture=tasks[i]
      const {reference,mutation}=cases[i]
      assert.deepEqual(workspace.list().sort(),Object.keys(fixture.files).sort())
      for(const [path,src] of Object.entries(fixture.files))assert.equal(workspace.read(path),src)
      if(variant==='starter'){
        // Force the harness through its behavioral grader without changing logic.
        const [path,src]=Object.entries(fixture.files)[0]
        workspace.stage(path,src+'\n// Unchanged starter\n')
        return
      }
      const files={...reference}
      if(variant==='partial'){
        const [path,before,after]=mutation
        assert.equal(files[path].split(before).length,2)
        files[path]=files[path].replace(before,after)
      }
      for(const [path,src] of Object.entries(files))workspace.stage(path,src)
    }})
    assert.equal(rows.length,tasks.length)
    for(const [i,r] of rows.entries()){
      const id='task '+(i+1)
      assert.equal(r.task,tasks[i].task)
      assert.equal(r.passed,variant==='reference',id+' '+r.detail)
      if(variant==='reference')assert.match(r.detail,/^([7-9]|1\d) hidden checks passed$/,id)
      else assert.equal(r.detail,cases[i][variant],id)
    }
  })
}
