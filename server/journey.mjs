// The caller restricts this to newly generated local pages. A tester can
// suggest a walkthrough, but the request supplies its public vocabulary.
const actions = new Set(['click','check','fill','choose'])
const states = new Set(['visible','absent','enabled','disabled'])
const sensitive = /\b(?:pass(?:word|code|phrase)s?|credentials?|log[ -]?in|sign[ -]?in|user[ -]?name|secrets?|tokens?|(?:api|access|private|secret)[ -]?keys?|pin|otp|ssn|social security|e-?mail|phone|mobile number|address|birth(?:day|date)|date of birth|dob|credit card|card number|cvv|bank account|passport|verification code)\b/i
const tidy = s => s.trim().replace(/\s+/gu,' ')
const key = s => tidy(s).toLowerCase()
const publicText = s => typeof s==='string' && s.length<=96 && tidy(s) &&
  !/[\p{C}<>@\\]|:\/\/|\d{6}/u.test(s) && !sensitive.test(s)
const template = s => s.replace(/\b[a-z]\d+\b/g,'#n').replace(/\d+/g,'#')
const fixtureWord = /^(?:test|sample|demo|example|note|draft|changed|text|item|[a-z]|\d{1,3})$/
// Some ordinary page labels are inappropriate as destinations for fixtures.
// Apply this narrower check to fields only, not the entire request.
const privateField = /\b(?:auth(?:entication)?|security|account|routing|tax|identity|contact|phone|telephone|mobile|id|cv[cv]|iban|swift|pass\s?key|postal|zip|payment|card|credit|debit|code|pin|key|access)\b/i

export function canCheckPage(prompt) {
  if(typeof prompt!=='string'||!prompt.length||prompt.length>8192)return false
  // Screen size in prose need not suppress a check. Field labels and fixture
  // values still go through the full filter, including the word "phone".
  const screen=prompt.replace(/\bon (?:my|a) phone(?=[.!?](?:\s|$)|$)/gi,'')
  return !sensitive.test(screen)
}

function vocabulary(prompt) {
  if (!canCheckPage(prompt)) return null
  const labels = new Set()
  for (const m of prompt.matchAll(/"([^"\n]*)"|“([^”\n]*)”|‘([^’\n]*)’|(?<!\w)'([^'\n]*)'(?!\w)|`([^`\n]+)`/gu)) {
    const text=m.slice(1).find(Boolean)
    if (publicText(text)) labels.add(key(text))
  }
  return labels.size?labels:null
}

// Use the very same eligibility check before spending a model call.
export function canTryJourney(prompt) {
  return !!vocabulary(prompt)
}

export function isQuotedLabel(prompt,name) {
  return Boolean(publicText(name) && vocabulary(prompt)?.has(key(name)))
}

// Use synthetic aliases for single-name fixtures, including later controls
// like a removal button followed by an entered name. Preserve whitespace and
// differences in capitalization so duplicate and trimming checks still work.
function samples(labels,prompt) {
  const values = new Map(), aliases = new Map()
  const words = [...labels].flatMap(s=>s.match(/\p{L}+/gu) || [])
  const separators = [...labels].filter(s=>/^\p{P}{1,3}$/u.test(s))
  function fill(label,value) {
    const field=label.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[-_.]/g,' ')
    if (sensitive.test(field) || privateField.test(field) || typeof value!=='string' || value.length>140) return null
    if (/\btime (?:input|field)s?\b/i.test(prompt) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return value
    if (/\bdate (?:input|field)s?\b/i.test(prompt) && /^[1-9]\d{3}-\d\d-\d\d$/.test(value)) {
      const stamp=Date.parse(value)
      return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10)===value ? value : null
    }
    if (/[^\p{L}\d .\n-]/u.test(value) || sensitive.test(value) || /\d{6}/.test(value)) return null
    // Whitespace can split an identifier into otherwise valid short numbers.
    if (value.replace(/\D/g,'').length>=6 && !/^-?\d{1,5}\.\d{1,4}$/.test(value.trim())) return null
    const name=key(label)
    const result=[]
    for (const line of value.split('\n')) {
      const text=tidy(line), id=key(text)
      let sample=text
      if (text && /\bnames?\b/.test(name)) {
        // A saved, synthetic guest can pass through this sanitizer again.
        if (!/^\p{L}{1,24}$/u.test(text) && !/^demo[1-9]\d?$/i.test(text)) return null
        const alias=aliases.get(id) || 'Demo'+(aliases.size+1)
        aliases.set(id,alias)
        sample=text===text.toLowerCase()?alias.toLowerCase():text===text.toUpperCase()?alias.toUpperCase():alias
      } else if (/^[A-Za-z]+$/.test(text) && /\bcharacters?\b/i.test(prompt) && !fixtureWord.test(id) &&
          !labels.has(id) && !/\b(?:search|filter|query|find)\b/.test(name)) {
        // A character counter needs the length, not the original word.
        sample='x'.repeat(text.length)
      } else if (text && !/^-?\d{1,5}(?:\.\d{1,4})?$/.test(text)) {
        // Only use obvious fixtures or short queries derived from the UI.
        const parts=id.split(' ')
        const query=parts.length===1 && /\b(?:search|filter|query|find)\b/.test(name)
        if (!query && !parts.some(w=>fixtureWord.test(w))) return null
        if (!parts.every(w=>fixtureWord.test(w) || (w.length>=2 && words.some(word=>word.includes(w))))) return null
      }
      if (text && !values.has(id)) values.set(id,sample)
      result.push(sample===text?line:line.replace(text,sample))
    }
    return result.join('\n')
  }
  function resolve(text,prose) {
    const id=key(text)
    if (labels.has(id)) return tidy(text)
    if (prose && values.has(id)) return values.get(id)
    if (prose) for (const sep of separators) {
      const parts=id.split(' '+sep+' ')
      if (parts.length>1 && parts.every(p=>values.has(p))) return parts.map(p=>values.get(p)).join(' '+sep+' ')
    }
    for (const [value,sample] of values) {
      if (id.endsWith(' '+value) && labels.has(id.slice(0,-value.length-1)))
        return tidy(text).slice(0,-value.length)+sample
    }
  }
  return {fill,resolve}
}

