import { readFileSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, posix as path, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { previewTrace } from './preview-source.mjs'
import {libraryName} from './toolkits.mjs'

// Installed libraries are bundled at build time from the pinned lockfile.
// Project code cannot select a disk path, package manager or install hook.
let kits
function library(name){
  if(!kits){
    const file=fileURLToPath(new URL('../build/toolkits.json', import.meta.url))
    const packed=process.versions.electron&&process.resourcesPath&&file===join(process.resourcesPath,'app.asar','build','toolkits.json')
    if(!packed&&realpathSync.native(file)!==file)throw Error('Linked library archive blocked.')
    kits=JSON.parse(readFileSync(file,'utf8'))
  }
  if(!Object.hasOwn(kits,name))throw Error('Build the Vela libraries first.')
  return kits[name]
}

// React and its transitive dependencies have a separate, fixed allowlist.
const runtime = new Map([
  ['react', 'react/cjs/react.production.js'],
  ['react/jsx-runtime', 'react/cjs/react-jsx-runtime.production.js'],
  ['react-dom/client', 'react-dom/cjs/react-dom-client.production.js'],
  ['react-dom', 'react-dom/cjs/react-dom.production.js'],
  ['scheduler', 'scheduler/cjs/scheduler.production.js']
])
const publicImports = new Set(['react', 'react/jsx-runtime', 'react-dom/client'])
const runtimeFiles = new Set(runtime.values())
const libraries = new Map()
const extensions = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.mts', '.css', '.json']
const loaders = { '.js':'jsx', '.mjs':'js', '.jsx':'jsx', '.ts':'ts', '.mts':'ts', '.tsx':'tsx', '.css':'css', '.json':'json' }
const invalid = file => !file || file.length > 1024 || /^\/|[\\:\p{Cc}?#%]/u.test(file) ||
  file.split('/').some(s => s.startsWith('.') || /^node_modules$/i.test(s))
const fail = text => ({ errors: [{ text }] })
const mountCode = [
  "import { createElement } from 'react'",
  "import { createRoot } from 'react-dom/client'",
  "import App from 'vela:component'",
  "createRoot(document.getElementById('root')).render(createElement(App))"
].join('\n')

function message({ location, text }) {
  const place = location ? location.file.replace(/^project:/, '') + ':' + location.line + ':' + (location.column + 1) + ' ' : ''
  return (place + text).replace(/[\r\n]+/g, ' ').slice(0, 250)
}

// Electron's patched readFileSync understands ASAR, while native realpath may
// treat app.asar as a regular file. Only trust our exact archived runtime files.
export function isPackagedRuntime(file, host = process) {
  if (!host.versions.electron || !host.resourcesPath) return false
  const root = join(host.resourcesPath, 'app.asar', 'node_modules')
  return runtimeFiles.has(relative(root, file).split(sep).join('/'))
}

// A small LRU of completed builds. Each slot is weakly keyed by its owning
// workspace, so closing the workspace releases the result. Retain neither
// the reader nor the input source text. Never cache source maps or errors.
const recent = []
const fingerprint = text => typeof text === 'string'
  ? createHash('sha256').update(text,'utf16le').digest('hex') : null
function copyImports(graph, target) {
  if (!target) return
  for (const [owner, files] of graph) {
    if (!target.has(owner)) target.set(owner, new Set())
    for (const file of files) target.get(owner).add(file)
  }
}

export async function bundle(workspace, entry, { mount = false, traceWorkspace, withMap=false, imports, cacheScope=workspace } = {}) {
  if (typeof entry !== 'string' || entry.length > 1024 || /[\\:]|(?:^|\/)node_modules(?:\/|$)/i.test(entry) ||
      invalid(path.normalize(entry)) || !/\.(?:m?[jt]s|[jt]sx)$/.test(entry))
    throw Error('Choose a relative JS, JSX, TS or TSX entry inside this project.')
  entry = path.normalize(entry)
  const trace = traceWorkspace && previewTrace(traceWorkspace)
  const scope = traceWorkspace || cacheScope
  const cacheable = !withMap && scope && typeof scope === 'object'
  const key = JSON.stringify([entry, !!mount, !!trace])
  const probes = new Map(), graph = new Map()
  function probe(file) {
    if (!probes.has(file)) {
      let contents
      try { contents = workspace.read(file) }
      catch { /* Missing and protected paths stay unavailable to the preview. */ }
      probes.set(file, contents)
    }
    return probes.get(file)
  }
  if (cacheable) {
    const index = recent.findIndex(slot => slot.get(scope)?.key === key)
    if (index >= 0) {
      const [slot] = recent.splice(index, 1)
      const prior = slot.get(scope)
      // Re-read in resolution order, including failed extension probes.
      // Stop at the first difference so a changed importer cannot cause
      // obsolete dependencies to be read. A miss reuses this call's reads.
      let match = true
      for (const [file, digest] of prior.inputs) {
        if (fingerprint(probe(file)) !== digest) { match = false; break }
      }
      if (match) {
        recent.unshift(slot)
        copyImports(prior.graph, imports)
        trace?.register(prior.coordinates)
        const code = trace ? prior.code.replace(prior.id, trace.id) : prior.code
        return {...(trace ? {trace:trace.id} : {}), code, css:prior.css, warnings:[...prior.warnings]}
      }
    }
  }
  let bytes = 0, locationCost = 0, overflow = false
  const sources = new Map(), missing = new Set(), used = new Set()
  function resolveProject(base, css = false, owner) {
    if (invalid(base)) return fail('Preview imports must stay inside this project.')
    const suffixes = css ? ['.css'] : extensions
    const candidates = suffixes.includes(path.extname(base)) ? [base] :
      [...suffixes.map(s => base + s), ...suffixes.map(s => path.join(base, 'index' + s))]
    for (const file of candidates) {
      if (missing.has(file)) continue
      if (!sources.has(file)) {
        if (sources.size >= 96 || missing.size >= 1500) return fail('Preview supports up to 96 project modules and 1,500 path probes.')
        const contents = probe(file)
        if (typeof contents !== 'string') { missing.add(file); continue }
        bytes += Buffer.byteLength(contents)
        if (bytes > 2 * 1024 * 1024) return fail('Preview supports up to 2 MiB of project source.')
        // The development JSX transform embeds a file name at each site.
        // Bound its expansion before generation, especially on repeated tags
        // in deeply nested paths. Fall back to an ordinary production build.
        if(trace&&/\.(?:[jt]sx|js)$/.test(file)){
          const perSite=Buffer.byteLength(JSON.stringify(file))+128
          for(let offset=contents.indexOf('<');offset>=0;offset=contents.indexOf('<',offset+1)){
            locationCost+=perSite
            if(locationCost>4*1024*1024){
              overflow=true
              return fail('Preview location data is too large.')
            }
          }
        }
        sources.set(file, contents)
      }
      if(owner){
        if(!graph.has(owner))graph.set(owner,new Set())
        graph.get(owner).add(file)
      }
      return { path: file, namespace: 'project' }
    }
    return fail('Cannot open project module ' + base)
  }

  // Every resolution returns a virtual module or an error. Never delegate to a project resolver.
  const plugin = { name:'vela', setup(ctx) {
    ctx.onResolve({ filter: /.*/ }, ({ path: spec, importer, namespace, kind }) => {
      if (kind === 'entry-point') return mount ? { path:'mount.js', namespace:'mount' } : resolveProject(entry)
      if (namespace === 'mount' && spec === 'vela:component') return resolveProject(entry)
      if (trace && namespace === 'project' && spec === 'react/jsx-dev-runtime') return {path:spec,namespace:'locator'}
      if(namespace==='kit'&&spec!=='react')return fail('Invalid library dependency.')
      if(namespace==='project'&&kind==='import-statement'){
        const name=libraryName(spec)
        if(name)return {path:name,namespace:'kit'}
      }
      if (namespace === 'runtime' && !runtime.has(spec)) return fail('Unsupported React runtime dependency.')
      if (namespace === 'runtime' || publicImports.has(spec))
        return { path:spec, namespace:'runtime' }
      if (kind === 'url-token' && /^(?:#|data:image\/)/i.test(spec)) return { path:spec, external:true }
      if (kind === 'url-token') return fail('Use inline image data URLs in preview styles.')
      const css = kind === 'import-rule'
      if (/^[\/\\]|[\\:?#%\p{Cc}]/u.test(spec) || spec.length > 1024 || /(?:^|\/)node_modules(?:\/|$)/i.test(spec))
        return fail('Only local, relative module paths are supported in preview.')
      if (spec.startsWith('@/')) return resolveProject(path.join('src', spec.slice(2)), css, importer)
      if (css || /^\.\.?\//.test(spec)) return resolveProject(path.join(path.dirname(importer), spec), css, importer)
      return fail('Unsupported preview dependency ' + spec.slice(0, 100) + '. Use local files or React.')
    })
    ctx.onLoad({ filter: /.*/, namespace:'project' }, ({ path: file }) =>
      ({ contents:sources.get(file), loader:loaders[path.extname(file)] }))
    ctx.onLoad({filter:/.*/,namespace:'kit'},({path:name})=>{
      try{
        const {contents}=library(name)
        used.add(name)
        return {contents,loader:'js'}
      }catch{return fail('Rebuild or reinstall Vela to restore built-in libraries.')}
    })
    if (trace) ctx.onLoad({ filter: /.*/, namespace:'locator' }, () => ({contents:trace.adapter,loader:'js'}))
    ctx.onLoad({ filter: /.*/, namespace:'mount' }, () => ({ contents:mountCode, loader:'js' }))
    ctx.onLoad({ filter: /.*/, namespace:'runtime' }, ({ path: name }) => {
      if (!libraries.has(name)) {
        const file = fileURLToPath(new URL('../node_modules/' + runtime.get(name), import.meta.url))
        try {
          if (!isPackagedRuntime(file) && realpathSync.native(file) !== file) return fail('Linked React runtime blocked.')
          libraries.set(name, readFileSync(file, 'utf8'))
        } catch { return fail('Reinstall Vela dependencies to enable React preview.') }
      }
      return { contents:libraries.get(name), loader:'js' }
    })
  }}
  let result
  try {
    result = await build({
      entryPoints:['preview'], outfile:'preview.js', bundle:true, write:false,
      ...(withMap?{sourcemap:'external',sourcesContent:false}:{}),
      platform:'browser', format:'iife', target:'es2022', jsx:'automatic', jsxDev:!!trace, tsconfigRaw:{},
      minify:true, legalComments:'none', logLevel:'silent', logLimit:4,
      define:{ 'process.env.NODE_ENV':'"production"' }, plugins:[plugin]
    })
  } catch (e) {
    if(overflow)return bundle(workspace,entry,{mount,withMap,imports,cacheScope})
    throw Error(e.errors?.slice(0, 3).map(message).join('\n') || 'Could not compile the preview.')
  }
  const output = ext => result.outputFiles.find(f => f.path.endsWith(ext))?.text || ''
  let code=output('.js')
  // Put notices after the generated code to preserve source-map offsets.
  for(const name of [...used].sort()){
    const terms=library(name).notices.replaceAll('*/','* /')
    code+='\n/*! '+terms+' */\n'
  }
  if(trace&&(overflow||code.length>5*1024*1024))return bundle(workspace,entry,{mount,withMap,imports,cacheScope})
  const coordinates = trace?.remember(sources,code)
  const css = output('.css'), warnings = result.warnings.slice(0, 4).map(message)
  copyImports(graph, imports)
  if (cacheable && code.length + css.length <= 1024 * 1024 &&
      (!trace || code.indexOf(trace.id) === code.lastIndexOf(trace.id))) {
    const inputs = Array.from(probes, ([file,text]) => [file,fingerprint(text)])
    const record = {key,inputs,graph,coordinates,id:trace?.id,code,css,warnings:[...warnings]}
    recent.unshift(new WeakMap([[scope,record]]))
    if (recent.length > 6) recent.pop()
  }
  return { ...(trace ? {trace:trace.id} : {}), ...(withMap?{map:JSON.parse(output('.js.map'))}:{}), code, css, warnings }
}
