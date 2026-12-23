import {useState} from 'react'
import './takes.css'

const date = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
const files = count => count===1 ? '1 file' : count+' files'
function nextName(takes){
  let n=1
  while(takes.some(t=>t.name==='Take '+n)) n++
  return 'Take '+n
}

export default function Takes({takes=[],changes=[],conflict,onSave,onRestore,onDelete,onClose}){
  const [name,setName]=useState(()=>nextName(takes))
  const [confirm,setConfirm]=useState(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(null)
  const full=takes.length>=6
  const locked=busy||conflict
  const count=changes.length

  async function perform(action,id){
    if(busy||(conflict&&action!=='remove'))return
    setBusy(true)
    setError(null)
    try {
      if(action==='save'){
        await onSave(name.trim())
        setName(nextName([...takes,{name:name.trim()}]))
      }else if(action==='restore'){
        await onRestore(id)
        onClose()
      }else{
        await onDelete(id)
      }
      setConfirm(null)
    }catch(e){
      setError({id,message:e?.message||'Vela could not finish that action. Try again.'})
    }finally{setBusy(false)}
  }
  function choose(action,id){
    setError(null)
    if(action==='restore'&&!count) return perform(action,id)
    setConfirm({action,id})
  }

  return <div className="takes" aria-busy={busy}>
    <p>A take saves this project’s staged changes. Restore it while the original files are unchanged. Only Apply writes the draft to your project.</p>
    <form className="row" onSubmit={e=>{e.preventDefault();if(!full&&name.trim())perform('save')}}>
      <input aria-label="Take name" autoFocus maxLength={64} disabled={locked||full}
        value={name} onFocus={e=>e.target.select()} onChange={e=>{setName(e.target.value);setError(null)}}/>
      <button className="primary" disabled={locked||full||!name.trim()}>Save take</button>
    </form>
    <div className="take-count" role="status">
      <span>{count?files(count)+' staged':'Empty draft'}</span><span>{takes.length} of 6 saved</span>
    </div>
    {conflict?<p role="alert">Files changed on disk. Review the current draft in Changes before saving or restoring takes.</p>:
      full&&<p>Remove a take to make room for a new one.</p>}
    {error&&!error.id&&<p role="alert">{error.message}</p>}
    {!!takes.length&&<ul aria-label="Saved takes">{takes.map(t=>{
      const selected=confirm?.id===t.id
      const remove=confirm?.action==='remove'
      return <li key={t.id}>
        <div className="row">
          <div className="take-info"><strong>{t.name}</strong>
            <span>{t.files?files(t.files):'Empty draft'}{Math.abs(t.time)<=8.64e15&&' · '+date.format(t.time)}</span>
          </div>
          {!selected&&<>
            <button disabled={locked} onClick={()=>choose('restore',t.id)}>Restore</button>
            <button className="take-remove" disabled={busy} onClick={()=>choose('remove',t.id)}>Remove</button>
          </>}
        </div>
        {selected&&<div className="take-confirm">
          <p>{remove?'Remove this saved take permanently? Your current draft stays as it is.':
            (t.files?'Replace the current draft with this take?':'This empty take will clear the current draft.')+
            ' Unsaved changes in '+files(count)+' will be lost. Cancel and save a take first to keep them.'}</p>
          <div className="row end">
            <button autoFocus disabled={busy} onClick={()=>{setConfirm(null);setError(null)}}>Cancel</button>
            <button className={remove?'take-danger':'primary'} disabled={remove?busy:locked}
              onClick={()=>perform(confirm.action,t.id)}>{remove?'Remove take':'Replace draft'}</button>
          </div>
        </div>}
        {error?.id===t.id&&<p role="alert">{error.message}</p>}
      </li>
    })}</ul>}
  </div>
}
