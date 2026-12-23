import { transformSync } from 'esbuild'
import { SourceMap } from 'node:module'

// Only reason about a final, plain object return from a named function.
// esbuild strips comments and TS annotations. Bail out on syntax we can't
// confidently delimit, including computed names, methods and mixed spreads.
const name = /^[a-zA-Z_$][\w$]{0,62}$/
const strings = /"[^"]*"|'[^']*'/g
const access = /(?<![\w$.])([\w$]+)\.([\w$]+)/g
const loader = {js:'jsx', jsx:'jsx', mjs:'js', cjs:'js', ts:'ts', mts:'ts', cts:'ts', tsx:'tsx'}

function literal(body, arg) {
  const keys = new Map()
  let spread = -1, start = 0, depth = 0
  for (let i=0; i<=body.length; i++) {
    const c=body[i] ?? ','
    if ('({['.includes(c)) depth++
    if (')}]'.includes(c)) depth--
    if (depth < 0) return
    if (depth || c!==',') continue
    const entry=body.slice(start,i).trim()
    start=i+1
    if (entry==='...'+arg && arg) {
      if (spread!==-1) return
      spread=keys.size
    } else if (entry) {
      const key=entry.split(':',1)[0].trim()
      if (!name.test(key) || key==='__proto__' || keys.has(key) || keys.size>=32) return
      keys.set(key,entry)
    }
  }
  if (!depth && keys.size) return { keys, spread }
}

function normalize(source,language,mapping) {
  const {code,map}=transformSync(source,{loader:language, logLevel:'silent', legalComments:'none',
    supported:{'template-literal':false}, sourcemap:mapping?'external':false, sourcesContent:false})
  return {lines:code.split('\n'),mapping:map && new SourceMap(JSON.parse(map))}
}

