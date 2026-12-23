// On Windows the final IME keydown can have code 229 after composition ends.
const composing=e=>e.nativeEvent.isComposing||e.nativeEvent.keyCode===229

export function messageKey(e,submit){
  if(e.key!=='Enter'||e.shiftKey||composing(e))return
  e.preventDefault()
  if(!e.repeat)submit()
}

export function dialogKey(e){
  if(composing(e)||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
  if(!['Enter','ArrowDown','ArrowUp'].includes(e.key))return
  const root=e.currentTarget,field=root.querySelector(':scope > input')
  if(!field||e.target!==field&&!e.target.closest('.results .option'))return
  const list=root.querySelector(':scope > .results')
  if(e.key==='Enter'){
    if(e.target!==field)return
    e.preventDefault()
    if(e.repeat)return
    if(list&&field.value.trim()){
      const matches=list.querySelectorAll('.option')
      if(matches.length!==1){matches[0]?.focus();return}
      // A single match opens the thread or adds the file without unpinning it.
      if(matches[0].getAttribute('aria-pressed')!=='true')matches[0].click()
    }
    root.querySelector('.primary')?.click()
  }else if(list){
    e.preventDefault()
    const rows=[field,...list.querySelectorAll('.option:not(:disabled)')]
    rows[rows.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)]?.focus()
  }
}
