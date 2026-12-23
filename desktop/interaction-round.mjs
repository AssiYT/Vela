// Runs in a disposable, offline child frame. The host sees only small
// numeric observations. Nothing here reads the user's live preview.
export async function interactionRound(index,reopened=false,cases=0,variations,quick=false){
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const visible=el=>{
    if(!el||el.closest('[hidden],[inert],[aria-hidden=true]'))return false
    const box=el.getBoundingClientRect()
    return box.width>0&&box.height>0&&el.checkVisibility({opacityProperty:true,visibilityProperty:true})
  }
  const risky=/\b(?:password|passcode|sign in|login|log in|api.?key|secret|token|payment|credit card|checkout|account|card number|cc-number|private|email|address|phone|otp|keychain|credential|ssn)\b/i
  const label=el=>(el.getAttribute('aria-label')||el.labels?.[0]?.innerText||el.innerText||el.placeholder||el.name||el.value||'').trim().replace(/\s+/g,' ').slice(0,128)
  const sensitive=()=>document.querySelector('input[type=password],input[type=file],input[type=email],input[type=tel],[autocomplete*=password i],[autocomplete^="cc-" i],[autocomplete="one-time-code" i],[contenteditable]:not([contenteditable=false])')||
    [...document.querySelectorAll('input,textarea,select')].some(el=>risky.test([label(el),el.name,el.id,el.placeholder,el.autocomplete].join(' ')))
  // Contrast a typical multi-word entry with a short, letters-only name.
  const marker='Trial item 42',second='Ada'
  function markers(){
    const t=document.body.innerText.slice(0,32000)
    return Number(t.includes(marker))+2*Number(/\bAda\b/.test(t))
  }
  if(!document.body||sensitive())return
  if(!reopened&&markers())return
  function hash(s){
    let h=2166136261
    for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)
    return h>>>0
  }
  const verbs='add save create update apply increase decrease next previous back reset clear cancel show hide start stop pause resume play calculate convert done undo redo select toggle edit search filter'.split(' ')
  const avoid=/\b(?:upload|download|publish|install|copy|paste|share|open file|browse|send|subscribe|pay|buy|order|place order|save as|import|export|submit order|erase all|remove all|delete all|authorize|connect|print|log out)\b/i
  function controls(includeDisabled=false){
    const found=[],seen=new Map()
    const all=document.querySelectorAll('button,input[type=button],input[type=submit],input[type=checkbox],input[type=radio],select,[role=button],[role=tab],[role=switch]')
    if(all.length>80)return []
    for(const el of all){
      if(!visible(el)||el.closest('a')||!includeDisabled&&(el.closest('[aria-disabled=true]')||el.matches(':disabled')))continue
      const title=label(el).toLowerCase()
      // Copy and paste can describe a check box's subject. They remain
      // excluded as actions on buttons. The checker denies clipboard access.
      const action=el.type==='checkbox'?title.replace(/\b(?:copy|paste)\b/g,''):title
      if(risky.test(title)||avoid.test(action))continue
      const key=(el.getAttribute('role')||el.type||el.tagName)+' '+title.replace(/\d+/g,'#')
      const i=seen.get(key)||0
      seen.set(key,i+1)
      const kind=el.tagName==='SELECT'?2:el.type==='checkbox'||el.type==='radio'?1:0
      const verb=verbs.indexOf(title.split(' ')[0])+1
      found.push({el,id:hash(key+' '+i),key:el.id?hash(el.id):0,kind,verb})
    }
    return found
  }
  const fields=()=>[...document.querySelectorAll('input,textarea')].filter(el=>visible(el)&&!el.readOnly&&!el.matches(':disabled')&&
    /^(text|search|number|textarea|date|time|range)$/.test(el.type))
  async function fill(pass,inputs=fields()){
    if(inputs.length>6)return false
    let j=0,day=0
    for(const el of inputs){
      if(!el.isConnected||sensitive())return false
      let value
      if(el.type==='date'){
        value=pass===6?'2028-05-'+String(1+day++*6).padStart(2,'0'):
          pass?'2028-05-04':'2027-04-0'+(3+day++)
      }
      else if(el.type==='time')value=pass?'22:45':'09:15'
      else if(el.type==='number'||el.type==='range'||['decimal','numeric'].includes(el.inputMode)){
        const min=el.min===''?0:Number(el.min),max=el.max===''?10000:Number(el.max)
        const step=Number(el.step)||1
        const base=pass===5?min:pass===6?(el.max===''?6:max-step):el.min!==''&&el.max!==''&&!pass?Math.floor((min+max)/2):(pass?[7,3,6,9,2,1]:[14,4,8,2,5,3])[j++]
        value=String(Math.max(min,Math.min(max,min+Math.round((base-min)/step)*step)))
      }else{
        if(pass!==3&&(el.type==='search'||/\b(?:filter|search|find)\b/i.test(label(el))))continue
        value=pass?second:marker
        if(cases&1){
          if(el.type==='textarea')value=marker+'\n'+marker.toLowerCase()+'\n'+second
          else if(pass)value=marker.toLowerCase()
        }
        if(pass===2)value='   '
        if(pass===3)value='  a  '
        if(pass===4)value=el.type==='textarea'?'Jade\nAmber\nSlate\nJade\nslate':'Jade'
        if(el.maxLength>0)value=value.slice(0,el.maxLength)
      }
      const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')?.set
      if(!set)return false
      set.call(el,value)
      el.dispatchEvent(new Event('input',{bubbles:true}))
      el.dispatchEvent(new Event('change',{bubbles:true}))
    }
    if(inputs.length)await wait(quick?24:48)
    return !sensitive()
  }
  // Compare deltas instead of screenshots. Stable headings, decorative
  // copy, geometric position and unrelated labels cancel within each page.
  function observe(){
    const readouts=[...document.querySelectorAll('input[readonly],textarea[readonly]')].slice(0,8)
      .filter(el=>visible(el)&&/^(text|textarea|number|time|date)$/.test(el.type)).map(el=>el.value.slice(0,1000))
    const raw=(document.body.innerText+' '+readouts.join(' ')).slice(0,32000).toLowerCase()
    const symbols=raw.match(/[\p{Extended_Pictographic}\p{So}]/gu)||[]
    const words=raw.match(/[-+]?\d+(?:[.,]\d+)*|[\p{Letter}]+/gu)||[]
    const numbers=words.filter(w=>/\d/.test(w))
    const enabled=controls()
    const buttons=[...document.querySelectorAll('button,input[type=submit],input[type=button]')].slice(0,80).filter(visible)
    const inactive=buttons.filter(el=>el.matches(':disabled,[aria-disabled=true]')).length
    const states=enabled.map(({el})=>[el.checked,el.selectedIndex,el.getAttribute('aria-selected'),el.getAttribute('aria-pressed'),el.getAttribute('aria-expanded')].join(':')).join('|')
    const rows=[...document.querySelectorAll('li,tr,[role=row],[role=listitem],article')].slice(0,128).filter(visible).length
    const input=fields().map(el=>el.value),values=JSON.stringify(input)
    // Observe transitions of the same element. Static styling cancels even
    // when the new design is a different color or a different size.
    const styles=new Map()
    for(const el of document.body.querySelectorAll('*')){
      if(styles.size>=256)break
      const hints=new Map([['class',el.getAttribute('class')]])
      for(const key of el.style||[])hints.set(key,el.style.getPropertyValue(key))
      styles.set(el,hints)
    }
    const selected=[...document.querySelectorAll('select')].slice(0,12).filter(visible)
      .map(s=>s.selectedOptions[0]?.textContent.trim().toLowerCase()).filter(x=>x&&x.length<=100)
    return {numbers,words,values,states,enabled,inactive,buttons:buttons.length,rows,symbols,selected,styles,raw,empty:!input.some(Boolean),markers:markers(),
      image:[hash(numbers.join(' ')),hash(values),hash(states),hash(words.join(' '))]}
  }
  if(reopened){
    await wait(140)
    if(sensitive())return
    const view=observe()
    return [view.markers,Number(window.__velaUncaught),...view.image]
  }
  function delta(a,b,addedOnly=false){
    const map=new Map()
    for(const t of a)map.set(t,(map.get(t)||0)-1)
    for(const t of b)map.set(t,(map.get(t)||0)+1)
    const changes=[...map].filter(([,n])=>addedOnly?n>0:n).sort()
    return changes.length?hash(JSON.stringify(changes)):0
  }
  const rows=[],visited=new Set()
  let before=observe(),filled=false
  const origin=before.image[3],vocabulary=new Set(before.words.filter(x=>!/[0-9]/.test(x)))
  const storage=()=>hash(JSON.stringify(window.__velaSavePoint()))
  const original=storage()
  function done(limit){if(!sensitive())return [limit,rows,before.image,Number(storage()!==original)]}
  if(!variations&&index%2===0&&fields().length){
    if(!await fill(0))return
    filled=true
  }
  const seen=new Set()
  // Bounded fingerprints let the host compare order and membership
  // without passing it any labels, input values or rendered strings.
  function pack(values){
    const row=Array(12).fill(0)
    if(values.length<=row.length)values.forEach((value,i)=>row[i]=value||1)
    return row
  }
  function log(control,ordinal,after){
    const numbers=delta(before.numbers,after.numbers),words=delta(before.words,after.words)
    const changes=Number(before.values!==after.values)+2*Number(before.states!==after.states)
    const peers=before.enabled.filter(c=>c.id!==control.id).map(c=>c.id)
    const counts=new Map()
    for(const x of before.numbers)counts.set(x,(counts.get(x)||0)+1)
    const added=after.numbers.filter(x=>{
      if(!counts.get(x))return true
      counts.set(x,counts.get(x)-1)
      return false
    })
    const selected=before.selected.filter(x=>after.selected.length?after.raw.split(x).length>before.raw.split(x).length:after.raw.includes(x)).length
    let style=0
    for(const [el,attrs] of before.styles){
      const next=after.styles.get(el)
      if(!next)continue
      for(const name of new Set([...attrs.keys(),...next.keys()]))if(next.get(name)!==attrs.get(name))style++
    }
    const reused=delta(before.words.filter(x=>seen.has(x)),after.words.filter(x=>seen.has(x)),true)
    const option=control.kind===2?hash(control.el.value):0
    rows.push([control.id,control.verb,ordinal,control.kind,words,numbers,changes,after.markers,Number(window.__velaUncaught),
      control.key||0,hash(peers.join(',')),before.enabled.length,after.enabled.length,
      before.rows,after.rows,before.image[1],after.image[1],before.image[3],after.image[3],
      before.image[0],after.image[0],hash(added.join('|')),before.numbers.length,
      selected,before.selected.length,delta(before.symbols,after.symbols),style,reused,option,
      Number(after.empty),hash(before.symbols.join('')),hash(after.symbols.join('')),after.numbers.length,
      origin,hash(after.words.filter(w=>vocabulary.has(w)).join(' ')),before.inactive,after.inactive,before.buttons,after.buttons,
      ...pack(after.numbers.map(hash)),...pack(before.enabled.map(c=>c.key||c.id)),...pack(after.enabled.map(c=>c.key||c.id))])
    if(words){
      const diff=new Set(before.words.filter(x=>!/\d/.test(x)))
      for(const word of after.words)if(!/\d/.test(word)&&!diff.delete(word))seen.add(word)
      for(const word of diff)seen.add(word)
    }
    before=after
  }
  async function press(all,target,delay){
    if(sensitive()||!target||!all.includes(target))return false
    const el=target.el
    el.scrollIntoView({block:'center',behavior:'instant'})
    const box=el.getBoundingClientRect()
    if(!el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)))return false
    if(target.kind===2){
      const choices=[...el.options].filter(o=>!o.disabled&&!o.hidden)
      if(choices.length<2)return false
      choices[(choices.indexOf(el.selectedOptions[0])+1)%choices.length].selected=true
      el.dispatchEvent(new Event('input',{bubbles:true}))
      el.dispatchEvent(new Event('change',{bubbles:true}))
    }else el.click()
    await wait(delay)
    if(sensitive())return false
    log(target,all.indexOf(target)+1,observe())
    return true
  }
  if(variations){
    return variations(index,{
      controls,fields,done,failed:()=>window.__velaUncaught||sensitive(),
      press:(all,target)=>press(all,target,quick?24:110),
      fill:async(pass,inputs)=>{
        if(!await fill(pass,inputs))return false
        log({id:130+pass,verb:0,kind:3},0,observe())
        return true
      }
    })
  }
  if(filled)log({id:123,verb:0,kind:3},0,observe())
  const initial=controls(),count=Math.min(5,initial.length)
  const offset=Math.floor(index/2)
  const eligible=Math.max(1,count)*2
  if(offset>=count)return done(eligible)
  let previous,offered=[],tracked=fields(),limit=3
  for(let turn=0;turn<limit;turn++){
    if(window.__velaUncaught||sensitive())break
    let all=controls(),target
    const newFields=turn>0&&fields().filter(el=>!tracked.includes(el))
    if(newFields?.length&&(cases&2)){
      if(!await fill(2,newFields))return
      log({id:126,verb:0,kind:3},0,observe())
      all=controls()
    }
    if(turn===0)target=all[offset]
    else if(turn===1&&index%2===0&&!newFields.length){
      const same=all.find(c=>c.id===previous)
      if(fields().length&&(same||!all.length||initial[offset].kind===0)){
        if(!await fill(1))break
        log({id:124,verb:0,kind:3},0,observe())
        all=controls()
      }
      target=all.find(c=>c.id===previous)||all[0]
    }else{
      if(!all.length)break
      const fresh=all.find(c=>!initial.some(f=>f.id===c.id)&&!visited.has(c.id))
      const at=all.findIndex(c=>c.id===previous)
      const other=index%2===0&&turn===2&&all.find(c=>c.kind!==initial[offset].kind&&!visited.has(c.id))
      const unlocked=at<0&&turn>=2&&all.find(c=>!offered.includes(c.id))
      const remaining=at<0&&turn>=2&&all.find(c=>initial.some(f=>f.id===c.id)&&!visited.has(c.id))
      // Exercise the return direction after two forward actions. Counters
      // can reach a threshold on the next press instead.
      const undo=turn===2&&index%2===0&&at>=0&&visited.size===1&&
        ((verbs[all[at].verb-1]==='next'&&all.find(c=>['back','previous'].includes(verbs[c.verb-1])))||
        (verbs[all[at].verb-1]==='previous'&&all.find(c=>verbs[c.verb-1]==='next')))
      const repeat=!undo&&turn===2&&index%2===0&&at>=0&&initial[offset].kind===0&&visited.size===1&&
        !fields().length&&!other&&all[at]&&/\b(?:plus|minus|increase|decrease|increment|decrement|add|count|score|subtract)\b|[+−-]\s*\d|^[+−-]$/i.test(label(all[at].el))&&all[at]
      if(repeat)limit=4
      target=undo||repeat||unlocked||remaining||fresh||other||(at<0?all.find(c=>!visited.has(c.id)):null)||all[(at+1)%all.length]
    }
    if(!target||sensitive())break
    tracked=fields()
    offered=all.map(c=>c.id)
    if(!await press(all,target,turn===2?140:84))break
    previous=target.id
    visited.add(previous)
    if(index%2===1&&storage()!==original)break
    // A chain of newly enabled actions often alternates between two views.
    if(turn===2&&index%2===0&&visited.size>1&&before.enabled.length&&!before.enabled.some(c=>c.id===previous)&&
      before.enabled.some(c=>visited.has(c.id)))limit=5
  }
  return done(eligible)
}
const columns='id verb ordinal kind words numbers changes markers error key peers enabled remaining rows visible values input before text first after added numberCount selected count symbols style seen option empty shapes result numberEnd origin retained inactive locked buttons total'.split(' ')
const length=columns.length+36
export function observation(v){
  if(!Array.isArray(v)||v.length!==length||v.some(x=>!Number.isInteger(x)||x<0||x>0xffffffff))return null
  const row=Object.fromEntries(columns.map((key,i)=>[key,v[i]]))
  const n=columns.length
  row.digits=v.slice(n,n+12).filter(Boolean)
  row.prior=v.slice(n+12,n+24).filter(Boolean)
  row.next=v.slice(n+24).filter(Boolean)
  return row
}

export function reopenedObservation(reopened,last){
  const [markers,error,...image]=reopened
  const [n,f,s,t]=image.map((v,k)=>Number(v!==last[k]))
  return observation([125,0,0,4,t,n,f+2*s,markers,error,...Array(length-9).fill(0)])
}
