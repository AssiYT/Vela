// Serialized only into Vela's disposable, offline check window for a new
// draft. Keep all labels, field values and page text inside that window.
// A probe reports an observed transition, never a business-rule verdict.
export async function exerciseDraft(reopened=false) {
  const marker='Test item 42'
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const visible=el=>{
    if(!el||el.closest('[hidden],[inert],[aria-hidden=true]'))return false
    const box=el.getBoundingClientRect(),style=getComputedStyle(el)
    return box.width>0&&box.height>0&&style.visibility==='visible'&&style.opacity!=='0'
  }
  const screen=()=>document.body.innerText.trim().slice(0,24000)
  const label=el=>(el.getAttribute('aria-label')||el.innerText||el.value||'').trim().slice(0,92)
  if(reopened){
    await wait(240)
    return screen().includes(marker)?'restored':'missing'
  }
  const buttons=[...document.querySelectorAll('button,input[type=submit],input[type=button]')].filter(visible)
  if(buttons.length>100||screen().includes(marker))return 'none'
  const usable=buttons.filter(b=>!/\b(?:share|send|publish|upload|delete|remove|buy|order now|log in|sign|account|reset|clear|download|pay|email)\b/i.test(label(b)))
  const submit=usable.find(b=>/^(?:[+✓]\s*)?(?:add|create|save|record|insert|log|new|submit|append)\b/i.test(label(b)))
  const button=submit||usable.find(b=>/^(?:calculate|convert|compute|count|score|increment|preview|generate|apply)\b|^\+\s*1?$/i.test(label(b)))
  if(!button)return 'none'
  const scope=button.form||document
  const fields=[...scope.querySelectorAll('input,textarea,select')].filter(f=>visible(f)&&!f.disabled&&!f.readOnly)
  if(fields.length>6)return 'none'
  const avoid=/\b(?:login|username|user|contact|phone|address|auth|secret|pass(?:word|code)?|email|pin|token|key|payment|card|credit|ssn|bank|security|api)\b/i
  let typed=false,numbers=0
  for(const field of fields){
    const type=field.type
    if(!['number','text','textarea','select-one','submit','button','checkbox','radio','search'].includes(type))return 'none'
    const description=[field.placeholder,field.name,field.id,field.getAttribute('aria-label'),field.labels?.[0]?.innerText].join(' ')
    if(avoid.test(description))return 'none'
    if(['button','submit','checkbox','radio','search'].includes(type))continue
    let value
    if(type==='select-one'){
      if(field.value)continue
      value=[...field.options].find(o=>!o.disabled&&o.value)?.value
    }else if(type==='number'||['numeric','decimal'].includes(field.inputMode)){
      const sample=submit?2:numbers++?4:13
      const min=field.min===''||field.min==null?1:Number(field.min)
      const max=field.max===''||field.max==null?10000:Number(field.max)
      value=String(Math.max(min,Math.min(max,sample)))
    }else{
      if(!submit||/\b(?:filter|search)\b/i.test(description))continue
      value=typed?'Sample':marker
      typed=true
    }
    if(!value||field.maxLength>=0&&value.length>field.maxLength)return 'none'
    const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value')?.set
    if(!setter)return 'none'
    setter.call(field,value)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    field.dispatchEvent(new Event('change',{bubbles:true}))
    if(!field.validity.valid)return 'none'
  }
  await wait(64)
  if(!button.isConnected||!visible(button)||button.disabled||button.getAttribute('aria-disabled')==='true')return 'none'
  const before=screen()
  button.scrollIntoView({block:'center',behavior:'instant'})
  const box=button.getBoundingClientRect()
  if(!button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)))return 'none'
  button.click()
  await wait(300)
  const after=screen()
  if(!after||after===before)return 'none'
  if(typed&&!before.includes(marker)&&after.includes(marker))return 'record'
  return 'changed'
}