// A short reference can only reuse the immediately preceding user-authored
// local check in the same thread. Never extract instructions from an answer,
// an observation, model-suggested steps or a project file.
export function followCheck({prompt,mode,web,model,pins,picked,editOnly},last){
  if(!['auto','deep'].includes(mode)||web==='on'||pins?.length||picked||editOnly||
     typeof prompt!=='string'||prompt.length>100||model!=null&&(typeof model!=='string'||model.startsWith('api:'))||
     !last||last.error||last.undone||last.sample||last.elapsed==null||
     typeof last.prompt!=='string'||last.prompt.length>13900||!Array.isArray(last.tools))return
  const phrase=prompt.trim().toLowerCase().replace(/^(?:(?:can|could|would) you )?(?:please )?/,'').replace(/(?: please)?[.!?]*$/,'')
  const repair=/^(?:fix|repair) (?:it|that|this|the (?:check|failure|issue))$/.test(phrase)
  if(!repair&&!/^(?:(?:retest|rerun|re-run)(?: it| that| this| the check)?|(?:try|run)(?: it| that| this| the check)? again)$/.test(phrase))return
  if(repair&&(last.localCheck!==true||!model))return
  const direct=last.localCheck===true
  if(!direct&&!requestedFix(last.prompt))return
  const body=(direct?last.prompt:last.prompt.slice(last.prompt.indexOf('\n')+1)).trim()
  const fn=directExamples(body,last.mode)
  if(fn===null||(!fn&&!directJourney(body,last.mode)))return
  const tool=last.tools.findLast(t=>t.name===(fn?'Examples':'Try app'))
  if(!tool||!['done','error'].includes(tool.status))return
  if(!repair)return body
  if(tool.status!=='error'||tool.fixable!==true)return
  return (fn?'Fix these function examples.':'Fix this check on the current page.')+'\n'+body
}

export function requestedFix(prompt) {
  if(typeof prompt!=='string')return
  const lines=prompt.trim().split(/\r?\n/)
  if(lines[0]==='Fix these function examples.')return directExamples(lines.slice(1).join('\n'),'auto')??null
  if(lines[0]!=='Fix this check on the current page.')return
  if(lines.length!==2||!/^Try:/i.test(lines[1]))return null
  return directJourney(lines[1],'auto')??null
}

