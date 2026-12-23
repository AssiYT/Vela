// Serialized only into the isolated preview. The symbols in these plans
// refer to controls in this copy or to a fixed family of synthetic inputs.
// No DOM content is returned to the caller.
export async function variations(index,{controls,fields,fill,press,done,failed}){
  const pool=controls(true),initial=fields()
  const by=kind=>pool.filter(c=>c.kind===kind)
  const buttons=by(0),toggles=by(1),choices=by(2)
  const text=initial.some(el=>/^(?:text|textarea|search)$/.test(el.type))
  const numeric=initial.some(el=>/^(?:time|date|number|range)$/.test(el.type))
  const multiline=initial.some(el=>el.type==='textarea')
  const [a,b,c]=buttons,[t,u]=toggles,[d,e]=choices
  const plans=[]
  const add=(...steps)=>{
    const seq=steps.filter(x=>x!=null).slice(0,7)
    if(seq.length&&plans.length<8&&!plans.some(p=>p.length===seq.length&&p.every((x,j)=>seq[j]===x)))plans.push(seq)
  }
  const sample=text||numeric?0:null
  // Newly enabled fields and controls only appear after an earlier choice.
  const next=Symbol(),populate=Symbol()
  if(text){
    add(2,t,a)
    if(multiline)add(4,u,t,u)
    add(3,t,u,d)
  }
  if(numeric){
    add(5,a,b)
    add(6,a,t,b)
  }
  if(text&&a)add(0,a,1,b??a)
  for(const toggle of toggles.slice(0,2))add(sample,toggle,populate,next,toggle,toggle,u===toggle?t:u)
  if(d)add(sample,d,e,a,d,b??a)
  if(a&&b){
    // Interleaving two actions makes order-dependent bugs observable.
    add(sample,a,b,a,a,c??b,c??b)
    add(sample,a,a,b,a,b)
    add(sample,b,b,a,b,c,a)
    if(c)add(sample,a,b,c,b,a,c)
  }
  if(t&&u)add(sample,u,t,t,u,t,u)
  if(a)add(sample,a,next,a,next,a,next)
  if(d)add(sample,d,d,d,a)
  const count=Math.max(1,plans.length)
  const plan=plans[index]
  if(!plan)return done(count)
  let previous=[],oldFields=initial
  for(const step of plan){
    if(failed())break
    if(typeof step==='number'||step===populate){
      const inputs=step===populate?fields().filter(el=>!oldFields.includes(el)):fields()
      if(inputs.length&&!await fill(step===populate?1:step,inputs))return
      continue
    }
    const all=controls()
    const target=step===next?all.find(v=>!previous.includes(v.id)):
      all.find(v=>v.el===step.el)||all.find(v=>v.id===step.id&&v.kind===step.kind)
    if(!target) {
      if(step===next)continue
      break
    }
    oldFields=fields()
    previous=all.map(el=>el.id)
    if(!await press(all,target))break
  }
  return done(count)
}

