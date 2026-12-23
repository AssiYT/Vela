import assert from 'node:assert/strict'
import test from 'node:test'
import { tasks } from '../bench/transfer.mjs'
import { evaluate } from '../bench/projects.mjs'
import { Workspace } from '../server/workspace.mjs'
import { check } from '../server/checks.mjs'

// Each mutant keeps the API and most of the intended behavior. The grading
// checks must reject it for a functional reason, not just for a syntax error.
const fixtures = [
  {
    files: {
      'inbox.js': `export function cards(messages,markers,muted,me) {
        const byThread=new Map()
        for(const {thread,author,seq} of messages){
          const seen=Object.hasOwn(markers,thread)?markers[thread]:0
          if(author===me || muted.includes(thread) || seq<=seen)continue
          const r=byThread.get(thread)||{thread,count:0,latest:0}
          r.count++
          r.latest=Math.max(r.latest,seq)
          byThread.set(thread,r)
        }
        return [...byThread.values()].sort((a,b)=>b.latest-a.latest)
      }`,
      'badge.js': `import { cards } from './inbox.js'
        export function badge(...args){return cards(...args).length}`
    },
    break: ['badge.js','cards(...args).length','cards(...args).reduce((n,r)=>n+r.count,0)'],
    failure: 'one badge unit per unread thread'
  },
  {
    files: {
      'crop.js': `export function crop(image,frame,focus){
        const scale=Math.min(image.width/frame.width,image.height/frame.height)
        const width=frame.width*scale, height=frame.height*scale
        const offset=(total,size,p)=>Math.max(0,Math.min(total-size,total*p-size/2))
        return {width,height,x:offset(image.width,width,focus.x),y:offset(image.height,height,focus.y)}
      }`
    },
    break: ['crop.js','height=frame.height*scale','height=Math.round(frame.height*scale)'],
    failure: 'fractional bottom edge'
  },
  {
    files: {
      'tiles.js': `export function paint(answer,guess){
        const result=[], pool=[]
        for(let i=0;i<answer.length;i++){
          if(answer[i]===guess[i])result[i]='green'
          else pool.push(answer[i])
        }
        for(let i=0;i<guess.length;i++){
          if(result[i])continue
          const at=pool.indexOf(guess[i])
          result[i]=at<0?'gray':'yellow'
          if(at>=0)pool.splice(at,1)
        }
        return result
      }`
    },
    break: ['tiles.js','pool.splice(at,1)','pool.slice(at,1)'],
    failure: 'reserve exact matches before consuming copies'
  },
  {
    files: {
      'selection.js': `export function click(state,id,shift){
        const position=key=>state.rows.findIndex(r=>r.id===key && !r.disabled)
        const end=position(id)
        if(end===-1)return state
        const anchor=position(state.anchor)
        const begin=shift && anchor>=0?anchor:end
        const checked=!state.rows[end].checked
        return {...state,anchor:state.rows[begin].id,rows:state.rows.map((r,i)=>
          r.disabled || i<Math.min(begin,end) || i>Math.max(begin,end)?r:{...r,checked})}
      }`
    },
    break: ['selection.js','Math.min(begin,end)','begin'],
    failure: 'reverse range'
  },
  {
    files: {
      'cuts.js': `export function normalize(cuts,duration) {
        const sorted=cuts.map(([a,b])=>[Math.max(a,0),Math.min(b,duration)])
          .filter(([a,b])=>a<b).sort((a,b)=>a[0]-b[0])
        const result=[]
        for(const [a,b] of sorted){
          const last=result.at(-1)
          if(last && a<=last[1])last[1]=Math.max(last[1],b)
          else result.push([a,b])
        }
        return result
      }`,
      'player.js': `import { normalize } from './cuts.js'
        export function remaining(cuts,duration){
          return normalize(cuts,duration).reduce((n,[a,b])=>n-(b-a),duration)
        }`
    },
    break: ['cuts.js','a<=last[1]','a<last[1]'],
    failure: 'merged chain and contained cut'
  },
  {
    files: {
      'hours.js': `export function isOpen(shifts,day,minute){
        return shifts.some(s=>s.start<s.end?
          day===s.day && minute>=s.start && minute<s.end:
          (day===s.day && minute>=s.start) || (day===(s.day+1)%7 && minute<s.end))
      }
      export function minutesUntilOpen(shifts,day,minute){
        if(!shifts.length)return null
        if(isOpen(shifts,day,minute))return 0
        return Math.min(...shifts.map(s=>((s.day-day)*1440+s.start-minute+10080)%10080))
      }`
    },
    break: ['hours.js','(s.day+1)%7','s.day+1'],
    failure: 'open status for overnight at week boundary'
  },
  {
    files: {
      'uploads.js': `export function allocate(existing,incoming){
        const taken=new Set(existing.map(s=>s.toLowerCase()))
        return incoming.map(name=>{
          const dot=name.lastIndexOf('.')
          const stem=dot<0?name:name.slice(0,dot)
          const ext=dot<0?'':name.slice(dot)
          let n=2,out=name
          while(taken.has(out.toLowerCase()))out=stem+' ('+(n++)+')'+ext
          taken.add(out.toLowerCase())
          return out
        })
      }`
    },
    break: ['uploads.js','lastIndexOf','indexOf'],
    failure: 'only the last dot starts the extension'
  },
  {
    files: {
      'pager.js': `export function pages(total,size,page,radius=1){
        if(!total)return []
        const n=Math.ceil(total/size), current=Math.max(1,Math.min(page,n))
        const result=[1]
        function add(p){
          const last=result.at(-1)
          if(p<=last)return
          if(p-last===2)result.push(p-1)
          else if(p-last>2)result.push('…')
          result.push(p)
        }
        for(let i=Math.max(2,current-radius);i<=Math.min(n,current+radius);i++)add(i)
        add(n)
        return result
      }`,
      'results.js': `export function rowRange(total,size,page){
        if(!total)return [0,0]
        const current=Math.min(Math.ceil(total/size),Math.max(page,1))
        return [1+(current-1)*size,Math.min(total,current*size)]
      }`
    },
    break: ['results.js','Math.min(total,current*size)','current*size'],
    failure: 'last partial page'
  }
]