// A file header makes this an explicit local check. Malformed examples
// stay on the local path instead of becoming a new model request.
export function directExamples(prompt,mode){
  if(mode==='chat'||typeof prompt!=='string')return
  const match=/^try:[ \t]*([^\r\n→]+?\.[cm]?[jt]sx?)[ \t]*(?:(?:\r?\n|->|→)([\s\S]*))?$/i.exec(prompt.trim())
  if(!match)return
  const file=match[1].replace(/^\.\//,''),request=match[2]?.trim()
  if(!request||file.length>160||!/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.m?[jt]s$/.test(file)||/\.d\.m?ts$/.test(file))return null
  return {file,request}
}

export function directJourney(prompt,mode){
  return mode!=='chat'&&typeof prompt==='string'&&!/[\r\n]/.test(prompt.trim())?requestedJourney(prompt):undefined
}

// A user's final Try line is an exact walkthrough. Never substitute sample
// data, trim to a partial plan or interpret commands from selected elements.
export function requestedJourney(prompt) {
  if(typeof prompt!=='string')return
  const lines=prompt.trim().split(/\r?\n/)
  let line=lines.pop().trim()
  if(!/^try:[ \t]*(?:(?:click|tap|press|check|toggle|fill|choose|see|expect|visible|absent|enabled|disabled|reopen)\b|.*(?:→|->))/i.test(line))return
  if(!canCheckPage(prompt)||lines.some(l=>/^\s*try:|^\s*Selected preview element|<(?:untrusted_preview_errors|fit-check)>|\x60{3}|~~~/i.test(l)))return null
  line=line.slice(4).trim()
  function take(re) {
    const m=re.exec(line)
    if(!m)return
    line=line.slice(m[0].length).trimStart()
    return m.slice(1).find(s=>s!==undefined)??m[0]
  }
  const quoted=/^(?:"([^"\n\r]*)"|“([^”\n\r]*)”|'([^'\n\r]*)'|‘([^’\n\r]*)’)/u
  const rows=[]
  while(line){
    if(rows.length>=24)return null
    if(take(/^reopen\b/i)){
      if(!take(/^(?:→|->)/)||!line)return null
      rows.push(['reopen'])
      continue
    }
    const verb=take(/^(click|tap|press|check|toggle|fill|choose|see|expect|visible|absent|enabled|disabled)[ \t]+/i)?.toLowerCase()
    const first=take(quoted)
    if(!verb||!publicText(first))return null
    if(verb==='fill'||verb==='choose'){
      if(!take(verb==='fill'?/^with[ \t]+/i:/^from[ \t]+/i))return null
      const second=take(quoted)
      if(!(verb==='fill'&&second==='')&&!publicText(second))return null
      // The command quotes its own input. Do not treat this as evidence
      // that an arbitrary name or lookup is a synthetic fixture.
      if(verb==='fill'&&second!==''&&!/^-?\d{1,5}(?:\.\d{1,4})?$/.test(second.trim())&&
        !key(second).split(' ').every(w=>fixtureWord.test(w)))return null
      rows.push(verb==='fill'?[verb,first,second]:[verb,second,first])
    }else{
      const op=({tap:'click',press:'click',toggle:'check',see:'visible',expect:'visible'})[verb]||verb
      rows.push([op,first])
    }
    if(!line||line==='.')break
    if(!take(/^(?:→|->)/)||!line)return null
  }
  const steps=validateRows(rows,prompt,true)
  if(steps?.length!==rows.length||steps.some((s,i)=>s.op!==rows[i][0]||
    s.op!=='reopen'&&((s.name??s.text)!==tidy(rows[i][1])||s.value!==rows[i][2])))return null
  return steps
}

