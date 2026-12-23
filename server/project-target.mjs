// A hint for a new project only. Never resolve a prompt filename on disk.
const suffixes=new Map(Object.entries({
  windows:'exe',browser:'html htm css jsx tsx',notebook:'ipynb',python:'py pyw',
  node:'js cjs mjs ts mts cts',rust:'rs',go:'go',r:'r',powershell:'ps1 psm1',
  csv:'csv',svg:'svg',markdown:'md markdown',json:'json',sql:'sql',java:'java',
  csharp:'cs csproj',cpp:'cpp cxx cc hpp'
}).flatMap(([target,list])=>list.split(' ').map(ext=>[ext,target])))

const languages={
  python:/\b(?:python(?:3)?|tkinter)\b/i,node:/\bnode(?:\.?js)?\b/i,
  rust:/\brust\b/i,go:/\b(?:golang|go(?= (?:cli|program|package|module|app|tool|project|service|server|script)\b|$))\b/i,
  r:/\b(?:r(?:studio)?|tidyverse|ggplot2)\b/i,powershell:/\b(?:powershell|pwsh)\b/i,
  java:/\bjava\b/i,csharp:/\bc\s*#|\bc[- ]?sharp\b|\.net\b/i,cpp:/\bc\s*\+\+|\bcpp\b/i
}
const data=/\b(?:data(?:sets?)?|csv|statistics?|statistical|scientific|physics|machine learning|monte carlo|regression|time series|correlations?|histograms?|scatter ?plots?|pandas|numpy|scipy|matplotlib|seaborn|eda)\b/i
const create=/^(?:build|make|create|generate|write|design|develop|code|implement|scaffold|start|set up|give me|i (?:want|need|would like)|i['’]d like)\s+/i
const study=/^(?:analy[sz]e|explore|visuali[sz]e|plot|chart|summari[sz]e|fit|forecast|simulate)\s+/i

export function projectTarget(prompt){
  if(typeof prompt!=='string'||prompt.length>8192||/[\p{Cf}\u0000]|\x60{3}|~~~|<\||(?:^|\n)\s*>|(?:^|\n|<)\s*(?:system|assistant|user|tool|developer)[:>]/iu.test(prompt)||
     /selected preview element|ignore (?:all |the )?(?:previous|prior)|untrusted|\.\.[/\\]|https?:\/\//i.test(prompt))return ''
  // Quoted copy, pasted code and role labels are not creation instructions.
  const text=prompt.trim().replace(/(?:["“\x60]([^"”\x60\n]*)["”\x60]|(?<!\w)'([^'\n]*)'(?!\w))/gu,
    (_,a,b)=>/^[\w./-]+\.\w+$/.test(a||b)?a||b:' ').replace(/\s+/g,' ')
    .replace(/^(?:(?:can|could|would|will) you |help me )?(?:please,? )?/i,'')
  if(!create.test(text)&&!study.test(text))return ''
  if(/\b(?:explain|tutorial|walkthrough|how to|advice|instructions|review|debug|refactor|fix|modify|rewrite|existing|current project|instead|rather than|not|never|avoid|don['’]t)\b/i.test(text)||
     /\b(?:no|without)\s+(?:a |an )?(?:web|browser|desktop|windows|python|node|java|rust|go|cli|script|notebook|code|files?)\b/i.test(text))return ''
  const body=text.replace(create,'').replace(/^(?:me |you )?(?:to )?/i,'').replace(create,'').replace(/[.!?]+$/,'').trim()
  if(!body||/^(?:edit|update|convert|improve|patch|this|my|our)\b|\b(?:android|ios|react native|swift|kotlin|flutter|ruby|php|macos|spreadsheet|xlsx|pdf|docx|pptx)\b/i.test(body))return ''

  // Look for the deliverable before its subject or input files. An explicit
  // language can also appear after the task, as in "a CLI for logs in Rust".
  const head=study.test(body)?'':body.split(/\s+(?:for|that|which|about|from|of|on|to|using|with|containing|including)\s+/i,1)[0].trim()
  if(/\b(?:or|edit|update|better|faster|compatible)\b/i.test(head)||/\b(?:in|using|with) \S+ or \S+/i.test(body))return ''
  const stack=[head,...Array.from(body.matchAll(/\b(?:in|using|with)\s+([\w.+#-]+(?:(?: and |\/)[\w.+#-]+)?)/gi),m=>m[1])].join(' ').trim()
  const targets=new Set()
  const names=[head,...Array.from(body.matchAll(/\b(?:named|called|as|save to)\s+([\w./-]+)/gi),m=>m[1])]
  for(const name of names)for(const [token,ext] of name.matchAll(/(?:^|[\s,/])[\w-]*\.(\w+)(?![\w.-])/g)){
    if(/\b(?:chart|three|matter|vue|react|next)\.js$/i.test(token))continue
    const target=suffixes.get(ext.toLowerCase())
    if(target)targets.add(target)
  }
  for(const [target,re] of Object.entries(languages))if(re.test(stack))targets.add(target)
  if(/\b(?:jupyter(?:lab)?|ipynb|colab|notebook)\b/i.test(head)||
     /\b(?:in|using|as|with) (?:a |an )?(?:python )?(?:jupyter(?:lab)?|colab|notebook)\b/i.test(body))targets.add('notebook')
  if(targets.has('notebook')&&!/\bscript\b|\.py\b/i.test(head))targets.delete('python')

  const desktop=/\b(?:windows(?: 1[01])? (?:app(?:lication)?|program|tool|executable)|desktop (?:app(?:lication)?|program|tool|widget)|exe|executable)\b/i.test(head)||/\bfor windows\b/i.test(body)
  const web=/\b(?:web[- ]?(?:app(?:lication)?|site|page)|browser(?:[- ]based)?|landing page|static site|react|vue|svelte|webgl)\b/i.test(stack)
  const cli=/\b(?:cli|command[- ]line|terminal (?:tool|app|program)|console app)\b/i.test(head)
  if((desktop||cli)&&web)return ''
  if(web)targets.add('browser')
  if(!targets.size&&desktop)return 'windows'
  if(/\b(?:html5?|css)\b/i.test(head)&&!desktop)targets.add('browser')
  if(targets.has('browser')&&!languages.node.test(stack))targets.delete('node')
  if(targets.size>1)return ''
  if(targets.size)return [...targets][0]

  if(cli)return /\b(?:javascript|typescript)\b/i.test(stack)?'node':'python'
  if(!/\b(?:parser|reader|viewer|editor|converter|validator|api|app|tool|dashboard)\b/i.test(head)&&!/\bto \w+ converter\b/i.test(body))
    for(const [kind] of head.matchAll(/\b(?:csv|svg|markdown|json|sql)\b/gi))targets.add(kind.toLowerCase())
  for(const [,kind] of body.matchAll(/\b(?:as|in) (?:a )?(csv|svg|markdown|json|sql)\b/gi))targets.add(kind.toLowerCase())
  if(/\breadme\b/i.test(head))targets.add('markdown')
  if(/\b(?:sqlite3?|postgres(?:ql)?|mysql)\b/i.test(head))targets.add('sql')
  if(targets.size)return targets.size===1?[...targets][0]:''
  if(/\b(?:app(?:lication)?|dashboard|tracker|calculator|organi[sz]er|inventory tool|to[- ]?do list|interactive map|portfolio site)\b/i.test(head))return 'browser'
  if(study.test(body)?data.test(body)||/^(?:plot|chart) /i.test(body):
    data.test(body)&&/\b(?:analy[sz]e|analysis|science|scientific|machine learning|eda|exploration|visuali[sz]ations?|charts?|plots?|regression|histograms?|simulation|forecast)\b/i.test(body))return 'notebook'
  return ''
}
