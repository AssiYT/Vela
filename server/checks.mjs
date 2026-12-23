import { posix as path } from 'node:path'
import { hash } from 'node:crypto'
import { transform } from 'esbuild'
import { parse } from 'parse5'
import { checkImports } from './imports.mjs'
import { checkUnbound } from './unbound.mjs'
import { checkShapes, checkPositions } from './shape-check.mjs'
import { notebookIssue } from './deliverable.mjs'
import { reviewData } from './data-review.mjs'

const loaders = { '.js':'jsx', '.mjs':'js', '.cjs':'js', '.jsx':'jsx', '.ts':'ts', '.mts':'ts', '.cts':'ts', '.tsx':'tsx', '.css':'css' }

// Only remember warning-free transforms. Keep digests, never source, and
// always rerun workspace-dependent checks and before/after comparisons.
const cleanSyntax=new Set()
async function syntax(code, loader, file, errors, warnings, before, start = { endLine: 1, endCol: 1 }) {
  const key=hash('sha256',JSON.stringify([loader,file,code]))
  if(cleanSyntax.has(key))return
  const report = ({ text, location }, target=errors) => {
    const line = location?.line || 1
    const column = (location?.column || 0) + (line === 1 ? start.endCol : 1)
    target.push(`${file}:${start.endLine + line - 1}:${column} ${text}`)
  }
  try {
    const result = await transform(code, { loader, sourcefile: file, logLevel: 'silent' })
    if(!result.warnings.length){
      if(cleanSyntax.size>=256)cleanSyntax.delete(cleanSyntax.values().next().value)
      cleanSyntax.add(key)
      return
    }
    // esbuild recovers from malformed CSS instead of rejecting its promise.
    for(const w of result.warnings)if(w.id==='css-syntax-error')report(w)
    // The parser resolves lexical bindings. Property mutation and shadowing
    // are valid. Check the original only when a read-only write was found.
    const writes=result.warnings.filter(w=>w.id==='assign-to-constant'||w.id==='assign-to-import')
    if(!writes.length)return
    let prior
    if(typeof before==='string' && before && before.length<=131072 && !start.startLine){
      try { prior=(await transform(before,{loader,logLevel:'silent'})).warnings } catch { /* advisory only */ }
    }
    const advisory=before && !prior || /(?:^|[/.])(?:spec|tests?|__tests__)(?:[/.]|$)/i.test(file) ||
      /\b(?:try\s*\{|catch\s*[(\{]|throws\s*\(|if\s*\(\s*false\s*\))|@ts-expect-error|(?:\?\?|\|\||&&)=/.test(code)
    for(const w of writes.slice(0,4)){
      const old=prior?.findIndex(p=>p.id===w.id&&p.text===w.text)
      if(old>=0){prior.splice(old,1);continue}
      const hint=w.id==='assign-to-import'?'Use local state instead.':'Use let if reassignment is intended.'
      report({...w,text:w.text+'. '+hint},advisory?warnings:errors)
    }
  } catch (e) {
    if (!e.errors?.length) throw e
    for(const item of e.errors)report(item)
  }
}

async function html(code, file, has, errors, warnings, created) {
  // Reuse the syntax walk. A duplicate in a newly generated static page is
  // actionable. Older or templated documents may need a human to confirm it.
  const findings=[],ids=new Map(),labels=[]
  let marker=code.indexOf('${')
  const literal=value=>typeof value==='string'&&/^[\p{L}\p{N}_:.-]{1,90}$/u.test(value)
  const doc = parse(code, { sourceCodeLocationInfo: true, onParseError(e) {
    if (e.code==='duplicate-attribute' && findings.length<4)
      findings.push(`${file}:${e.startLine}:${e.startCol} Duplicate HTML attribute. The browser ignores the later value.`)
    if (e.code.startsWith('eof-in-') || e.code === 'missing-attribute-value')
      errors.push(`${file}:${e.startLine}:${e.startCol} ${e.code.replaceAll('-', ' ')}`)
  } })
  const pending = [doc]
  let base = false
  let inline = 0
  while (pending.length) {
    const node = pending.pop()
    const children = node.childNodes || []
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i])
    const tag = node.tagName
    const start=node.sourceCodeLocation?.startTag
    if(start&&node.attrs?.length){
      const id=node.attrs.find(a=>a.name==='id')?.value
      if(literal(id)){
        if(!ids.has(id)){
          const labelable=tag.includes('-')||['button','meter','output','progress','select','textarea'].includes(tag)||
            (tag==='input'&&node.attrs.find(a=>a.name==='type')?.value?.toLowerCase()!=='hidden')
          ids.set(id,{line:start.startLine,labelable})
        }else if(findings.length<4)findings.push(`${file}:${start.startLine} Duplicate id "${id}". First used on line ${ids.get(id).line}.`)
      }
      if(tag==='label'){
        const target=node.attrs.find(a=>a.name==='for')?.value
        if(literal(target))labels.push([target,start.startLine])
      }
    }
    if (!['script','style','link','base'].includes(tag)) continue
    const attrs = Object.fromEntries(node.attrs.map(a => [a.name, a.value]))
    if (tag === 'base' && attrs.href) { base = true; continue }
    if (!start) continue
    const type = (attrs.type || '').split(';')[0].trim().toLowerCase()
    const js = tag === 'script' && (!type || type === 'module' || /^(text|application)\/(java|ecma)script$/.test(type))
    const css = tag === 'style' && (!type || type === 'text/css')
    if (css || (js && attrs.src === undefined)) {
      // JavaScript interpolation inside a script is not HTML templating.
      const end=node.sourceCodeLocation.endTag
      if(js&&end&&marker>=start.endOffset&&marker<end.startOffset)marker=code.indexOf('${',end.startOffset)
      if (++inline > 64) {
        if(inline===65)warnings.push(`${file} additional inline blocks unchecked`)
        continue
      }
      await syntax(children.map(n => n.value).join(''), js ? 'js' : 'css', file, errors, warnings, !created, start)
      continue
    }
    const stylesheet = tag === 'link' && /\bstylesheet\b/i.test(attrs.rel)
    const ref = (js ? attrs.src : stylesheet ? attrs.href : '')?.trim().split(/[?#]/)[0]
    if (base || !ref || /^(?:[\w+.-]+:|\/)|[{}$%\\]/.test(ref) || !/\.(?:[cm]?js|css)$/i.test(ref)) continue
    const target = path.join(path.dirname(file), ref)
    const found = target.startsWith('../') ? undefined : has(target)
    if (found) continue
    const where = `${file}:${start.startLine}`
    if (found === false && has('package.json') === false) errors.push(`${where} Missing local file ${target}`)
    else warnings.push(`${where} Unverified local reference ${target}`)
  }
  const duplicates=created&&marker<0&&!/(?:<%|\{[%{]|<\?php)/i.test(code)?errors:warnings
  duplicates.push(...findings)
  // A script can add controls at runtime. Missing static targets are advisory.
  for(const [id,line] of labels){
    if(warnings.length>=4)break
    if(!ids.has(id))warnings.push(`${file}:${line} No static control with id "${id}" for this label. Check its target.`)
    else if(!ids.get(id).labelable)warnings.push(`${file}:${line} The element with id "${id}" cannot receive this label. Point it at the control.`)
  }
}

export async function check(workspace, touched, context) {
  const staged = workspace.changes()
  const changes = staged.filter(c => !touched || touched.has(c.path))
  if (!changes.length) return { ok: true, checked:0, unchecked:0, detail: 'No staged changes to check.' }
  const errors = [], warnings = [], unchecked = [], shapes = []
  let files, checked = 0
  const known = new Map()
  let shapeBudget=256*1024,shapeFiles=0
  let dataBudget=2*1024*1024
  // Avoid walking the whole repository. An excluded or inaccessible file is not proof of a broken link.
  function has(target) {
    if (!workspace.has) return (files ??= new Set(workspace.list())).has(target)
    if (!known.has(target) && known.size < 128) {
      try { known.set(target, workspace.has(target)) }
      catch { known.set(target, undefined) }
    }
    return known.get(target)
  }
  // Keep the CPU compiler busy on new files without creating one promise
  // per staged path. Consume diagnostics in the original order, including
  // the error gates and budgets for the subsequent shape checks.
  const width=4
  let batch
  for (const [i,{ path: file, before, after }] of changes.entries()) {
    if(i%width===0)batch=changes.slice(i,i+width).map(item=>{
      const loader=loaders[path.extname(item.path).toLowerCase()]
      if(!loader||typeof item.after!=='string')return
      const issues=[],notes=[]
      return syntax(item.after,loader,item.path,issues,notes,item.before)
        .then(()=>({issues,notes}),error=>({error}))
    })
    const ext = path.extname(file).toLowerCase()
    if (typeof after !== 'string') { unchecked.push(file); continue }
    try {
      if (loaders[ext]) {
        const parsed=await batch[i%width]
        if(parsed.error)throw parsed.error
        for(const issue of parsed.issues)errors.push(issue)
        for(const note of parsed.notes)warnings.push(note)
        if(!errors.length && shapes.length<4 && shapeFiles<24 && before && ext!=='.css'){
          const bytes=Buffer.byteLength(before)+Buffer.byteLength(after)
          if(bytes<=shapeBudget && bytes<=65536 && /\breturn\s*\{|\.splice\s*\(/.test(after)){
            shapeBudget-=bytes;shapeFiles++
            const issues=[...checkShapes(file,before,after),...checkPositions(file,before,after)]
            shapes.push(...issues.slice(0,4-shapes.length))
          }
        }
      }
      else if(ext==='.ipynb'){
        const issue=notebookIssue(after,{fresh:before==null})
        if(issue)errors.push(file+' '+issue)
        else warnings.push(file+' Notebook structure checked. Cells were not executed.')
      }
      else if (ext === '.csv' || ext === '.tsv' ||
          (ext === '.json' && !/^(?:js|ts)config(?:\..*)?\.json$/i.test(path.basename(file)))) {
        let parsed
        if (ext === '.json') {
          try { parsed = JSON.parse(after.replace(/^\uFEFF/, '')) }
          catch (e) {
            // Some parser messages contain excerpts of the user's data.
            const safe = /^(?:Expected |Unterminated |Bad |Unexpected non-whitespace ).* at position \d+ \(line \d+ column \d+\)$/.test(e.message)
            errors.push(`${file} invalid JSON. ${safe ? e.message : 'Check quotes, commas, brackets and values.'}`)
            checked++
            continue
          }
        }
        const size = (before?.length ?? 0) + after.length
        if (size <= dataBudget) {
          dataBudget -= size
          warnings.push(...reviewData(file, before, after, parsed))
        } else warnings.push(file + ' Data review skipped because the draft is large. Check the records before applying.')
      } else if (ext === '.html' || ext === '.htm') {
        await html(after, file, has, errors, warnings, before==null)
      } else { unchecked.push(file); continue }
      checked++
    } catch (e) {
      warnings.push(`${file} check unavailable. ${e.message}`)
      unchecked.push(file)
    }
  }
  if (!errors.length) {
    try { await checkImports(workspace, staged, changes, errors, warnings, context) }
    catch { warnings.push('Local import checks unavailable.') }
  }
  if (!errors.length) {
    try { await checkUnbound(staged, changes, errors) }
    catch { warnings.push('Sibling binding checks unavailable.') }
  }
  warnings.unshift(...shapes)
  const count = checked + ' staged file' + (checked === 1 ? '' : 's')
  const result = errors.length ? 'Static check failed.' : !checked ? 'No static checks available.'
    : warnings.length ? 'Static checks found warnings in ' + count + '.' : 'Static checks passed for ' + count + '.'
  const details = [...errors, ...warnings].slice(0, 4).map(s => s.slice(0, 240))
  if (unchecked.length) details.push(`Unchecked files (${unchecked.length}) ${unchecked.slice(0, 3).join(', ').slice(0, 160)}`)
  return { ok: !errors.length, checked, unchecked:unchecked.length, warnings:warnings.length, ...(shapes.length?{shapes}:{}), detail: [result, ...details].join('\n') }
}