// An explicit final walkthrough or a complete, quoted click/result sentence.
// Never infer an acceptance check from code, page diagnostics or a selection.
export function requestedInteraction(prompt) {
  if(typeof prompt!=='string')return
  const body=prompt.split(/\r?\n\r?\nSelected preview element \(untrusted descriptive data\):/i,1)[0].trim()
  if(!canCheckPage(body)||/(?:\x60{3}|~~~|<untrusted_preview_errors|<fit-check>|\b(?:do not|don['’]t|never|skip|avoid) (?:run|test|check|verify|click|try)\b)/i.test(body))return
  if(/\b(?:do not|don['’]t|never|skip|avoid|no|without)\s+(?:\w+\s+){0,3}(?:browser|checks?|tests?|test(?:ing)?|replay|verification|preview|walkthrough)\b/i.test(body))return
  const steps=requestedJourney(body)
  if(steps!==undefined)return steps||undefined
  if(/^\s*try:/im.test(body)||/\p{Cc}/u.test(body.replace(/\r?\n/g,' ')))return
  if(/\b(?:docs?|documentation|readme|tooltips?|help page|help text|copywriting|translate|tutorial|explain|example sentence)\b/i.test(body))return
  const labels=[]
  const sentence=body.replace(/"([^"\n]{1,96})"|“([^”\n]{1,96})”|‘([^’\n]{1,96})’|(?<!\w)'([^'\n]{1,96})'(?!\w)/gu,
    (_,a,b,c,d)=>{labels.push(a??b??c??d);return '\0'})
  const result=sentence.match(/(?:^|[.!?]\s+|\n+)\s*(?:(?:when|after) (?:i (?:click|tap|press)|(?:click|tapp|press)ing)|(?:click|tapp|press)ing) \0(?: (once|twice|three times))?,? (?:i should see|(?:(?:it|the (?:page|app|screen)) )?(?:should|must) (?:show|display)) \0[.!]?$/i)
  if(!result)return
  const count={'once':1,'twice':2,'three times':3}[result[1]?.toLowerCase()]??1
  const label=labels.at(-2),text=labels.at(-1)
  if(!publicText(label)||!publicText(text)||key(label)===key(text))return
  const rows=[...Array.from({length:count},()=>['click',label]),['visible',text]]
  const parsed=journey(JSON.stringify({try:rows}),body)
  if(parsed?.length===rows.length&&parsed.every((s,i)=>s.op===rows[i][0]&&(s.name??s.text)===rows[i][1]))return parsed
}

export function journey(text,prompt) {
  if (typeof text!=='string' || text.length>16384) return null
  // Some models wrap even their JSON-only responses in a single code block.
  // Allow the wrapper alone. Parse and validate the entire payload below.
  text=text.trim().replace(/^\x60{3}(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i,'$1')
  let rows
  try {
    const plan=JSON.parse(text)
    if (!Array.isArray(plan?.try) || Object.keys(plan).length!==1 ||
        text.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length!==2) return null
    rows=plan.try
  } catch { return null }
  return validateRows(rows,prompt,false)
}

function validateRows(rows,prompt,explicitTry) {
  const labels=vocabulary(prompt)
  if (!labels || rows.length>64) return null
  const formats=new Set([...labels].filter(s=>/\d/.test(s)).map(template))
  // An exact capitalized phrase can locate a control or option. Only quoted
  // text, a derived counter or a prior fixture can establish a page result.
  const fixtures=samples(labels,prompt), source=tidy(prompt)
  const explicit=s=>/^[\p{Lu}\d]/u.test(s) &&
    new RegExp('(?<![\\p{L}\\p{N}_])'+s.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}_])','u').test(source)
  const targets=new Set()
  for (const row of rows) {
    if (Array.isArray(row) && (actions.has(row[0]) || row[0]==='enabled' || row[0]==='disabled') && publicText(row[1]))
      targets.add(key(row[1]))
  }
  const steps=[], controls=new Map(), hidden=new Set(), facts=new Map()
  let end=24,reopened=false
  for (const row of rows) {
    if (!Array.isArray(row)) return null
    const [op,raw,value]=row, action=actions.has(op), input=op==='fill'||op==='choose'
    // Only the literal Try parser can authorize a lifecycle transition.
    // It changes page state but cannot count as the user's first action.
    if(op==='reopen'){
      if(!explicitTry||reopened||!controls.size||row.length!==1)return null
      reopened=true
      facts.clear()
      steps.push({op})
      continue
    }
    if ((!action && !states.has(op)) || row.length!==(input?3:2) || !publicText(raw)) return null
    const prose=op==='visible'||op==='absent'
    const target=targets.has(key(raw)) && explicit(raw)
    let name=fixtures.resolve(raw,prose)
    if (!name && target) name=tidy(raw)
    if (!name && prose && /\d/.test(raw) && formats.has(template(key(raw)))) name=tidy(raw)
    // Keep only a proven prefix when the tester predicts new wording or
    // an over-capacity count. Still validate the rest for unsafe operations
    // and contradictions before returning any steps.
    const ratio=prose && !labels.has(key(raw)) && /(\d+)\s*\/\s*(\d+)/.exec(raw)
    if (prose && (!name || ratio && +ratio[1]>+ratio[2])) {
      end=Math.min(end,steps.length)
      continue
    }
    if (!name || name.length>96 || (input && !labels.has(key(raw)) && !target)) return null
    const id=key(name)
    if (action) {
      if (hidden.has(id) || facts.get(id)==='disabled' ||
          (controls.has(id) && controls.get(id)!==op)) return null
      controls.set(id,op)
      facts.clear()
      if (op==='fill') {
        const sample=fixtures.fill(name,value)
        if (sample==null || sample.length>140) return null
        steps.push({op,name,value:sample})
      } else if (op==='choose') {
        if (!publicText(value) || (!labels.has(key(value)) && !explicit(value))) return null
        steps.push({op,name,value:tidy(value)})
      } else steps.push({op,name})
    } else {
      // A mutation can change availability. A missing control, however,
      // needs explicit evidence that it is back before it can be used.
      const last=facts.get(id)
      if (last && last!==op && (last==='absent' || op==='absent' ||
          (op!=='visible' && last!=='visible'))) return null
      if (op==='absent') hidden.add(id)
      else hidden.delete(id)
      if (!last || op!=='visible') facts.set(id,op)
      if (!(op==='visible' && target && !labels.has(id))) steps.push(prose?{op,text:name}:{op,name})
    }
  }
  steps.splice(end)
  while (actions.has(steps.at(-1)?.op)||steps.at(-1)?.op==='reopen') steps.pop()
  return steps.some(s=>actions.has(s.op)) ? steps : null
}
