import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {SourceIndex} from '../server/source-index.mjs'

function fixture(t) {
  const tmp = fs.realpathSync.native(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(tmp,'vela-intersect-'))
  const root = path.join(dir,'project')
  const index = new SourceIndex(path.join(dir,'data'))
  t.after(async()=>{
    await index.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-intersect-[\w-]+$/)
    fs.rmSync(dir,{recursive:true,force:true})
  })
  fs.mkdirSync(root)
  function write(file,text) {
    const target = path.join(root,file)
    fs.mkdirSync(path.dirname(target),{recursive:true})
    fs.writeFileSync(target,text)
  }
  return {root,index,write}
}


test('a late match for repeated app, feature and button names can win after all pairs saturate',async t=>{
  const {root,index,write}=fixture(t)
  for(let n=0;n<54;n++){
    write('mobile/billing/t'+n+'.tsx','export const hint = "Save draft"')
    write('mobile/other/t'+n+'.tsx','export const hint = "Retry sync"')
    write('web/billing/t'+n+'.tsx','export const hint = "Retry sync"')
  }
  await index.refresh('project',root)
  const target='mobile/billing/final.tsx'
  write(target,'export const hint = "Retry sync"')
  await index.refresh('project',root)
  const labels=new Set(),prompt='Change "Retry sync" in mobile billing.'
  assert.deepEqual(index.find('project',prompt,1,{labels}),[target])
  assert.deepEqual([...labels],[target])
  write(target,'export const changed = true')
  const stale=new Set()
  assert.ok(!index.find('project',prompt,6,{labels:stale}).includes(target))
  assert.equal(stale.size,0)
})

test('broad intersections cannot override a named declaration or turn a code quote into a UI hint',async t=>{
  const {root,index,write}=fixture(t)
  for(let n=0;n<54;n++){
    write('mobile/other/v'+n+'.tsx','export const title = "Refresh"; // large orders')
    write('web/billing/v'+n+'.tsx','export const title = "Refresh"; // multiple discount codes')
  }
  write('mobile/billing/view.tsx','export const title = "Refresh"; // large orders multiple discount codes')
  write('helpers/total.js','export function calculateTotal(n){return n}')
  await index.refresh('project',root)
  const labels=new Set()
  index.find('project','Find `Refresh` in mobile billing.',1,{labels})
  assert.equal(labels.size,0)
  assert.deepEqual(index.find('project','Fix calculateTotal for large orders with multiple discount codes',1),['helpers/total.js'])
})

test('a symptom word can be absent from the labeled screen and lowercase declarations stay precise',async t=>{
  const {root,index,write}=fixture(t)
  for(let n=0;n<54;n++){
    write('desktop/billing/t'+n+'.tsx','export const hint = "Save draft" // international shipping')
    write('desktop/other/t'+n+'.tsx','export const hint = "Retry sync" // rates')
    write('web/billing/t'+n+'.tsx','export const hint = "Retry sync" // requests')
  }
  write('terms.md','international shipping rates')
  write('helpers/total.js','export function subtotal(n){return n}')
  const target='desktop/billing/final.tsx'
  write(target,'export const hint = "Retry sync"')
  await index.refresh('project',root)
  const prompt=`I can't click "Retry sync" in desktop billing. It sends duplicate requests.`
  assert.equal(index.find('project',prompt,1)[0],target)
  assert.equal(index.find('project','Fix function subtotal for international shipping rates',1)[0],'helpers/total.js')
})

test('directory names break ties when a word from the button also appears in every filename',async t=>{
  const {root,index,write}=fixture(t)
  for(let i=0;i<54;i++)write('apps/web/group'+i+'/showHistory.tsx','export const name = "Show history"')
  const target='apps/web/history/showHistory.tsx'
  write(target,'export const name = "Show history"')
  await index.refresh('project',root)
  assert.equal(index.find('project','Change "Show history" in web history.')[0],target)
})

test('finds a late intersection of two common symbols beyond both posting caps', async t=>{
  const {root,index,write} = fixture(t)
  for(let n=0;n<128;n++){
    write('a'+n+'.ts','export const checkout = true')
    write('b'+n+'.ts','export const refund = true')
  }
  await index.refresh('project',root)
  // Insert last so this test does not depend on the directory iteration order.
  const target='features/policy.ts'
  write(target,'export const checkout = true; export const refund = true')
  const stats=await index.refresh('project',root)
  assert.equal(stats.reused,256)
  assert.equal(stats.changed,1)
  assert.deepEqual(index.find('project','fix checkout refund',1),[target])
  assert.equal(index.find('project','fix refund in checkout').length,6)
  assert.equal(index.find('project','fix refund in checkout')[0],target)
  assert.equal(index.find('project','fix checkout refund',500).length,20)
  write(target,'export const changed = true')
  assert.equal(index.find('project','fix checkout refund').includes(target),false)
})

test('disambiguates a less common name with a common directory and keeps precise matches', async t=>{
  const {root,index,write} = fixture(t)
  for(let n=0;n<64;n++)write('payment/a'+n+'.js','export const invoice = true')
  for(let n=0;n<10;n++)write('other/b'+n+'.js','export function summarize(){}')
  write('named.js','export function getReportId(){}')
  write('notice.html','<span>New payment summary</span>')
  await index.refresh('project',root)
  const target='payment/summary.js'
  write(target,'export function summarize(){}')
  await index.refresh('project',root)
  assert.deepEqual(index.find('project','summarize payment',1),[target])
  for(const [request,expected] of [
    ['fix summarize payment in other/b3.js','other/b3.js'],
    ['summarize payment with getReportId','named.js'],
    ['summarize payment and show “New payment summary”','notice.html']
  ])assert.equal(index.find('project',request,1)[0],expected)
})
