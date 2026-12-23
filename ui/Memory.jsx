import {useEffect,useRef,useState} from 'react'
import {Pin,PinOff,Trash2,Pencil,RefreshCw} from 'lucide-react'

const noteVersion=m=>m&&{text:m.text,pinned:m.pinned}

export default function Memory({project,api,busy,onChange}){
  const [info,setInfo]=useState(null), [query,setQuery]=useState(''), [text,setText]=useState('')
  const [pinned,setPinned]=useState(true), [edit,setEdit]=useState(null), [error,setError]=useState(''),[saving,setSaving]=useState(false)
  const generation=useRef(0),editor=useRef()
  const dirty=edit?text!==edit.text||pinned!==edit.pinned:!!text.trim()
  function editNote(note){
    if(dirty&&!window.confirm('Replace your unsaved note with this one?'))return
    setText(note.text);setEdit(note);setPinned(note.pinned);editor.current?.focus()
  }
  useEffect(()=>{
    let timer
    const index=++generation.current
    const load=()=>api('memories',{id:project.id,query}).then(data=>{
      if(index!==generation.current)return
      setInfo(data)
      if(data.index.busy)timer=setTimeout(load,1100)
    }).catch(e=>{if(index===generation.current)setError(e.message)})
    timer=setTimeout(load,query?160:0)
    return()=>{clearTimeout(timer);generation.current++}
  },[query,project.id,saving])
  async function change(command,fields={}){
    setError('');setSaving(true)
    try{
      const data=await api('memory',{id:project.id,command,...fields})
      setInfo(data);onChange(data.enabled)
      if(command==='note'&&(!fields.noteId||fields.noteId===edit?.id)){
        setText('');setEdit(null);setPinned(true);setQuery('')
      }else if(edit&&(command==='clear'||command==='forget'&&fields.noteId===edit.id)){
        setEdit(null)
        if(!dirty){setText('');setPinned(true)}
      }
    }catch(e){setError(e.message)}
    finally{setSaving(false)}
  }
  const locked=busy||saving
  if(!info)return <p>{error||'Reading project memory…'}</p>
  return <div className="memory">
    <div className="row"><strong>{project.name}</strong><button disabled={locked} className={info.enabled?'chosen':''} role="switch" aria-checked={info.enabled} onClick={()=>change('toggle',{enabled:!info.enabled})}>Memory {info.enabled?'on':'off'}</button></div>
    <p>{info.enabled?'Vela searches earlier requests, applied changes, and your notes across this project’s threads. It reads matching files again before editing.':'Automatic memory is paused. Your existing notes and index are kept locally.'}</p>
    <div className="row memorycount"><span>{info.count.toLocaleString()} memories · {info.index.files.toLocaleString()} indexed files{info.index.limited?' · scan limit reached':''}</span>
      <button disabled={locked||info.index.busy||!info.enabled} onClick={()=>change('refresh')}><RefreshCw className={info.index.busy?'spin':''} size={13}/>{info.index.busy?'Indexing':'Reindex'}</button></div>
    {info.warning&&<p className="err">{info.warning}</p>}
    <textarea ref={editor} rows={3} value={text} readOnly={saving} maxLength={2000} onChange={e=>setText(e.target.value)} aria-label="Project note" placeholder="Remember a convention, decision or constraint…"/>
    <div className="row"><button disabled={saving} onClick={()=>setPinned(v=>!v)} className={pinned?'chosen':''} aria-pressed={pinned}><Pin size={14}/>{pinned?'Prioritize':'When relevant'}</button>
    {edit&&<button disabled={saving} onClick={()=>{setEdit(null);setText('');setPinned(true)}}>Cancel</button>}
    <button className="primary" disabled={locked||!text.trim()} onClick={()=>change('note',{noteId:edit?.id,text,pinned,expectedNote:noteVersion(edit)})}>{edit?'Save note':'Add note'}</button></div>
    {error&&<p className="err" role="alert">{error}</p>}
    <input type="search" aria-label="Search memory" placeholder="Search project memory…" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="recalls">{info.items.map(m=><div key={m.id} className="memo">
      <div className="row"><small>{{note:'Note',request:'Past request',applied:'Applied change'}[m.kind]} · {new Date(m.time).toLocaleDateString()}</small>
      <span className="stretch"/>
      {m.kind==='note'&&<>
        <button title={m.pinned?'Unpin':'Pin'} disabled={locked||edit?.id===m.id} onClick={()=>change('note',{noteId:m.id,text:m.text,pinned:!m.pinned,expectedNote:noteVersion(m)})}>{m.pinned?<Pin size={14}/>:<PinOff size={14}/>}</button>
        <button title="Edit note" disabled={saving||edit?.id===m.id} onClick={()=>editNote(m)}><Pencil size={14}/></button>
      </>}
      <button title="Forget" disabled={locked} onClick={()=>{if(window.confirm('Forget this memory? The original chat stays in the project.'))change('forget',{noteId:m.id,expectedNote:m.kind==='note'?noteVersion(m):undefined})}}><Trash2 size={14}/></button></div>
      <div>{m.text}</div>{m.paths.length>0&&<small>{m.paths.join(' · ')}</small>}
    </div>)}
    {!info.items.length&&<p>{query?'No matches.':'Your saved notes and future requests will appear here.'}</p>}</div>
    <p>Stored on this PC. Forgetting a memory keeps its original chat. Only relevant excerpts fit into each request.</p>
    <button className="err" disabled={locked||(!info.count&&!info.index.files)} onClick={()=>{if(window.confirm('Forget all notes and remembered requests, and clear the local source index for this project? Chats and project files will remain. The index rebuilds while memory is on.'))change('clear')}}>Clear project memory</button>
  </div>
}

