import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {runAgent} from '../server/agent.mjs'
import {SourceIndex,sourceCandidates} from '../server/source-index.mjs'
import {Workspace} from '../server/workspace.mjs'

const paths=(n,prefix)=>Array.from({length:n},(_,i)=>prefix+i+'.txt')
const pins=paths(6,'z/attachment')
const older=paths(8,'a/archive')

// Capture the real first prompt. Only user-selected and visible files are
// listed. Other files must come through the seven-path lookup.
async function selected(prompt,live,{labels=new Set(),listed=[],history=older}={}){
  const memory=[{kind:'applied',text:'Previous layout changes',paths:history}]
  const candidates=sourceCandidates(prompt,memory,live,{labels,attached:pins.length})
  const retrieved=[...new Set(candidates)].slice(0,7)
  let user=''
  const workspace={list:()=>[...pins,...listed],changes:()=>[],read:p=>'contents of '+p}
  await runAgent({workspace,mode:'auto',prompt,model:'fixture',memory,pins,retrieved,web:'off',
    infer:async(_model,messages)=>{
      user=messages[1].content
      return {text:'{"answer":"Captured."}'}
    }})
  const loaded=[...user.matchAll(/^contents of (.+)$/gm)].map(m=>m[1])
  assert.ok(loaded.length<=8)
  assert.ok(pins.every(p=>loaded.includes(p)))
  return loaded.filter(p=>!pins.includes(p)).sort()
}

test('six attachments and two explicitly named files outrank a previous multi-file change',async()=>{
  const named=['app/profile.py','app/theme.css']
  const prompt='Update app/profile.py and app/theme.css.'
  assert.deepEqual(await selected(prompt,named),named)
  assert.deepEqual(await selected(prompt,[],{listed:['archive/profile.py',...named]}),named)
})

test('a current UI phrase stays with a named file and the attachments, even behind another hit',async()=>{
  const named='app/page.html',label='components/action.vue'
  const live=[named,'docs/decoy.md',label]
  for(const length of [3,8]){
    const hit=await selected('Update app/page.html and “Send Invoice”.',live,{labels:new Set([label]),history:older.slice(0,length)})
    assert.deepEqual(hit,[named,label])
  }
})

test('weak prose and absent UI labels leave useful earlier files in place',async()=>{
  for(const prompt of ['Continue the previous changes.','Keep the old button.','Continue “Round Two”.'])
    assert.deepEqual(await selected(prompt,['misc/other.html']),older.slice(0,2))
})

test('new draft declarations and labels survive stale matches without displacing requested files',async()=>{
  const prompt='Fix calculateCredit near “Review Credit”.'
  const code={path:'src/cart.ts',before:null,after:'export function calculateCredit() { return 12 }'}
  const ui={path:'src/panel.html',before:'<main/>',after:'<button>Review Credit</button>'}
  const explicit='scripts/check.py'
  async function capture(pending,asked=false){
    const attached=asked?[...pins,'z/extra.ts']:pins
    const workspace={
      list:()=>[...attached,explicit,...pending.map(p=>p.path)],
      changes:()=>pending,
      read:p=>pending.find(f=>f.path===p)?.after||'stub'
    }
    let user=''
    await runAgent({workspace,mode:'auto',prompt:prompt+(asked?' Update '+explicit+'.':''),model:'fixture',
      pins:attached,retrieved:older.slice(0,7),web:'off',infer:async(_model,messages)=>{
        user=messages[1].content
        return {text:'{"answer":"Captured."}'}
      }})
    const files=[...user.matchAll(/^File ([^:]+):$/gm)].map(m=>m[1])
    assert.ok(files.length<=8&&attached.every(p=>files.includes(p)))
    return files.filter(p=>!attached.includes(p))
  }
  assert.deepEqual(await capture([code,ui]),[code.path,ui.path])
  assert.deepEqual(await capture([code,ui],true),[explicit])
  for(const disqualified of [
    [{...code,before:code.after}],[{...code,after:'// '+code.after}],
    [{...code,after:code.after.replace('Credit','CreditExtended')}],
    [code,{...code,path:'src/duplicate.ts'}],[{...ui,after:'<!-- '+ui.after+' -->'}],[]
  ])assert.deepEqual(await capture(disqualified),older.slice(0,2))
})

test('out-of-catalog attachments must still pass workspace checks and belong to the same root',async t=>{
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-attachment-'))
  const root=path.join(dir,'project')
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-attachment-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const write=(name,body='unavailable fixture')=>{
    const file=path.join(root,name)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,body)
  }
  const valid='src/panel.ts'
  write(valid,'export const visiblePanel = true')
  const blocked=['private/page.ts','AppData/current.ts','node_modules/ui/main.ts','.cache/task.ts','credentials.json']
  for(const name of blocked)write(name)
  write('settings.ts','const password="SYNTHETIC_GUARD_ONLY"')
  blocked.push('settings.ts','src\\panel.ts')
  const workspace=new Workspace(root)
  assert.ok(workspace.list().includes(valid))
  workspace.list=()=>[] // Simulate a later catalog page without the attachment.
  async function capture(){
    let user=''
    await runAgent({workspace,mode:'ask',prompt:'Explain my attachments.',pins:[valid,...blocked],model:'fixture',web:'off',
      infer:async(_model,messages)=>{
        user=messages[1].content
        return {text:'{"answer":"Captured."}'}
      }})
    assert.ok(!user.includes('unavailable fixture')&&!user.includes('SYNTHETIC_GUARD_ONLY'))
    assert.ok(blocked.every(p=>!user.includes(p)))
    return user
  }
  assert.ok((await capture()).includes('visiblePanel'))
  fs.renameSync(root,path.join(dir,'old-project'))
  write(valid)
  assert.ok(!(await capture()).includes(valid))
})

test('a visible title beginning with a common verb supplies evidence only while its file is current',async t=>{
  const tmp=fs.realpathSync.native(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(tmp,'vela-label-'))
  const root=path.join(dir,'project'),index=new SourceIndex(path.join(dir,'data'))
  t.after(async()=>{
    await index.close()
    assert.equal(path.dirname(fs.realpathSync.native(dir)),tmp)
    assert.match(path.basename(dir),/^vela-label-[\w-]{6}$/)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  fs.mkdirSync(root)
  const file='account.html',disk=path.join(root,file)
  fs.writeFileSync(disk,'<button>Change Profile</button>')
  await index.refresh('p',root)
  for(const text of ['Restyle Change Profile button.','Restyle “Change Profile”.']){
    const labels=new Set(),live=index.find('p',text,6,{labels})
    assert.deepEqual([...labels],[file])
    assert.ok((await selected(text,live,{labels})).includes(file))
  }
  fs.writeFileSync(disk,'<button>Open</button>')
  const labels=new Set()
  index.find('p','Change Profile',6,{labels})
  assert.equal(labels.size,0)
})
