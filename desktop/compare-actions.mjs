const verbs='add save create update apply increase decrease next previous back reset clear cancel show hide start stop pause resume play calculate convert done undo redo select toggle edit search filter'.split(' ')
const label=({verb,ordinal:index,kind,id})=>{
  if(kind===3)return ['fill fields','change entries','enter spaces','type a padded word','enter a list','use minimum values','try a longer range'][id-130]||'fill fields'
  if(kind===4)return 'reopen'
  return verbs[verb-1]||(['button','toggle','choice'][kind]||'control')+' '+index
}
const prefix=names=>names.map((n,i)=>i?n:n[0].toUpperCase()+n.slice(1)).join(' → ')

// Additional totals and status fields are normal in feature requests.
// Check that prior numbers survive in order despite inserted figures.
function extendsNumbers(a,b){
  if(a.numberEnd!==a.digits.length||b.numberEnd!==b.digits.length||a.numberEnd>=b.numberEnd)return false
  let i=0
  for(const n of b.digits)if(n===a.digits[i])i++
  return i===a.numberEnd
}
function availability(a,b){
  if(a.remaining>b.remaining&&a.remaining-a.enabled>b.remaining-b.enabled)return true
  if(a.enabled!==a.prior.length||b.enabled!==b.prior.length||a.remaining!==a.next.length||b.remaining!==b.next.length)return false
  return a.prior.some(id=>b.prior.includes(id)&&a.next.includes(id)!==b.next.includes(id))
}

function transition(a,b,prior,sharedText){
  if(b.error)return 'The draft hit an error that didn’t happen in the saved app.'
  if(a.kind===4&&a.numbers!==b.numbers)return 'The numbers came back differently after reopening.'
  if(a.markers!==b.markers)return a.kind===4?'A sample item came back differently after reopening.':'The sample items shown on screen differed.'
  // Distinguish changed numbers from a rewritten instruction disappearing.
  // When the two apps already show different amounts in the same initial
  // slots, do not infer a regression from the amount alone.
  if(!extendsNumbers(a,b)&&(a.first===b.first?a.after!==b.after:a.added!==b.added&&a.numberCount!==b.numberCount))
    return 'The numbers shown on screen changed differently.'
  if(a.values===b.values&&(a.words||a.changes||a.style)&&!(b.words||b.changes||b.style))return 'The saved app responded but the draft showed no change.'
  if(((a.changes&1)!==(b.changes&1)||a.values===b.values&&a.input!==b.input)&&!(!(a.changes&1)&&b.empty))return 'The fields reacted differently.'
  if(a.buttons===b.buttons&&a.total===b.total&&a.inactive===b.inactive&&a.locked!==b.locked)return 'A button was enabled in only one version.'
  if(availability(a,b))return 'Different controls were available after this action.'
  if(a.values===b.values&&a.rows-a.visible!==b.rows-b.visible)return 'The number of visible items changed differently.'
  if(a.symbols!==b.symbols||a.shapes===b.shapes&&a.result!==b.result)return 'Different symbols appeared after this action.'
  if(a.count&&a.count===b.count&&a.selected!==b.selected)return 'The selected option appeared differently in the result.'
  if(a.before===b.before&&a.words===b.words&&a.text!==b.text)return 'The same items appeared in a different order.'
  if(a.kind!==4&&a.origin===b.origin&&a.before===b.before&&a.retained!==b.retained&&a.values===b.values)
    return 'Different parts of the original text remained on screen.'
  if(a.kind===0&&a.values===b.values&&a.words!==b.words&&a.seen!==b.seen&&sharedText)
    return 'Previously changed text came back differently after these steps.'
  if((a.changes&2)&&!(b.changes&2)&&!a.words&&!b.words)return 'The controls changed state differently.'
  if(a.style!==b.style&&prior&&!a.words&&!b.words)return 'The same actions changed different visual settings.'
  return ''
}

// Matching by ordinal alone mistakes an inserted control for its neighbor.
// Match the same first action within the same input variant. Preserve the
// actual indices of both runs for independent replay on either width.
function matches(a,b){
  const first=rows=>rows.find(r=>r.kind<3)
  const left=a.map(first),right=b.map(first)
  const map=new Map(),used=new Set()
  for(const key of ['key','id'])for(let i=0;i<left.length;i++){
    const item=left[i]
    if(map.has(i)||!item?.[key])continue
    const k=right.findIndex((r,k)=>k%2===i%2&&!used.has(k)&&r?.kind===item.kind&&r[key]===item[key])
    if(k<0)continue
    map.set(i,k)
    used.add(k)
  }
  for(let i=0;i<Math.min(a.length,b.length);i++)if(!map.has(i)&&!used.has(i))map.set(i,i)
  return [...map.entries()].sort((x,y)=>x[0]-y[0])
}

export function differences(a,b){
  const probes=[]
  let broader=a.length!==b.length
  const pairs=matches(a,b)
  if(pairs.length!==a.length)broader=true
  for(const [i,k] of pairs){
    const names=[]
    if(a[i].length!==b[k].length)broader=true
    for(let j=0;j<Math.min(a[i].length,b[k].length);j++){
      const left=a[i][j],right=b[k][j]
      const stable=left.key&&left.key===right.key
      const peerMatch=left.ordinal===right.ordinal&&left.peers===right.peers
      const conflict=left.kind===3&&left.id!==right.id||left.key&&right.key&&!stable||!stable&&left.verb&&right.verb&&left.verb!==right.verb
      const relabel=stable||peerMatch&&(!j||a[i][j-1].words===b[k][j-1].words)
      if(conflict||left.kind!==right.kind||left.id!==right.id&&!relabel||left.error||left.option!==right.option){
        broader=true
        break
      }
      names.push(label(right))
      const cause=transition(left,right,j>0,probes.some(p=>p.i===i&&p.left.words&&p.left.words===p.right.words))
      if(!cause&&(left.words!==right.words||left.numbers!==right.numbers||left.style!==right.style))broader=true
      probes.push({i,k,j,steps:prefix(names),cause,left,right})
    }
  }
  // Two previously distinct choices giving the same output can be a
  // regression even when both buttons still produce a valid-looking screen.
  const choices=probes.filter(p=>p.j===0&&p.left.kind===0&&p.left.words&&p.right.words)
  for(const p of choices){
    const partner=choices.find(q=>q.i<p.i&&q.left.id!==p.left.id&&q.left.before===p.left.before&&
      q.right.before===p.right.before&&q.left.text!==p.left.text&&q.right.text===p.right.text)
    if(partner&&!p.cause){
      p.cause='Two different choices now show the same text.'
      p.steps=partner.steps+' or '+p.steps
      p.partner=partner
    }
  }
  return {probes,broader}
}

