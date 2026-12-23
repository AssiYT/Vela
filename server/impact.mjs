import { posix as path } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { build } from 'esbuild'
import { parse } from 'parse5'

const loaders = {'.js':'jsx','.jsx':'jsx','.ts':'ts','.tsx':'tsx','.mjs':'js','.cjs':'js','.mts':'ts','.cts':'ts','.css':'css','.htm':'html','.html':'html'}
const suffixes = ['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.json','.css']
const rank = name => /(?:^|\/)(?:__tests__|tests?)\/|\.(?:spec|test)\./i.test(name) ? 0
  : /(?:^|\/)(?:app|main|index|page|layout)\./i.test(name) ? 1 : 2
const eligible = name => typeof name === 'string' && name.length <= 1024 && loaders[path.extname(name)] &&
  !/^[\/\\]|[:\\\p{Cc}]|(?:^|\/)(?:\.|node_modules\/|dist\/|vendor\/)|(?:^|[\/_.-])(?:secrets?|credentials?|passwords?|passwd|tokens?|env|private[-_]?keys?|api[-_]?keys?)(?:[\/_.-]|$)/iu.test(name)
const stem = file => path.parse(file).name === 'index' ? path.basename(path.dirname(file)) : path.parse(file).name

// Resolve against visible project names only. Neither filesystem probes nor
// project package resolution are performed for paths written in source code.
function target(file, spec, asset, known) {
  if (!spec || spec.length > 1024 || /^\/\/|[\\:\p{Cc}]/u.test(spec)) return
  const ref = spec.split(/[?#]/)[0]
  if (!ref || (!asset && !/^(?:\.\.?\/|@\/|\/)/.test(ref))) return
  const base = ref.startsWith('@/') ? path.join('src', ref.slice(2))
    : ref.startsWith('/') ? path.normalize(ref.slice(1)) : path.join(path.dirname(file), ref)
  if (base === '..' || base.startsWith('../')) return
  if (known.has(base)) return base
  if (asset) return
  const ext = path.extname(base)
  const substitutions = {'.js':['.ts','.tsx','.jsx'],'.jsx':['.tsx'],'.mjs':['.mts'],'.cjs':['.cts']}
  if (substitutions[ext]) {
    for (const e of substitutions[ext]) if (known.has(base.slice(0,-ext.length)+e)) return base.slice(0,-ext.length)+e
  }
  for (const root of [base, path.join(base,'index')])
    for (const suffix of suffixes) if (known.has(root+suffix)) return root+suffix
}

function html(file, source, add, queue) {
  const stack = [parse(source, {sourceCodeLocationInfo:true})], links = [], inline = []
  while (stack.length) {
    const node = stack.pop()
    const loc = node.sourceCodeLocation, tag = node.tagName
    const attrs = Object.fromEntries((node.attrs || []).map(a => [a.name,a.value]))
    if (tag === 'base' && attrs.href) return false
    if (loc && tag) {
      const field = tag === 'link' && /\b(?:stylesheet|preload|modulepreload|icon)\b/i.test(attrs.rel) ? 'href'
        : /^(script|img|source|video|audio|iframe|input)$/.test(tag) ? 'src' : null
      if (field && attrs[field]) links.push([file, attrs[field], loc.attrs[field].startLine, true])
      if ((tag === 'script' && !attrs.src && /^(?:module|(?:text|application)\/javascript|)$/i.test(attrs.type || '')) || tag === 'style') {
        inline.push([file, tag === 'style' ? 'css' : 'js', node.childNodes[0]?.value || '', loc.startTag.endLine-1])
      }
    }
    for (const child of node.childNodes || []) stack.push(child)
  }
  for (const link of links) add(...link)
  for (const block of inline) queue(...block)
  return true
}

// Use the parser's own import locations, including multiline declarations.
// All modules live in a virtual namespace. Every dependency stays external.
async function references(jobs, add) {
  if (!jobs.length) return true
  let count = 0
  const plugin = {name:'reference',setup(ctx) {
    ctx.onResolve({filter:/.*/}, ({path:spec,kind,importer}) => {
      if (kind === 'entry-point') return {namespace:'scan',path:spec}
      if (++count > 4096) return {external:true}
      return {external:true, warnings:[{text:'dependency',detail:{spec,importer}}]}
    })
    ctx.onLoad({filter:/.*/,namespace:'scan'}, ({path:i}) => ({contents:jobs[i].source, loader:jobs[i].loader}))
  }}
  const result = await build({
    entryPoints:jobs.map((_,i)=>({in:String(i),out:String(i)})),
    bundle:true, write:false, outdir:'virtual', format:'esm', logLevel:'silent', logLimit:0,
    tsconfigRaw:{compilerOptions:{verbatimModuleSyntax:true}}, plugins:[plugin]
  }).catch(e => e)
  for (const w of result.warnings || []) {
    if (w.pluginName !== 'reference' || !w.detail || !w.location) continue
    const job = jobs[w.detail.importer]
    add(job.file, w.detail.spec, w.location.line + job.offset, job.loader === 'css')
  }
  return result.errors?.length === 0 && count <= 4096
}

/** Potential runtime consumers, not a proof of safety. Skips dynamic names,
 * type-only imports, nonstandard aliases and anything Workspace cannot read.
 * Caps: 240 file reads, 4 MiB parsed, 72 modules per batch, 40 results, two hops. */
export async function impact(w, lookup = () => [], {signal, files} = {}) {
  signal?.throwIfAborted()
  const draft = new Set(w.changes().map(c=>c.path))
  if (!draft.size) return {items:[],partial:false,scanned:0}
  const listed = files ?? w.list()
  const known = new Set([...draft, ...listed])
  const tried = new Set(), edges = [], items = new Map(), terms = new Set()
  let partial = listed.length >= 2000, scanned = 0, bytes = 0
  const add = (file,spec,line,asset) => {
    const via = target(file,spec,asset,known)
    if (via && via !== file) edges.push({path:file,via,line})
  }
  function hints(roots) {
    const found = new Set()
    for (const file of roots) {
      const term = stem(file)
      if (!term || terms.has(term) || terms.size >= 12) continue
      terms.add(term)
      try {
        for (const candidate of lookup(term).slice(0,24)) {
          if (!eligible(candidate)) continue
          known.add(candidate)
          found.add(candidate)
          if (!listed.includes(candidate)) partial = true
        }
      } catch { partial = true }
    }
    return [...found]
  }
  async function scan(paths, limit) {
    let jobs = []
    const flush = async () => {
      if (!await references(jobs, add)) partial = true
      jobs = []
      await setImmediate(undefined, {signal})
    }
    const queue = (file,loader,source,offset=0) => {
      if (jobs.length >= 72) { partial = true; return }
      jobs.push({file,loader,source,offset})
    }
    for (const file of paths) {
      signal?.throwIfAborted()
      if (draft.has(file) || tried.has(file) || !eligible(file)) continue
      if (tried.size >= limit || bytes >= 4 * 1024 * 1024) { partial = true; break }
      if (tried.size && tried.size%24 === 0) await flush()
      tried.add(file)
      try {
        const source = w.read(file)
        bytes += Buffer.byteLength(source)
        if (bytes > 4 * 1024 * 1024) { partial = true; break }
        const loader = loaders[path.extname(file)]
        if (loader === 'html') {
          if (!html(file,source,add,queue)) partial = true
        } else if (/\b(?:import|export|require|url)\b/i.test(source)) {
          if (/\b(?:import|export)\s+type\b|\b(?:import|require)\s*\(\s*[^'"\s]/.test(source)) partial = true
          queue(file,loader,source)
        }
        scanned++
      } catch { partial = true }
    }
    if (jobs.length) await flush()
  }
  const candidates = listed.filter(eligible).sort((a,b)=>rank(a)-rank(b))
  const first = hints(draft)
  await scan([...first,...candidates], candidates.length > 240 ? 200 : 240)
  const direct = new Set(edges.filter(e=>draft.has(e.via)).map(e=>e.path))
  if (tried.size < 240) await scan([...hints(direct),...candidates],240)
  for (const depth of [1,2]) {
    const affected = depth === 1 ? draft : new Set(items.keys())
    for (const edge of edges) {
      if (!affected.has(edge.via)) continue
      const prior = items.get(edge.path)
      if (!prior || (prior.depth === depth && edge.line < prior.line)) items.set(edge.path,{...edge,depth})
    }
  }
  signal?.throwIfAborted()
  const rows = [...items.values()].sort((a,b)=>a.depth-b.depth || rank(a.path)-rank(b.path) || a.path.localeCompare(b.path))
  return {items:rows.slice(0,40),partial:partial || rows.length>40,scanned}
}