function inspect(source, language, withMap=false) {
  const {lines,mapping}=normalize(source,language,withMap), functions=new Map()
  for (let i=0; i<lines.length; i++) {
    const sig=/^(?:export (?:default )?)?(?:async )?function (\w+)\((.*)\) \{$/.exec(lines[i])
    if (!sig) continue
    const id=sig[1], arg=sig[2].split(/[, =]/,1)[0]
    if (!name.test(id) || (arg && !name.test(arg))) continue
    const from=i+1
    while (++i<lines.length && lines[i]!=='}') {}
    if (i===lines.length || functions.size>=64) break
    const raw=lines.slice(from,i).join('\n')
    // Discard ambiguous regexes, escapes and templates before masking simple
    // strings. Avoid nested scopes, including shadowed callback parameters.
    if (/[\x60/\\]/.test(raw)) continue
    const body=raw.replace(strings,'#')
    if (/\b(?:function|class)\b|=>/.test(body)) continue
    const pos=body.lastIndexOf('\n  return ')+1
    const last=body.slice(pos)
    if (!last.startsWith('  return ') || !last.endsWith(';')) continue
    const value=last.slice(9,-1)
    // Unknown early returns might be distinct union variants or projections.
    const previous=body.slice(0,pos)
    if ([...previous.matchAll(/\breturn\b([^;]*)/g)].some(r=>r[1].trim()!==arg)) continue
    const object=value.startsWith('{') && value.endsWith('}')
      ? literal(value.slice(1,-1),arg) : undefined
    const preserves=!!arg && (value===arg || object?.spread>=0)
    if (!preserves && !object) continue
    const reads=new Set()
    for (const match of body.matchAll(access))
      if (match[1]===arg) reads.add(match[2])
    functions.set(id,{arg,object,preserves,reads,line:i-last.split('\n').length})
  }
  return {functions,mapping}
}

// Keep only changes to a previously preserving update. An omitted key must
// still be read from the input, and be present on a stable local object shape.
function issue(old, next, shapes) {
  const {arg,object,reads}=next
  if (!object || !arg || old?.arg!==arg || !old.preserves) return
  const {keys,spread}=object
  if (spread>=0) {
    if (!(old.object?.spread>=0)) return
    const prior=[...old.object.keys.keys()].slice(old.object.spread)
    for(const key of [...keys.keys()].slice(0,spread)) {
      const value=keys.get(key)
      if (!prior.includes(key) || value===key+': '+arg+'.'+key) continue
      if ([...value.matchAll(access)].some(r=>r[1]===arg && r[2]===key))
        return '...'+arg+' now follows '+key+' and may overwrite the update. Check the spread order.'
    }
    return
  }
  if (keys.size<3 || reads.size<2) return
  for (const {id,fields} of shapes) {
    if (fields.size!==keys.size+1 || ![...keys.keys()].every(k=>fields.has(k))) continue
    const missing=[...fields.keys()].find(k=>!keys.has(k))
    if (reads.has(missing))
      return 'reads '+arg+'.'+missing+' but omits '+missing+' from the object returned. Check the fields from '+id+'().'
  }
}

function languageFor(path,before,after) {
  if (typeof path!=='string' || typeof before!=='string' || typeof after!=='string' || before===after ||
    !after || before.length+after.length>65536 || /\.(?:d|min)\.[mc]?[jt]sx?$/i.test(path)) return
  return loader[/\.([mc]?[jt]sx?)$/i.exec(path)?.[1].toLowerCase()]
}

export function checkShapes(path,before,after) {
  const language=languageFor(path,before,after)
  if (!language || !/\bfunction\s+\w+\s*\(/.test(before) ||
      !/(?:\.\.\.\s*[\w$]+|\breturn\s+[\w$]+\s*[;}])/.test(before)) return []
  const first=after.search(/\breturn\s*\{/)
  if (first<0 || (!after.includes('...') && !/\breturn\s*\{/.test(after.slice(first+6)))) return []
  try {
    const old=inspect(before,language).functions
    const {functions,mapping}=inspect(after,language,true)
    const shapes=[], warnings=[]
    for (const [id,fn] of functions) {
      const initial=old.get(id)?.object, now=fn.object
      if (initial?.spread===-1 && now?.spread===-1 && initial.keys.size===now.keys.size &&
        [...initial.keys.keys()].every(k=>now.keys.has(k))) shapes.push({id,fields:now.keys})
    }
    for (const [id,fn] of functions) {
      const problem=issue(old.get(id),fn,shapes)
      if (!problem) continue
      const {originalLine}=mapping.findEntry(fn.line,2)
      warnings.push(path+(Number.isInteger(originalLine)?':'+(originalLine+1):'')+' '+id+'() '+problem)
      if (warnings.length===3) break
    }
    return warnings
  } catch {
    // The existing syntax checker handles malformed code independently.
    return []
  }
}

// Two independently looked-up positions, one used to remove an item and
// the other to place it on either side of a target. A bare destination
// index may specify an absolute final slot and is deliberately ignored.
function stalePositions(lines) {
  const findings=new Map()
  let fn
  for (let i=0; i<lines.length; i++) {
    const line=lines[i]
    if (!line.startsWith(' ')) {
      const id=/^(?:export (?:default )?)?(?:async )?function (\w+)\(.*\) \{$/.exec(line)?.[1]
      fn=id && name.test(id) ? {id,lookup:new Map(),clone:new Map(),item:new Map(),slot:new Map()} : null
      continue
    }
    if (!fn) continue
    const assign=/^  const (\w+) = (.*);$/.exec(line)
    if (assign) {
      const [,key,value]=assign
      const found=/^(\w+)\.(?:findIndex|indexOf)\(.+\)$/.exec(value)
      const copy=/^(?:(\w+)\.slice\(\)|\[\.\.\.(\w+)\])$/.exec(value)
      const item=/^(\w+)\[(\w+)\]$/.exec(value)
      const relative=/^!?(\w+)(?: [!=]== ["']\w+["'])? \? (\w+)( \+ 1)? : (\w+)( \+ 1)?$/.exec(value)
      if (found) fn.lookup.set(key,found[1])
      if (copy) fn.clone.set(key,copy[1]||copy[2])
      if (item) fn.item.set(key,item)
      if (relative && !fn.lookup.has(relative[1]) && relative[2]===relative[4] && relative[3]!==relative[5])
        fn.slot.set(key,relative[2])
    }
    const remove=/^  (?:const \[(\w+)\] = )?(\w+)\.splice\((\w+), 1\);$/.exec(line)
    if (remove) {
      const insert=/^  (\w+)\.splice\((\w+), 0, (\w+)\);$/.exec(lines[i+1])
      const [,moved,array,from]=remove
      const source=fn.clone.get(array)||array
      if (insert && insert[1]===array && fn.lookup.get(from)===source) {
        const [,,slot,placed]=insert
        const target=fn.slot.get(slot), saved=fn.item.get(placed)
        const same=moved ? placed===moved : saved?.[1]===source && saved[2]===from
        if (same && target!==from && fn.lookup.get(target)===source)
          findings.set(fn.id,{line:i+1,slot,target})
      }
    }
    // Restrict to a single removal and insertion in straight-line code.
    // Skip order guards or adjustments, nested scopes and prior mutations.
    if (/\.splice\(| [<>]=? [a-zA-Z_$]|\b(?:class|function)\b|=> \{|^\s*(?:for|while|switch)\b|\.(?:sort|reverse|shift|unshift|pop|push)\(/.test(line)) fn=null
  }
  return findings
}

export function checkPositions(path,before,after) {
  const language=languageFor(path,before??'',after)
  if (!language || !after.includes('?') || !/\.(?:indexOf|findIndex)\s*\(/.test(after) ||
      (after.match(/\.splice\s*\(/g)?.length||0)<2) return []
  try {
    const {lines,mapping}=normalize(after,language,true)
    const found=stalePositions(lines)
    if (!found.size) return []
    const old=before?.includes('splice') ? stalePositions(normalize(before,language,false).lines) : new Map()
    const messages=[]
    for (const [id,{line,slot,target}] of found) {
      if (old.has(id)) continue
      const {originalLine}=mapping.findEntry(line,2)
      messages.push(path+(Number.isInteger(originalLine)?':'+(originalLine+1):'')+' '+id+'() computes '+slot+
        ' before removal. If the item precedes the target, the target index ('+target+') shifts left. Check the insertion position.')
      if (messages.length===3) break
    }
    return messages
  } catch { return [] }
}