test('transfer suite exposes only starter files and prompts',()=>{
  assert.equal(tasks.length,8)
  assert.equal(new Set(tasks.map(t=>t.task)).size,tasks.length)
  assert.equal(new Set(tasks.map(t=>t.prompt)).size,tasks.length)
  for(const [i,t] of tasks.entries()){
    assert.deepEqual(Object.keys(t).sort(),['files','prompt','task','tests'])
    assert.deepEqual(Object.keys(t.files).sort(),Object.keys(fixtures[i].files).sort())
    assert.ok(t.prompt.split(/\s+/).length<=85,t.task)
  }
})

for(const variant of ['starter','reference','partial fix']){
  test('transfer suite grades the '+variant,async()=>{
    const rows=await evaluate({tasks,Workspace,check,runAgent:async({workspace,prompt})=>{
      const i=tasks.findIndex(t=>t.prompt===prompt)
      const project=tasks[i],fixture=fixtures[i]
      assert.deepEqual(workspace.list().sort(),Object.keys(project.files).sort())
      for(const [name,source] of Object.entries(project.files))assert.equal(workspace.read(name),source)
      if(variant==='starter'){
        const [name,source]=Object.entries(project.files)[0]
        workspace.stage(name,source+'\n// Unchanged implementation\n')
        return
      }
      const files={...fixture.files}
      if(variant==='partial fix'){
        const [name,before,after]=fixture.break
        assert.equal(files[name].split(before).length,2)
        files[name]=files[name].replace(before,after)
      }
      for(const [name,content] of Object.entries(files))workspace.stage(name,content)
    }})
    assert.equal(rows.length,8)
    for(const [i,r] of rows.entries()){
      assert.equal(r.task,tasks[i].task)
      assert.equal(r.passed,variant==='reference',r.task+' '+r.detail)
      if(variant==='reference')assert.match(r.detail,/^([6-9]|1\d) hidden checks passed$/)
      if(variant==='partial fix')assert.equal(r.detail,fixtures[i].failure,r.task)
      if(variant==='starter')assert.ok(tasks[i].tests.includes(r.detail.replace(/^(remaining duration|open status|wait) for /,'')),r.task+' '+r.detail)
    }
  })
}
