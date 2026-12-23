import {projectTarget} from '../project-target.mjs'
const modes=['quest','race','platform','arena']
const themes={
  grove:'grove|forest|woods?|woodland|jungle|meadow|garden|trees',
  dunes:'dunes?|desert|sandy|canyon',
  frost:'frosty?|ice|icy|winter|snowy|arctic|glacier',
  neon:'neon|cyberpunk|synthwave|futuristic',
  coast:'coast(?:al)?|beach|islands?|ocean|tropical|seaside',
  lunar:'lunar|moon|outer space|space|mars'
}
const avatars=['fox','robot','pilot','rover']
const colors={red:'#ed4850',blue:'#3693ff',green:'#26bc81',pink:'#ff73b6',orange:'#ff8847',purple:'#9666ed',yellow:'#ffd550',cyan:'#4be2ec',white:'#ffffff',black:'#222238'}
const names={grove:'Clover',dunes:'Amber',frost:'Glacier',neon:'Prism',coast:'Coral',lunar:'Orbit'}
const suffix={quest:'Trail',race:'Rush',platform:'Leap',arena:'Guard'}
const clean=(s,n)=>typeof s==='string'?Array.from(s.normalize('NFKC').replace(/[^\p{L}\p{N} .'!:-]/gu,'').trim()).slice(0,n).join('').trim():''

export function normalize(input){
  const s=typeof input==='string'?JSON.parse(input):input
  if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Expected a game design object.')
  const pick=(key,values,fallback=values[0])=>values.includes(s[key])?s[key]:fallback
  const num=(key,min,max,base)=>{
    const raw=s[key],v=typeof raw==='string'&&raw.trim()?Number(raw):raw
    return Number.isFinite(v)?Math.max(min,Math.min(max,key==='speed'?v:Math.round(v))):base
  }
  const mode=pick('mode',modes),theme=pick('theme',Object.keys(themes)),arena=mode==='arena'
  return {
    mode,theme,title:clean(s.title,40)||names[theme]+' '+suffix[mode],
    seed:num('seed',1,2147483647,1),levels:num('levels',1,5,3),
    difficulty:pick('difficulty',['normal','easy','hard']),target:num('target',3,12,6),
    enemies:num('enemies',arena?1:0,8,arena?4:2),speed:num('speed',.75,1.4,1),
    health:num('health',1,6,3),time:num('time',0,300,0)?num('time',30,300,0):0,
    color:typeof s.color==='string'&&/^#[a-f\d]{6}$/i.test(s.color)?s.color.toLowerCase():'#ff914f',
    collectible:clean(s.collectible,16)||'stars',avatar:pick('avatar',avatars,mode==='race'?'pilot':'fox'),
    weather:pick('weather',['clear','rain','snow']),sound:s.sound!==false,dash:s.dash!==false,doubleJump:s.doubleJump===true
  }
}

const words=p=>String(p??'').slice(0,8000).toLowerCase().trim().replace(/[\s-]+/g,' ')
const request=/^(?:(?:hey|please|pls|plz|vela|(?:can|could|will|would) (?:you|u)|let['’]?s)[ ,]+)*(?:make|build|create|generate|design|develop|code|give me|write|craft|do|mkae|buidl|creat|crate|i (?:want|need)|i['’]?d (?:like|love)|id want)\b/
export function intent(prompt){
  const p=words(prompt)
  if(!request.test(p)||!/\b(?:3 ?d|three dimensional)\b/.test(p))return null
  if(/\b(?:site|websites?|webpage|web page|web app|landing|portfolio|blog|store|wiki|dashboard|apps?|application|launcher|editor|engine|tutorial|guide|instructions|plan|ideas?|advice|how to|explain|instead of|don['’]?t|not|2 ?d|mockup|concept|assets?|model|logo|menu|prompt|trailer|video|animation|screenshot|review|example of)\b/.test(p))return null
  if(/\b(?:3 ?d|three dimensional) (?:rainy |snowy |sunny )?race(?: with (?:\d+|\w+) rivals)?[.!?]?$/.test(p))return 'race'
  if(!/\b(?:game|games|gmae|gaem|gam|racer|platformer|platfomer|plataformer|shooter|obby|collectathon|playable|parkour|treasure hunt|kart racer|adventure|quest)\b/.test(p))return null
  if(/\b(?:racing|racer|karting|race|go kart|driving game|racecar)\b/.test(p))return 'race'
  if(/\b(?:platform(?:er|ing)?|platfomer|plataformer|parkour|obstacle course|obby|jumping game)\b/.test(p))return 'platform'
  if(/\b(?:arena|shooter|shooting|survival|battle|combat|defend|defense|fighting)\b/.test(p))return 'arena'
  if(/\b(?:quest|adventure|explor(?:e|ation)|treasure hunt|scavenger hunt|collect(?:or|athon|ing)?|pick up)\b/.test(p))return 'quest'
  return null
}

const numbers=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve']
const opponents='enemies|enemy|bots?|drones?|rivals?|opponents?|sentries'
function parse(prompt,previous){
  const s=previous?normalize(previous):{mode:intent(prompt)??'quest'}
  let p=String(prompt??'').trim().slice(0,8000),hits=0
  if(!previous){
    let h=2166136261
    for(const c of words(p))h=Math.imul(h^c.codePointAt(0),16777619)
    s.seed=(h>>>0)%2147483647+1
  }
  p=p.replace(/\b(?:called|named|titled|(?:re)?name (?:it|the game)(?: to)?|title(?: it| to|:))\s+["“']([^"”']+)["”']|\b(?:called|named|titled|(?:re)?name (?:it|the game)(?: to)?|title(?: it| to|:))\s+([\w][\w .'-]*?)(?=,|[.!?]?$| (?:with|and|in|featuring) )/i,(_,a,b)=>{
    s.title=a||b;hits++;return ' '
  })
  p=words(p).replace(new RegExp('\\b('+numbers.join('|')+')\\b','g'),n=>numbers.indexOf(n))
  const take=(pattern,fn)=>{
    p=p.replace(new RegExp('\\b(?:'+pattern+')\\b','g'),(match,...args)=>{
      hits++
      fn(match,...args)
      return ' '
    })
  }
  const set=(key,v)=>()=>{s[key]=v}
  take('seed[: ]+(\\d+)',(_,n)=>s.seed=+n)
  take('(\\d+) (levels?|stages?|'+opponents+'|hearts?|hp|lives|health|seconds?|secs?|minutes?|mins?)',(_,n,unit)=>{
    if(/^(level|stage)/.test(unit))s.levels=+n
    else if(/^(enem|bot|drone|rival|opponent|sentr)/.test(unit))s.enemies=+n
    else if(/^(sec|min)/.test(unit))s.time=+n*(unit.startsWith('m')?60:1)
    else s.health=+n
  })
  take('(?:(\\d+) )?(stars|crystals|gems|coins|tokens|orbs|rings|diamonds|shards|keys|pearls|hearts|acorns|berries|pickups|collectibles|checkpoints)',(_,n,unit)=>{
    if(n)s.target=+n
    if(!['pickups','collectibles','checkpoints'].includes(unit))s.collectible=unit
  })
  take('target[: ]+(\\d+)|(\\d+) gates',(_,n,g)=>s.target=+(n||g))
  take('(?:no|without|remove|disable) (?:any |all |the )?(?:'+opponents+')',set('enemies',0))
  take('untimed|(?:no|without|remove|disable|turn off) (?:the )?(?:timer|time limit)',set('time',0))
  take('speed[: ]+(\\d+(?:\\.\\d+)?)x?|(\\d+(?:\\.\\d+)?)x speed',(_,a,b)=>s.speed=+(a||b))
  take('faster|slower|speed up|slow down|fast|slow',m=>s.speed=Math.round(((s.speed??1)+(/^(slow)/.test(m)?-.15:.15))*100)/100)
  take('easy|easier|normal|hard|harder|difficult|challenging',m=>s.difficulty=m.startsWith('ea')?'easy':m==='normal'?'normal':'hard')
  take('(?:clear|no|remove|without|disable|turn off) (?:the )?(?:rain|snow|weather)|sunny|clear skies',set('weather','clear'))
  take('rain(?:y|ing)?|snow(?:y|ing)?',m=>{
    s.weather=m.startsWith('rain')?'rain':'snow'
    if(!previous&&m==='snowy')s.theme='frost'
  })
  for(const [theme,pattern] of Object.entries(themes))take(pattern,set('theme',theme))
  take(avatars.join('|'),m=>s.avatar=m)
  p=p.replace(/#[\da-f]{6}\b/g,m=>{hits++;s.color=m;return ' '})
  take(Object.keys(colors).join('|'),m=>s.color=colors[m])
  take('(?:no |without |disable |turn off |remove |enable |turn on )?(?:the )?(sound(?: effects)?|audio|dash(?:ing)?|double ?jump(?:ing)?)(?: on| off)?', (m,k)=>{
    s[k.startsWith('dash')?'dash':k.startsWith('double')?'doubleJump':'sound']=!(/^(no |without |disable |turn off |remove )| off$/.test(m))
  })
  take('mute|unmute',m=>s.sound=m==='unmute')
  return {design:normalize(s),hits,rest:p}
}

export function basicDesign(prompt,previous){
  return parse(prompt,previous).design
}

export function hasEdit(prompt){
  const p=words(prompt)
  if(!p||p.includes('?'))return false
  if(new RegExp('^(?:'+numbers.join('|')+'|\\d+) (?:'+opponents+')[.!]?$').test(p))return true
  if(/^(?:please )?(?:give me|make) a (?:rainy|snowy|sunny) race[.!]?$/.test(p))return true
  if(!/^(?:please |pls )?(?:make|change|set|turn|add|give|use|switch|remove|enable|disable|rename|name|title|slow|speed|mute|unmute|no)\b/.test(p))return false
  if(/\b(?:disable|remove|no|turn off)\b(?! (?:the |any |all )?(?:rain|snow|weather|timer|time limit|enemies|bots?|drones?|rivals?|opponents?|sentries|sound|audio|dash|double jump)\b)/.test(p))return false
  const {hits,rest}=parse(prompt)
  return !!hits&&!rest.replace(/\b(?:please|pls|make|change|set|turn|add|give|use|switch|it|a little|a bit|slightly|a|an|the|my|this|game|to|on|in|and|me|with|for|theme|weather|avatar|color|colour|difficulty|player|car|timer|time limit|per level|per stage|hero|into|as)\b/g,'').replace(/[\s,.!:]/g,'')
}

export function gameAction(prompt,mode){
  if(typeof prompt!=='string'||prompt.length>8000||!['auto','fast','deep'].includes(mode))return
  const p=words(prompt)
  if(/\b(?:multiplayer|co op|online|fps|first person|server|open world|mmorpg|unreal|unity|godot|blender|three\.js|roblox|web search|research|tutorial|code only|exact copy|recreat\w*|clone|replica|replicate)\b/i.test(p))return
  const kind=intent(prompt)
  if(kind){
    const target=projectTarget(prompt)
    if(target&&target!=='browser'&&target!=='windows')return
    if(/\b(?:multiplayer|split screen|two players?|2 players?|pvp|leaderboards?|inventory|save system|boss(?:es)?|weapons?|crafting|puzzles?|sandbox|rpg|vr|tower defense|babylon(?:\.js)?|webgpu)\b/.test(p))return
    if(kind!=='platform'&&/\bdouble jump\b/.test(p))return
    if(kind==='race'&&/\b(?:laps?|dash|collect\w*|jump\w*)\b/.test(p))return
    if(kind==='arena'&&/\b(?:no|without) (?:any )?(?:enemies|bots|drones|opponents)\b/.test(p))return
    const styles=[...avatars,...Object.keys(colors),...Object.values(themes)].join('|')
    if(new RegExp('\\b(?:no|without) (?:a |an |the )?(?:'+styles+')\\b').test(p))return
    return 'new'
  }
  if(/^(?:please )?(?:play ?test|test|check|retest) (?:my |the |this )?(?:3 ?d )?game(?: again)?[!.]?$/.test(p))return 'test'
  if(hasEdit(prompt))return 'edit'
}
export function fitsGame(action,files){
  return action==='new'?files.length===0:!!action&&files.includes('game-design.json')&&files.includes('game.js')&&files.includes('index.html')
}
