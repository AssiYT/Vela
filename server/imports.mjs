import { posix as path } from 'node:path'
import { build } from 'esbuild'
import { namedExports } from './unbound.mjs'

const loaders = { '.js':'jsx', '.jsx':'jsx', '.mjs':'js', '.ts':'ts', '.tsx':'tsx', '.mts':'ts' }
const extensions = Object.keys(loaders)
const otherExtensions = ['.json','.vue','.svelte','.astro','.cjs','.cts','.d.ts']
const script = file => extensions.includes(path.extname(file)) && !/\.d\.[mt]?ts$/.test(file)
const external = { external:true }

// Check direct ES module edges only. The project may have its own path mapping,
// asset transforms and package manager. None of those should run during a check.
function paths(importer, spec) {
  if (!/^\.\.?\//.test(spec) || /[\\:?#%{}*\p{Cc}]/u.test(spec) || spec.length > 512) return []
  const base = path.join(path.dirname(importer), spec)
  if (base.split('/').some(s => s.startsWith('.') || /^node_modules$/i.test(s))) return []
  const ext = path.extname(base)
  if (!ext) return [base, path.join(base, 'index')].flatMap(stem => extensions.map(e => stem + e))
  if (!script(base)) return []
  // TypeScript commonly writes the eventual runtime extension in import paths.
  const alternatives = { '.js':['.ts','.tsx','.jsx'], '.jsx':['.tsx'], '.mjs':['.mts'] }
  return [base, ...(alternatives[ext] || []).map(e => base.slice(0, -ext.length) + e)]
}

export { paths as scriptCandidates }

export async function checkImports(workspace, staged, touched, errors, warnings, context) {
  const edited = new Set(touched.map(c => c.path).filter(script))
  if (!edited.size) return
  const edits = new Map(staged.map(c => [c.path, c]))
  const hints = [...edited].map(p => path.parse(p).name === 'index' ? path.basename(path.dirname(p)) : path.parse(p).name)
  const roots = staged.filter(c => script(c.path) && /\b(?:import|from)\b/.test(c.after) &&
    (edited.has(c.path) || hints.some(name => c.after.includes(name))))
  if (!roots.length && !context?.seen?.size) return

  const cached = new Map()
  let bytes = 0, partial = false, unavailable = false
  // null means known missing, undefined means inaccessible or beyond the budget.
  function read(file, old) {
    const change = edits.get(file)
    if (change) return old && edited.has(file) ? change.before : change.after
    if (cached.has(file)) return cached.get(file)
    if (cached.size >= 256 || bytes > 1024 * 1024) { partial = true; return }
    let text
    try { text = workspace.read(file) ?? null }
    catch (e) { if (e.code === 'ENOENT') text = null }
    if (typeof text === 'string') bytes += Buffer.byteLength(text)
    cached.set(file, text)
    return text
  }

  async function inspect(old, callers) {
    const sources = new Map()
    let size = 0
    function include(file, text) {
      if (sources.has(file)) return true
      size += Buffer.byteLength(text)
      if (size > 1024 * 1024 || sources.size >= 48) { partial = true; return false }
      sources.set(file, text)
      return true
    }
    for (const {path:file} of callers || roots) {
      const text = read(file, old)
      if (typeof text === 'string') include(file, text)
    }
    if (!sources.size) return []
    const entries = new Set(sources.keys())
    const plugin = { name:'local-imports', setup(ctx) {
      ctx.onResolve({filter:/.*/}, ({kind, path:spec, importer}) => {
        if (kind === 'entry-point') return { namespace:'project', path:spec }
        if (kind !== 'import-statement' || !entries.has(importer)) return external
        let options = paths(importer, spec)
        if (callers) {
          options = options.filter(file => context.paths.has(file))
          if (options.length !== 1 || !edited.has(options[0])) return external
          if (!path.extname(spec)) {
            const base = path.join(path.dirname(importer), spec)
            if ([base, path.join(base, 'index')].some(stem => otherExtensions.some(ext => context.paths.has(stem + ext)))) return external
          }
        }
        if (!options.length) return external
        for (const file of options) {
          const text = read(file, old)
          if (text === null) continue
          if (text === undefined) { unavailable = true; return external }
          if (!include(file, text)) return external
          return { namespace:'project', path:file }
        }
        // A framework may resolve an extensionless name to a component, asset or declaration.
        if (!path.extname(spec)) {
          const base = path.join(path.dirname(importer), spec)
          for (const stem of [base, path.join(base, 'index')])
            for (const ext of otherExtensions)
              if (read(stem + ext, old) !== null) return external
        }
        return { external:true, warnings:[{text:'Missing local module ' + spec}] }
      })
      ctx.onLoad({filter:/.*/, namespace:'project'}, ({path:file}) =>
        ({contents:sources.get(file), loader:loaders[path.extname(file)]}))
    }}
    const result = await build({
      entryPoints:[...entries].map((file, i) => ({in:file, out:String(i)})),
      bundle:true, treeShaking:false, write:false, outdir:'check', format:'esm',
      tsconfigRaw:{}, logLevel:'silent', plugins:[plugin]
    }).catch(e => { if (!e.errors) throw e; return e })
    const issues = []
    if (result.errors?.some(e => !e.text.startsWith('No matching export in "project:'))) unavailable = true
    for (const {text, location, id} of [...(result.errors || []), ...result.warnings]) {
      const file = location?.file.replace(/^project:/,'')
      if (!entries.has(file)) continue
      const mismatch = /^No matching export in "project:(.*?)" for import "(.*?)"$/.exec(text)
      if (callers && !mismatch) continue
      if (!edited.has(file) && !edited.has(mismatch?.[1])) continue
      if (!mismatch && !text.startsWith('Missing local module ') && id !== 'import-is-undefined') continue
      // Namespace property checks can deliberately probe optional exports.
      if (id === 'import-is-undefined' && !text.endsWith('has no exports')) {
        if (!old) warnings.push(file + ':' + location.line + ' ' + text)
        continue
      }
      const detail = text.replace('"project:', '"')
      issues.push({provider:mismatch?.[1], name:mismatch?.[2], key:file + '\n' + detail, message:file + ':' + location.line + ':' + (location.column+1) + ' ' + detail})
    }
    return issues
  }
  const current = await inspect(false)
  if (current.length) {
    const existing = new Set((await inspect(true)).map(i => i.key))
    for (const issue of current) {
      if (existing.has(issue.key)) warnings.push('Pre-existing issue. ' + issue.message)
      else errors.push(issue.message)
    }
  }
  // A rename can break an unchanged caller. Limit this separate pass to
  // complete, still-current files that the model saw. Never walk the tree.
  const prior = c => context.pending.find(p => p.path === c.path)?.after ?? c.before
  if (!errors.length && context?.seen?.size && touched.some(c => script(c.path) && /\bexport\b/.test(prior(c)))) {
    const callers = []
    let scanned = 0
    for (const file of context.seen) {
      if (!script(file) || edits.has(file)) continue
      if (++scanned > 8 || bytes > 1024 * 1024) break
      let text
      try { text = context.read(file) } catch { continue }
      bytes += Buffer.byteLength(text)
      if (!/\b(?:import|from)\b/.test(text) || !hints.some(name => text.includes(name))) continue
      cached.set(file, text)
      callers.push({path:file})
    }
    const issues = callers.length ? await inspect(false, callers) : []
    if (issues.length) {
      // Require a concrete former ESM export. An old parse error, unknown
      // star export or already broken import is not proof of a regression.
      const old = [...new Set(issues.map(i => i.provider))].map(path => ({
        path, after:prior(edits.get(path))
      })).filter(c => c.after)
      if (old.length && old.reduce((n,c) => n + Buffer.byteLength(c.after), 0) <= 1024 * 1024) {
        const names = await namedExports(old, file => loaders[path.extname(file)])
        for (const issue of issues) if (names.get(issue.provider)?.includes(issue.name)) errors.push(issue.message)
      }
    }
  }
  if (partial) warnings.push('Local import checks limited to a small dependency set.')
  if (unavailable) warnings.push('Some local dependencies could not be checked.')
}
