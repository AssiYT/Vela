// Route self-contained questions without spending a model call classifying them.
// Only explicit Chat opts out of workspace and web tools unconditionally.
import {bytes,clip} from './context.mjs'
import {directJourney} from './journey.mjs'

const project=/\b(?:repo(?:sitory)?|workspace|our|my|this|these|it|here|project|codebase|source|functions?|components?|implementation|files?|directory|folder|branch|diff|commit|errors?|bugs?|debug|refactor|logs?|pull request|staged|selected|selection|preview|apps?|application|website|tests?|readme|script|dependencies|saved|memory|settings|code|codepen|ui|ux|sidebar|buttons?|theme|layout|frontend|backend|dashboard|landing page|homepage|webpage|modal|styles?|css|html|jsx|tsx|python|javascript|typescript|npm|git|apis?|class|routes?|endpoints?|imports?|case sensitive|projekt\w*|aplikacj\w*|plik\w*)\b|(?:проект|приложени|файл|репозитори|функци)|[{}\\/\x60]|::|->|\w\(/iu
const network=/https?:|\b(?:browse|research|look up|search|now|today|news|current|latest|sources?|documentation|official|online|links?|web|cite|citations?|recent|weather|prices?|version)\b/i
const surface=/\b(?:badges?|tabs?|captions?|navigation|labels?|popups?|screens?|views?|icons?|palette|config|controls?|header|footer|toggles?|forms?|dropdown|menus?|toolbars?|inputs?|widgets?|dialogs?|pages?|checkout|cart|canvas|games?|timer|calculator|site|simulator|prototype|plugin|extension)\b/i
const action=/\b(?:edit|update|build|create|fix|add|remove|implement|install|open|delete|modify|deploy|run|redesign|replace|rename|rebuild|resize|migrate|integrate|debug|optimi[sz]e|commit|patch|revert|undo|redo|stage|save|generate|scaffold|rework|wire|connect|tweak|launch|upgrade|reproduce)\b|(?:^|[,;.!?]\s*|\b(?:also|and|then|please|you)\s+)(?:change|make|design|write code|move|improve|convert|set up|start|turn|put|rewrite|show|roll back)\b/i
const plain=/^(?:explain|tell me|define|describe|compare|give me|what(?:'s| is| are| was| does| causes| makes)|who (?:is|was)|how (?:do|does|many|much|is|are)|why (?:do|does|is|are)|write (?:a |an )?(?:short |brief |\d+-word )?(?:poem|story|paragraph|essay|haiku|joke|song|explanation|summary|(?:exactly )?\d+ words)|summari[sz]e|translate|teach me|wyjaśnij|opowiedz|co to|czym jest|объясни|расскажи|что такое)(?:\s|[,.!?]|$)/iu
const follow=/^(?:(?:and|but|so) )?(?:shorter|longer|simpler|continue|elaborate|go on|why(?: not| is that| (?:does|did|would) (?:it|this|that) happen| though| exactly)?|how(?: so| come| exactly| does that work)?|what do you mean(?: by that)?|what about that|really|are you sure|tell me more|explain (?:that|more|it|further)|can you elaborate|give (?:me )?(?:an example|examples)|(?:make|say|explain|rewrite) (?:it|that) (?:simpler|shorter|longer|again|in (?:\d{1,4} words|english|spanish|polish|french|german|russian|chinese|japanese)))[\s.!?]*$/i
const greeting=/^(?:hi|hello|hey|thanks|thank you)(?:\s+(?:there|vela|so much))?(?:[\s,!.?…]+|$)/i
const polite=/^(?:(?:please|(?:can|could|would) you)[\s,]+){1,3}/i
const normalize=s=>s.trim().replaceAll('’',"'").replace(/\s+/g,' ')
// Require two letters on both sides so _emphasis_, F_net and log_10 stay prose.
const identifier=/\p{Ll}\p{Lu}|\p{L}{2}_\p{L}{2}/u
// Brackets and arrows occur in citations and math. A runtime symptom makes
// the same notation a strong cue that the user needs project context.
const codeCue=q=>identifier.test(q)||/\w\?\.[\w$]/.test(q)||
  (/(?:=>|[!=]==|\w\[[\w$'"]+\])/.test(q)&&/\b(?:undefined|null|fail(?:s|ed|ing)?|returns?|throws?)\b/i.test(q))
// Check file names before interpreting pronouns like "my" in "my.md".
const fileCue=q=>q.includes('.')&&/[\w-]\.[a-z]{1,10}\b/i.test(q
  .replace(/(?<![\w.])(?:e\.g|i\.e)\.(?=[\s,;:]|$)/gi,'')
  .replace(/(?<![\w.])(?:[A-Z]\.)+[A-Z]\.(?=[\s,;:]|$)/g,''))

// Only complete, subject-free requests can inherit the last answer. Keep
// named subjects, coding languages and appended instructions out of this set.
const related=/^(?:why(?: not)?(?:,? (?:tho|though|exactly))?|how does (?:it|this|that) work(?:,? though)?|(?:why )?is (?:it|this|that) important|what(?:'s| is) (?:it|this|that)|what about (?:it|this)|what else|go deeper|(?:give|show) (?:me )?(?:another|one more|a real-life) example)$/i
const rephrase=/^(?:explain (?:it|that|this) like (?:i'm|i am) (?:five|5)|(?:make (?:it|that)|in) (?:exactly )?\d{1,4} words)$/i
const translate=/^(?:translate (?:it|that|this) (?:to|into)|(?:say (?:it|that) )?in) (?:english|spanish|polish|french|german|russian|chinese|japanese|italian|portuguese)$/i
const readOnly=t=>!t.pins?.length&&!t.touched?.length&&
  (t.tools==null||(Array.isArray(t.tools)&&t.tools.every(tool=>['Read','Recall'].includes(tool?.name))))
const activeChat=t=>t?.route==='chat'&&!t.error&&!t.sample&&readOnly(t)
const brief=/^(?:explain why(?: not)?|(?:and )?then|again|more|yes|no|ok(?:ay)?|(?:a )?(?:dlaczego|czemu)(?: nie)?|(?:а )?почему(?: нет)?|¿?(?:y )?por qué(?: no)?|(?:und )?warum(?: nicht)?|(?:et )?pourquoi(?: pas)?|为什么|なぜ)$/iu
const acknowledgement=/^(?:ok(?:ay)?|i see|got it|i get it|understood|that helps|(?:that )?makes sense)(?:,? (?:thanks|thank you))?(?:[,.!… ]+|$)/i
const followText=p=>p.replace(/^(?:\.{2,}|…)\s*/u,'').replace(greeting,'').replace(acknowledgement,'').replace(greeting,'').replace(/^(?:now|wait)[,.!… ]+/i,'').replace(polite,'')
  .replace(/[.!?？。…]+$/u,'').replace(/,? please$/i,'').trim()
const aside=p=>!p.replace(greeting,'').replace(acknowledgement,'').replace(greeting,'')
// Only an omitted subject or a pronoun can refer to the prior explanation.
const simplify=/^(?:(?:explain|say|put|rephrase|rewrite|describe)(?: (?:it|that|this))? )?(?:more simply|in (?:(?:simple|simpler|plain) (?:words|terms|language)|plain english|(?:just |only |exactly )?(?:a|one|two|three|four|five|\d{1,2}) (?:short )?(?:sentences?|paragraphs?|lines?|bullet points?)))$/i
const dependent=(p,q)=>follow.test(q)||brief.test(q)||simplify.test(q)||aside(p)||/^[.?？…]+$/u.test(p)
const toolIntent=q=>network.test(q)||action.test(q)||surface.test(q)||codeCue(q)
// A request to review an edit needs the project even after general chat.
// Match the end of the question so “the changes in …” can name its own topic.
const changeReview=/\b(?:unsaved|uncommitted|pending) (?:edits?|changes?)\b|\b(?:last|previous|your|the) (?:edits?|changes?)$|\b(?:you|u) (?:(?:just|actually) )?(?:changed?|edited|updated|modified|fixed)$/i
const chatQuestion=q=>/^(?:why|how|what|when|where|can|would|could|does|do|is|are)\b/i.test(q)
  &&!toolIntent(q)&&!fileCue(q)&&!project.test(q.replace(/\b(?:it|this|these|here)\b/gi,''))
const correctionText=q=>q.match(/^(?:(?:no|actually|sorry)[,.… –—-]+)?i meant?[:, –—-]+([\p{L}\p{N} '-]{1,80})$/iu)?.[1]
function topicCorrection(q){
  // Check the subject separately so "I meant change..." remains an action.
  const body=correctionText(q)
  return !!body&&!toolIntent(body)&&!project.test(body)&&!/\breact\b/i.test(body)&&
    !/^(?:restart|reload|stop) (?:the )?(?:(?:dev|development|local|preview) )?(?:server|app|tests?|build)\b/i.test(body)
}
// Only a complete, subject-free clarification can inherit the chat route.
// In particular, stripping “and” must never admit an arbitrary instruction.
const shortReply=/^(?:(?:explain |(?:no|actually)[,.… –—-]+)?(?:the )?(?:first|second|last|other|this|that)(?: one| part)?|which (?:one|part|is better)|(?:i )?(?:still )?(?:don't|didn't) (?:get it|understand)|(?:any |more |a real )?examples?|more details?|clarify(?: that| this)?|explain again|be more specific|like what|you sure|huh)$/i
function clarification(q){
  const body=q.replace(/^(?:and|but|so|wait)[, ]+/i,'')
  return shortReply.test(body)||body!==q&&(follow.test(body)||brief.test(body)||related.test(body))
}
const reference=/\b(?:it|this|that|these|those|they|them|(?:first|second|last|other) (?:one|part))\b|^what (?:if|about|do u mean)\b|^(?:why|how|what) (?:is|does|do|if|so)$/i
// When history fills, keep “I meant gravity” over the superseded topic.
// “I meant the first one” still needs its original question.
function namedCorrection(prompt){
  const body=correctionText(followText(normalize(prompt)))
  return !!body&&!dependent(body,body)&&!reference.test(body)&&!clarification(body)&&!related.test(body)
}
function carriesTopic(prompt){
  const p=normalize(prompt),q=followText(p)
  return dependent(p,q)||related.test(q)||rephrase.test(q)||translate.test(q)||topicCorrection(q)||clarification(q)
    ||(reference.test(q)&&chatQuestion(q))
}

// Keep the subject of a chain within the four-exchange budget. Filtering the
// history first would join unrelated chats on either side of a workspace edit.
const anotherExample=prompt=>/^(?:give|show) (?:me )?(?:another|one more) example$/i.test(followText(normalize(prompt)))
function topicHistory(turns,avoidRepeat=false){
  const prior=[]
  let example,anchored=false
  for(let i=turns.length-1;i>=0&&activeChat(turns[i]);i--){
    const t=turns[i]
    if(aside(normalize(t.prompt)))continue
    const anchor=!carriesTopic(t.prompt)||(prior.length>=3&&namedCorrection(t.prompt))
    if(avoidRepeat&&!example&&!anchor&&(/\bexample\b/i.test(t.prompt)||/\b(?:imagine|picture|consider|for example|for instance)\b/i.test(t.answer.slice(0,400))))example=t
    if(anchor&&prior.length===4)prior.pop()
    if(prior.length<4)prior.push(t)
    if(anchor){anchored=true;break}
  }
  // Retain a previous example alongside the subject and two newest turns.
  if(example&&prior.length===4&&!prior.includes(example)){
    prior[anchored?2:3]=example
  }
  return prior
}

// Only a subject-free request immediately following a walkthrough can
// inherit its steps. This preserves evidence without scheduling a rerun.
const checkFollowUp=/^(?:what went wrong|(?:fix|diagnose|debug|repair) (?:it|that|this|the (?:issue|failure))|(?:retest|rerun)(?: it| that| this| the check)?|(?:try|run)(?: it| that| this| the check)? again)$/i

// When compacting a short follow-up, reserve space for both sides of
// the exchange. A long reply must not displace the question it answers.
export function workspaceTopic(prompt,history,room) {
  if (!history.length || prompt.length>240) return
  const p=normalize(prompt), q=followText(p)
  const review=/^why did (?:you|u) (?:do|change|edit|add|remove|pick|choose) (?:it|that|this|those|this file|that file|those changes)$/i
  const asksForEdit=s=>changeReview.test(s)||(review.test(s)&&/\b(?:file|changes)\b/.test(s))
  let editsOnly=asksForEdit(q)
  const checkOnly=!editsOnly&&!carriesTopic(p)&&!review.test(q)
  if (aside(p)||(!editsOnly&&namedCorrection(p))||(checkOnly&&!checkFollowUp.test(q))) return
  let latest,subject
  for (let i=history.length-1;i>0 && i>=history.length-24;i-=2) {
    const user=history[i-1], reply=history[i]
    if (user?.role!=='user'||reply?.role!=='assistant'||user.boundary||
        typeof user.content!=='string'||typeof reply.content!=='string') break
    // A review needs the most recent edit or undo, even after a topic switch.
    if (editsOnly&&!user.changed) continue
    const prior=normalize(user.content)
    if (!user.changed && aside(prior)) continue
    if (checkOnly&&!directJourney(user.content,'auto')) return
    const pair=[user,reply]
    latest ??= pair
    // A follow-up to a review must keep the actual change alongside its explanation.
    if (!user.changed&&asksForEdit(followText(prior))) { subject=pair; editsOnly=true; continue }
    if (user.changed || namedCorrection(prior) || !carriesTopic(prior)) { subject=pair; break }
  }
  if (!latest) return []
  const selected=subject && subject!==latest ? [...subject,...latest] : latest
  const cap=Math.min(650,Math.floor(Math.min(1320,room/6)/selected.length)-12)
  if (cap<32) return []
  return selected.map(m=>({role:m.role,content:clip(m.content,cap)}))
}

// A possessive ("my sister") or a request to create something ("make a
// packing list") is ambiguous. Require a concrete question, output or supplied
// input, and keep checking the entire message for workspace and web requests.
const question=/(?:^|[.,?!;] )(?:what'?s?|who|where|why|which|when|how|explain|describe|compare|teach me|quiz me|help me|plan|brainstorm|suggest|recommend|list|give me|tell me)\b/i
const writing=/\b(write|draft|compose|prepare|generate|create|make|put together|need|want|give me) (?:[\w'-]+ ){0,7}(?:poem|limerick|story|song|haiku|joke|speech|toast|letter|email|quiz|message|reply|note|invitation|essay|article|post|dialogue|summary|outline|ideas?|advice|plan|routine|schedule|itinerary|checklist|list|recommendation|recipe|guide|names?|slogans?|sentences?|paragraphs?|words|text|biography|tagline)\b/i
const constrained=/\b(?:your (?:answer|response|reply)|\d+[- ](?:sentences?|words?|paragraphs?|bullet points?))\b/i
const supplied=/^(?:say|translate|rewrite|rephrase|summari[sz]e|make this|turn|explain)\b[^:]{0,140}: +\S/i
const quantity=/\b(?:how (?:many|much|long|old|fast|far|tall|heavy)|what (?:percent(?:age)?|fraction|proportion|amount|number|distance|speed|time|is the (?:difference|ratio|total|sum|average|cost|price|length))|calculate|solve|evaluate)\b/i
const software=/\b(?:software|servers?|sites?|shell|parsers?|phones?|mobile|banners?|offline|interactive|templates?|features?|databases?|spreadsheets?|login|player|trackers?|planners?|generators?|editors?|commands?|cli|click\w*|render|export|upload\w*|download\w*|json|sql|pdf|csv|checkboxes|tick|drag|sync|persist\w*|editable|sortable|saves|reorder|uncheck|check off)\b/i
const destination=/\b(?:let me|let users|where i can|set reminders?|(?:into|to|in|on) (?:a new|(?:\w+ ){0,3}section))\b/i
const depends=/\b(?:earlier|above|previous|existing|attached|(?:last|same|first|other) one|last reply|unresolved|what happened|did you|did u|you did|again|broken|failed|failing|crash\w*|doesn't work|output|changes)\b/i

function standalone(request){
  if(depends.test(request)||software.test(request)||destination.test(request))return false
  let text=request
  const draft=request.match(writing)
  const math=quantity.test(request)&&/\d/.test(request)||/^what(?:'s| is) \d+(?:\.\d+)?\s*[+×÷*/^−]\s*\d/i.test(request)
  if(math){
    // A numeric fraction isn't a path. A word problem can supply its own
    // price and ask what's left "now" after giving the starting amounts.
    text=text.replace(/(\d)\/(?=\d)/g,'$1 ').replace(/\b(?:i|we|they|you) (?:save|add|run) (?=[$£€]?\d)/gi,'')
    const amounts=[...text.matchAll(/\d+(?:[.,]\d+)*/g)]
    if(amounts.length>=2){
      if(amounts[1].index<text.search(quantity))text=text.replace(/\bprice\b|\bnow[?.!]*$/gi,'')
      text=text.replace(/\b(?:it|this|these)\b/gi,'')
    }
  }else if(supplied.test(request)){
    text=text.replace(/^\w+ /i,'').replace(/\b(?:this|these|it)\b/gi,'')
  }else if(draft||constrained.test(request)&&/\b(?:write|draft|compose|respond|answer|provide)\b/i.test(request)){
    // Only the verb governing the requested content may be exempted.
    if(draft)text=text.slice(0,draft.index)+text.slice(draft.index+draft[1].length)
    text=text.replace(/\b(?:make sure|style guide)\b/gi,' ')
  }else{
    if(request.split(' ').length<3||!question.test(request))return false
    if(/\b(?:that|those|them)\b/i.test(request))return false
    text=text.replace(/\b(?:(?:electric(?:al)?|alternating|direct) current|source of)\b/gi,'')
      .replace(/\bwhat does it mean (?:if|when)\b/i,'what if')
      .replace(/^((?:how|why) (?:do|does) [\p{L} -]{1,48}) create /iu,'$1 ')
  }
  if(!math&&/\b(?:about|from|using|of|explain|make) (?:that|them|those)\b/i.test(request))return false
  text=text.replace(/[.!?] (?:make|explain|keep) it\b/i,' ')
    .replace(/\b(?:my|our)\b/gi,'')
  return !project.test(text)&&!toolIntent(text)
}

export function isConversation({prompt,mode='auto',pins=[],web='off'},previous){
  if(mode==='chat')return true
  if(!['auto','fast','ask'].includes(mode)||pins.length||web==='on'||!prompt||prompt.length>1800)return false
  const p=normalize(prompt)
  const bare=p.replace(greeting,'')
  if(!bare)return !!p
  const request=bare.replace(polite,'')
  // Context-dependent replies must stay on the preceding route. In particular,
  // “Tell me more” also matches the broad “tell me” prefix below.
  const afterChat=activeChat(previous)
  const q=followText(p)
  if(changeReview.test(q)||fileCue(p))return false
  if(dependent(p,q))return afterChat
  if(afterChat&&(related.test(q)||rephrase.test(q)||translate.test(q)||topicCorrection(q)||clarification(q)||chatQuestion(request)))return true
  if(/^(?=.*\d)(?=.*[+*/%×÷^−-])[\d ()+*/.,=?%×÷^−-]{3,72}$/.test(request))return true
  if(codeCue(p)||checkFollowUp.test(q))return false
  if(standalone(request))return true
  if(network.test(p)||project.test(p)||surface.test(p)||action.test(request))return false
  if(/\b(?:that|above|previous|last reply|earlier|again|what happened|the changes|the result|the output|more about them)\b/i.test(p))return false
  return plain.test(request)
}

// Earlier builds sent every turn through the workspace. An untagged general
// question may have read starter files. Never import edits or web results.
const legacyCandidate=t=>t&&!t.route&&!t.error&&!t.sample&&!!t.answer&&readOnly(t)
export function withRoutes(turns){
  const result=[]
  let previous
  for(const turn of turns){
    const row=legacyCandidate(turn)?{...turn,route:isConversation(turn,previous)?'chat':'workspace'}:turn
    result.push(row)
    if(!previous||!activeChat(row)||!aside(normalize(row.prompt)))previous=row
  }
  return result
}

// Extend only a chain of follow-ups. A legacy reply must be safe to classify
// as chat after a chat turn. Verify the resulting chain forward from its
// subject before trusting it. Never reclassify an entire old project history.
export function conversationHistory(turns,limit=10){
  if(!Number.isSafeInteger(limit)||limit<1)return []
  const recent=turns.slice(-limit)
  if(turns.length>limit){
    let remainingLegacy=64,pending
    for(let i=turns.length-1;i>=0;i--){
      const t=turns[i]
      if(typeof t?.prompt!=='string'||typeof t.answer!=='string')break
      if(!activeChat(t)){
        if(!remainingLegacy||!legacyCandidate(t)||!isConversation(t,{route:'chat'}))break
        remainingLegacy--
      }
      if(carriesTopic(t.prompt)){
        if(i>turns.length-limit||!namedCorrection(t.prompt))continue
        // An untagged correction still needs a verified chat predecessor.
        if(!activeChat(t)){pending??=t;continue}
      }
      if(i<turns.length-limit){
        if(pending&&limit>1)recent[0]=pending
        if(limit===1||pending)recent.unshift(t)
        else recent[0]=t
      }
      break
    }
  }
  const routed=withRoutes(recent)
  // Drop asides after finding the boundary. "Thanks" alone should never
  // switch the next "why?" from an edit or a web result to an empty chat.
  const current=routed.slice(Math.max(routed.length-limit,routed.findLastIndex(t=>!activeChat(t))+1))
  const topical=current.filter(t=>!aside(normalize(t.prompt)))
  // An opening greeting alone has no project task to return to.
  return !topical.length&&current.length===turns.length?current:topical
}

const word=/[\p{L}\p{N}]/u
export const countWords=text=>text.trim().split(/\s+/u).filter(s=>word.test(s)).length

function targetWords(prompt){
  const matches=[...prompt.matchAll(/(?:^|[\s(])(\d{1,4}|1,000)(?:\s+|-)words?\b/gi)]
  if(matches.length!==1)return 0
  const m=matches[0], wanted=Number(m[1].replace(',',''))
  const before=prompt.slice(0,m.index).trim(), after=prompt.slice(m.index+m[0].length).trim()
  if(!wanted||wanted>1000||/\b(?:about|around|roughly|under|within|at least|at most|up to|no more than|less than|approximately|approx|fewer than|more than|nearly|between|maximum|minimum|circa|or|to|and)\b[.,:]*$/i.test(before))return 0
  if(/^(?:or (?:fewer|less|more)|each|per|maximum|minimum|max|min|approximately)\b/i.test(after))return 0
  if(!/\b(?:in|exactly|precisely|only|using|write|give me|make (?:that|it))\s*$/i.test(before) &&
     !(/\b(?:write|give me|compose|provide)\b/i.test(before)&&/-word/i.test(m[0])&&
       /^(?:reply|summary|essay|story|answer|paragraph|explanation|article)\b/i.test(after)))return 0
  return wanted
}

// Keep the last sentence (or at most 36 words) editable. Once emitted, text is
// immutable. A revision can never overwrite words the user has already seen.
function stablePrefix(text,wanted){
  const limit=wanted-Math.min(14,Math.ceil(wanted/2))
  let end=0,n=0
  for(const token of text.matchAll(/\S+\s+/gu)){
    if(word.test(token[0]))n++
    if(n>limit)break
    if(n<=wanted-36||/[.!?。！？]["'”’)]*\s+$/u.test(token[0]))end=token.index+token[0].length
  }
  return text.slice(0,end).trimEnd()
}

const complete=/[.!?]["'”’)]*$/u
const sentences=new Intl.Segmenter('en',{granularity:'sentence'})
const needsPrevious=/^(?:It|Its|This|These|They|Their|Those|Such|That|Both|Instead|Then|But|And|So|Thus|Therefore|Consequently|However|For example|For instance|As a result|In contrast|In turn|In other words)\b/i
function explanation(prompt,wanted){
  if(wanted<45||wanted>250)return false
  const request=prompt.trim().replace(greeting,'').replace(polite,'')
  return /^(?:explain|describe|what is|how does)\b/i.test(request) &&
    !/\b(?:sentences?|paragraphs|steps?|story|dialogue|headings?|narrative|language|spanish|german|polish|french|russian|chinese|japanese|italian|hindi|arabic|portuguese)\b|[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/iu.test(request)
}

// Only change the length of an unambiguous, terminal draft request. Keep
// numbers in the subject, examples, saved prompt and later turns intact.
function draftRequest(prompt,wanted){
  return prompt.replace(/(\b(?:in|using)\s+(?:(?:exactly|precisely|only)\s+)?)\d{2,3}(?=\s+words[?!.]*\s*$)/i,
    (_,lead)=>lead+Math.round(wanted*1.55))
}

// A process explanation often introduces the mechanism after the setup.
// Keep that sequence together, including during any last-sentence repair.
const processOpening=(prompt,wanted)=>/\bhow\b/i.test(prompt)?Math.ceil(wanted*.6):0

// Only the first quarter can stream unconditionally. When choosing sentences,
// retain the whole sentence containing its last word, independent of chunk size.
function opening(text,wanted){
  let left=Math.ceil(wanted/4)
  for(const token of text.matchAll(/\S+/gu)){
    if(word.test(token[0]) && --left===0)return text.slice(0,token.index+token[0].length)
  }
  return text.trimEnd()
}

// Bounded subset sum. Track whether the last sentence was kept, so a sentence
// that refers back never starts after a cut. Prefer fewer gaps, then earlier text.
const qualification=/\p{N}|\b(?:no|never|not|cannot|unless|except|only|however|although|but|may|warning)\b|n['’]t\b/iu
function selectSentences(text,wanted,prompt){
  const parts=[]
  for(const {segment} of sentences.segment(text)){
    if(parts.length===64)return text
    if(parts.length && /\b(?:Dr|Mr|Mrs|Ms|Prof|St|vs|e\.g|i\.e|(?:[A-Z]\.)+[A-Z])\.\s*$/u.test(parts.at(-1)))parts[parts.length-1]+=segment
    else parts.push(segment)
  }
  if(parts.length && !complete.test(parts.at(-1).trimEnd()))parts.pop()
  if(!parts.length || parts.some(p=>!complete.test(p.trimEnd())))return text
  let used=0,first=0
  const minimum=processOpening(prompt,wanted)||wanted/4
  while(used<minimum && first<parts.length)used+=countWords(parts[first++])
  const cap=Math.max(used,wanted+Math.min(32,Math.ceil(wanted*.4)))
  const requested=terms(prompt)
  for(const key of terms(parts.slice(0,first).join('')))requested.delete(key)
  let kept=new Map([[used,{mask:0n,gaps:0}]]), skipped=new Map()
  function record(map,size,choice){
    const old=map.get(size)
    if(!old||choice.gaps<old.gaps||(choice.gaps===old.gaps&&choice.mask>old.mask))map.set(size,choice)
  }
  for(let i=first;i<parts.length;i++){
    const words=countWords(parts[i]),dependent=needsPrevious.test(parts[i])
    let required=qualification.test(parts[i])
    for(const key of terms(parts[i]))if(requested.delete(key))required=true
    const next=new Map(),skip=new Map(),bit=1n<<BigInt(parts.length-i-1)
    for(const pool of [kept,skipped])for(const [size,choice] of pool){
      if(!required)record(skip,size,choice)
      if(size+words<=cap && (!dependent||pool===kept))
        record(next,size+words,{mask:choice.mask|bit,gaps:choice.gaps+Number(pool===skipped)})
    }
    kept=next
    skipped=skip
  }
  for(const [size,choice] of skipped)record(kept,size,choice)
  if(!kept.size)return text
  let best=kept.keys().next().value
  for(const size of kept.keys()){
    const diff=Math.abs(size-wanted)-Math.abs(best-wanted)
    if(diff<0||(!diff&&size<best))best=size
  }
  const {mask}=kept.get(best)
  return parts.filter((_,i)=>i<first||(mask&(1n<<BigInt(parts.length-i-1)))).join('').trimEnd()
}

// If the first draft missed the count, consider one complete sentence or a
// complementary pair for a replacement ending. Never truncate a candidate.
const common=new Set('a an the and or that this these it their its than each how what which where when through with without upon from into are were was for also both can could will would should have has had more many other one every using such make example instance'.split(' '))
const terms=text=>new Set((text.toLowerCase().match(/[a-z]{3,}/g)||[]).filter(s=>!common.has(s)).map(s=>s.replace(/(?:ing|ed|s)$/,'')))
const overlap=(a,b)=>[...a].filter(s=>b.has(s)).length
function candidate(line){
  if(!/^\p{Lu}/u.test(line)||!complete.test(line)||/[.!?]\s+\p{Lu}|[|#*_<>]|\.\.\.|\(\d+ words?\)/iu.test(line))return false
  if(/^(?:It|These|This|Those|They|And|But|So|Also|Thus|Therefore|Finally|Overall|Moreover|Furthermore|In conclusion|In summary|Option|Sentence|Here are|Here is)\b/i.test(line))return false
  if(/\b(?:a|an|the|of|to|from|into|and|or|but|by|for|with|such as|which|through|that|because|whose|between|including|except|among|(?:from|with|through|into|the|an?) [a-z]+ing)[.!?]["'”’)]*$/i.test(line))return false
  if(/\b(?:at all times|ever again|in every way|in many ways|all around us|day after day|in our lives|every single day|of all time|as we know it|and so on)\b|\b([a-z]+(?: [a-z]+){0,2}) \1\b/i.test(line))return false
  return countWords(line)>=4
}
function revision(text,count,prefix,connected=false){
  const before=prefix.split(/(?<=[.!?])\s+/).map(terms)
  const context=connected?terms(prefix):null
  const choices=text.split(/\r?\n/).map(s=>s.trim()).filter(candidate).slice(0,6)
    .map(line=>({line,size:countWords(line),keys:terms(line)}))
    .filter(c=>c.keys.size>=2 && !before.some(b=>overlap(c.keys,b)/c.keys.size>=.75))
    .filter(c=>!context||context.size<4||(!needsPrevious.test(c.line)&&overlap(c.keys,context)>0))
  const single=choices.find(c=>c.size===count)
  if(single)return single.line
  for(const [i,a] of choices.entries())for(const b of choices.slice(i+1)){
    if(a.size+b.size!==count||/^(?:For example|For instance)\b/i.test(b.line))continue
    if(a.line.split(/\s/)[0]===b.line.split(/\s/)[0])continue
    const shared=overlap(a.keys,b.keys)
    if(shared>0 && shared/Math.min(a.keys.size,b.keys.size)<.6)return a.line+' '+b.line
  }
}

function lengths(n){
  const half=Math.floor(n/2)
  if(n<12)return [n,n-1,n+1,n]
  const short=[half-2,half-1,n-half,n-half+1,n-half+2]
  return [n,...(n<=23?short:n<=28?short.slice(1):short.slice(1,4))]
}

// Fit one repair call to real sentence boundaries. Prefer an addition, then
// the shortest replaceable tail. Never splice the middle to fit a new ending.
function endingSlots(text,wanted,shown,prompt){
  const slots=[],requested=terms(prompt)
  const minimum=processOpening(prompt,wanted)
  const cuts=[...sentences.segment(text)].map(s=>s.index).slice(1).reverse()
  for(const end of [text.length,...cuts]){
    const prefix=text.slice(0,end).trimEnd()
    const gap=wanted-countWords(prefix)
    if(gap>36||gap>wanted-minimum||!prefix.startsWith(shown))break
    const tail=text.slice(end)
    if(qualification.test(tail))break
    if(gap<4||!complete.test(prefix))continue
    const dropped=terms(tail),kept=terms(prefix)
    if([...requested].some(key=>dropped.has(key)&&!kept.has(key)))break
    slots.push({prefix,gap})
    if(slots.length===5)break
  }
  return slots
}

export async function converse({model,prompt,history=[],contextSize,signal,emit,infer,correction=true}){
  const wanted=targetWords(prompt)
  const exact=wanted>0
  const mayRevise=exact && correction && !/\b(?:list|poem|lyrics|code|quote|translat\w*|haiku|song|verbatim|bullet)\b/i.test(prompt)
  const spare=mayRevise && explanation(prompt,wanted)
  const turns=withRoutes(history)
  const followUp=carriesTopic(prompt)
  const distinct=followUp&&anotherExample(prompt)
  const prior=followUp?topicHistory(turns,distinct):turns.filter(activeChat).slice(-4).reverse()
  const continuing=followUp&&prior.length>0
  const system='You are Vela. Answer the user directly, in their language. This is a general conversation with no access to files or tools.'+
    (continuing&&distinct?' Choose a different real-world example of the same concept. Avoid reusing previous examples or analogies.':'')+
    (continuing?' The latest message is a follow-up to your immediately preceding answer. Explain the relevant point from that discussion. If several meanings are plausible, ask one short question about that topic. Do not invent a new subject.':'')+
    (continuing&&/^(?:and |but |so )?why(?: not)?$/i.test(followText(normalize(prompt)))&&targetWords(prior[0].prompt)?
      ' Explain the causes behind the subject itself. Do not discuss your word count, formatting, or why you answered.':'')+
    (spare?' Draft one coherent paragraph of about '+Math.round(wanted*1.45)+' words, including spare detail. An editor will select whole sentences to meet the requested length. Lead with the key idea and explain how it works through a concrete example. Aim for '+Math.round(wanted*.13)+' natural sentences of varied lengths. Name each subject clearly. Keep later details self-contained. Avoid repetition, lists, headings and word counts.':
      exact?' Write exactly '+wanted+' whitespace-separated words of plain prose. Omit a title, preamble, or word count.':'')
  const max=exact?Math.min(4096,100+wanted*4):3072
  // Keep the entire request, including instructions at its end. Drop old turns
  // first and flag oversize requests rather than silently changing the question.
  const request=spare?draftRequest(prompt,wanted):prompt
  let room=(contextSize||24576)-max-bytes(system)-bytes(request)-512
  if(room<0)throw Error('The full request exceeds the available chat context. Shorten it or select a larger context.')
  const messages=[{role:'user',content:request}]
  for(const [i,t] of prior.entries()){
    const user=clip(t.prompt,1100),answer=clip(t.answer,continuing&&!i?4200:1750)
    room-=bytes(user)+bytes(answer)
    if(room<0)break
    messages.unshift({role:'user',content:user},{role:'assistant',content:answer})
  }
  messages.unshift({role:'system',content:system})
  let draft='',sent='',last=-Infinity
  const notify=text=>emit({type:'status',text})
  const send=text=>{
    signal?.throwIfAborted()
    if(text.length>sent.length){
      emit({type:'text',delta:text.slice(sent.length)})
      sent=text
    }
    last=Date.now()
  }
  signal?.throwIfAborted()
  const result=await infer(model,messages,{max,signal,contextSize,notify,
    delta:piece=>{
      draft+=piece
      if(Date.now()-last>=38){
        const text=draft.trimStart()
        send(spare?opening(text,wanted):mayRevise?stablePrefix(text,wanted):text.trimEnd())
      }
    }})
  signal?.throwIfAborted()
  let text=result.text.trim()
  const draftWords=countWords(text)
  if(spare && draftWords>wanted){
    const selected=selectSentences(text,wanted,prompt)
    if(selected.startsWith(sent))text=selected
  }
  const actual=countWords(text)
  emit({type:'usage',stats:{...result.stats,words:actual,...(exact?{targetWords:wanted}:{}),...(actual!==draftWords?{draftWords}:{})}})
  if(mayRevise && actual!==wanted && result.stats?.stop!=='length' && Math.abs(actual-wanted)<=Math.max(4,Math.min(32,wanted*.4))){
    const append=actual<=wanted-12 && complete.test(text) &&
      /\b(?:explain|explanation|define|describe|teach|compare|how|what|why)\b/i.test(prompt) &&
      !/\b(?:no examples?|without|avoid|summary|summari[sz]e|story|narrative|only|do not|don't)\b/i.test(prompt)
    const slots=spare?endingSlots(text,wanted,sent,prompt):[]
    const prefix=spare?slots[0]?.prefix:append?text:stablePrefix(text,wanted)
    const target=prefix?wanted-countWords(prefix):0
    if(target>=(spare?4:5) && target<=36 && prefix.startsWith(sent) && complete.test(prefix) && (spare||append||text.slice(prefix.length).trim())){
      if(!spare)send(prefix)
      notify('Checking the '+wanted+'-word answer')
      const sizes=spare?[...new Set([...slots.map(s=>s.gap),...lengths(target).filter(n=>n>=4)])].slice(0,5):lengths(target)
      const rewrite=[
        {role:'system',content:'Write natural, precise ending options in the same language as the passage. Use complete standalone sentences. Preserve meaning and factual accuracy. No labels, bullets, numbers, counts or commentary.'},
        {role:'user',content:spare?'Draft: '+JSON.stringify(text)+'\nWrite '+sizes.length+' alternative closing sentences, one per line. Each must add a concrete detail linked to the main subject. Reuse a key term from the draft, without repeating a claim. Use exactly '+sizes.join(', ')+' words respectively.':
          'Passage: '+JSON.stringify(prefix)+(append?'\nIllustrate the idea with one concrete everyday example.':'\nIdeas to conclude with: '+JSON.stringify(text.slice(prefix.length).trim()))+
          '\nGive '+sizes.length+' different sentences, one per line. Aim for roughly '+sizes.join(', ')+' words respectively. Each sentence must work alone. Use different subjects and connected details about the same example, so two lines could also read naturally together. Prefer clear meaning over length. No repetition, padding or vague claims.'}
      ]
      try{
        const second=await infer(model,rewrite,{max:144,signal,contextSize,notify,delta:()=>{}})
        signal?.throwIfAborted()
        for(const slot of spare?slots:[{prefix,gap:target}]){
          const ending=revision(second.text,slot.gap,slot.prefix,spare)
          if(ending){text=slot.prefix+' '+ending;break}
        }
        emit({type:'usage',stats:{...second.stats,words:countWords(text),targetWords:wanted,correction:true,acceptedCorrection:countWords(text)===wanted}})
      }catch{
        signal?.throwIfAborted()
        notify('Keeping the original response')
      }
    }
  }
  send(text)
  return text
}


