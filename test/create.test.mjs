import assert from 'node:assert/strict'
import test from 'node:test'
import { tasks } from '../bench/create.mjs'
import { evaluate } from '../bench/projects.mjs'
import { check } from '../server/checks.mjs'
import { Workspace } from '../server/workspace.mjs'

// Handwritten examples, outside the fixtures. Only the guest runtime runs them.
const examples = [
  {
    'stock.js':`export function eligibleLots(lots,sku,day) {
      return lots.map((_,i)=>i)
        .filter(i=>lots[i].sku===sku && lots[i].expires>=day && lots[i].qty>0)
        .sort((i,j)=>lots[i].expires-lots[j].expires || i-j)
    }`,
    'orders.js':`import { eligibleLots } from './stock.js'
    export function plan(lots,orders,day) {
      const allocations=[], waiting=[], left=lots.map(x=>x.qty)
      for (const {id,sku,qty} of orders) {
        const ids=eligibleLots(lots,sku,day)
        if (ids.reduce((sum,i)=>sum+left[i],0)<qty) { waiting.push(id); continue }
        const picks=[]
        let need=qty
        for (const i of ids) {
          const n=Math.min(need,left[i])
          if (n) picks.push({lotId:lots[i].id,qty:n})
          left[i]-=n
          need-=n
        }
        allocations.push({orderId:id,picks})
      }
      return { allocations, waiting, left }
    }`
  },
  {
    'move.js':`export function reparent(rows,id,parent) {
      const node=rows.find(r=>r.id===id)
      if(!node)return rows
      for(let p=parent;p!==null;){
        const ancestor=rows.find(r=>r.id===p)
        if(!ancestor||p===id)return rows
        p=ancestor.parent
      }
      return [...rows.filter(r=>r!==node),{...node,parent}]
    }`,
    'outline.js':`export function flatten(rows,folded) {
      const out=[]
      function walk(parent,depth) {
        for(const row of rows) if(row.parent===parent){
          out.push({id:row.id,depth})
          if(!folded.includes(row.id)) walk(row.id,depth+1)
        }
      }
      walk(null,0)
      return out
    }`
  },
  {
    'share.js':`export function splitCredit(lines,requested) {
      const weights=lines.map(r=>r.locked?0:Math.max(0,r.gross-r.refunded))
      const sum=weights.reduce((a,b)=>a+b,0)
      if(!sum)return weights
      const amount=Math.min(requested,sum)
      const grants=weights.map(w=>Math.floor(w*amount/sum))
      const left=amount-grants.reduce((a,b)=>a+b,0)
      const ranked=weights.map((w,i)=>({i,f:w*amount%sum})).sort((a,b)=>b.f-a.f||a.i-b.i)
      for(let k=0;k<left;k++) grants[ranked[k].i]++
      return grants
    }`,
    'ledger.js':`import { splitCredit } from './share.js'
    export function postCredit(lines,requested) {
      const granted=splitCredit(lines,requested)
      return {
        lines:lines.map((l,i)=>({...l,refunded:l.refunded+granted[i]})),
        leftover:granted.reduce((s,n)=>s-n,requested)
      }
    }`
  },
  {
    'fields.js':`export function getValue(data,path) {
      for(const key of path.split('.')){
        if(data==null||!Object.hasOwn(data,key))return undefined
        data=data[key]
      }
      return data
    }`,
    'template.js':String.raw`import { getValue } from './fields.js'
    export function fill(template,data) {
      function expand(text,chain) {
        return text.replace(/\[\[([^\[\]]+)\]\]/g,(_,body)=>{
          const [name,fallback='']=body.split('|').map(v=>v.trim())
          const value=getValue(data,name)
          if(chain.includes(name)||value==null)return fallback
          return typeof value==='string'?expand(value,[...chain,name]):String(value)
        })
      }
      return expand(template,[])
    }`
  },
  {
    'jobs.js':`export function ready(jobs,done) {
      return jobs.filter(j=>!done.includes(j.id) && j.requires.every(id=>done.includes(id))).map(j=>j.id)
    }`,
    'release.js':`import { ready } from './jobs.js'
    export function schedule(jobs,limit){
      const waves=[],done=[]
      while(true){
        const next=ready(jobs,done).slice(0,limit)
        if(!next.length)break
        waves.push(next)
        done.push(...next)
      }
      return {waves,blocked:jobs.map(j=>j.id).filter(id=>!done.includes(id))}
    }`
  },
  {
    'replace.js':`export function applyEdits(text,edits) {
      let start=-1,end=0,out=''
      for(const e of [...edits].sort((a,b)=>a.start-b.start)){
        if(!Number.isInteger(e.start)||!Number.isInteger(e.end)||e.start<end||e.start===start||e.end<e.start||e.end>text.length)throw new RangeError()
        out+=text.slice(end,e.start)+e.text
        start=e.start; end=e.end
      }
      return out+text.slice(end)
    }`,
    'caret.js':`export function mapCursor(position,edits){
      let adjusted=position
      for(const e of edits)if(position>=e.start)adjusted+=e.text.length-(Math.min(position,e.end)-e.start)
      return adjusted
    }`
  }
]

for(const [variant,indices] of [['baseline',[]],['first function',[0]],['second function',[1]],['reference',[0,1]]]){
  test('Create suite with '+variant,async()=>{
    let n=0
    const rows=await evaluate({tasks,Workspace,check,runAgent:async({workspace,prompt})=>{
      const task=tasks[n], files=Object.entries(examples[n++])
      assert.equal(prompt,task.prompt)
      assert.deepEqual(workspace.list().sort(),Object.keys(task.files).sort())
      if(!indices.length)workspace.stage('app.js',workspace.read('app.js')+'\n// unchanged')
      for(const index of indices)workspace.stage(...files[index])
    }})
    assert.equal(rows.length,6)
    for(const row of rows) {
      assert.equal(row.passed,variant==='reference',row.task+' '+row.detail)
      if(!row.passed)assert.match(row.detail,/Implement this function/)
    }
  })
}

