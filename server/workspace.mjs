import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

const FILE_BYTES = 512 * 1024
const FILES = 2_000
const MAX_HITS = 50
const ignored = /^(?:node_modules|bower_components|vendor|dist|build|target|coverage|out|venv|__pycache__|Pods|bin|obj|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i
const source = /\.(?:[cm]?[jt]sx?|html?|css|scss|less|sass|svelte|vue|astro|svg|graphql|gql|json[c5]?|ya?ml|toml|xml|ini|txt|mdx?|rst|pyi?|ipynb|csproj|psm1|markdown|mts|cts|go|rs|rb|php|java|kts?|swift|m|mm|[ch](?:pp|xx)?|cc|cs|fs|dart|lua|sql|sh|bash|ps1|bat|cmd|r|scala|exs?|erl|hs|jl|clj|zig|proto|gradle|tf|conf|properties|csv|tsv|liquid|hbs|ejs|pug|jinja2?)$|^(?:Dockerfile|Makefile|LICENSE|README|Gemfile|CMakeLists\.txt)$/i
const sensitiveName = /(?:^|[-_. ])(?:env|secrets?|credentials?|private[-_]?keys?|passwords?|passwd|tokens?|api[-_]?keys?|access[-_]?keys?|service[-_]?accounts?|id_(?:rsa|ed25519|ecdsa)|keyfile|kubeconfig)(?:$|[-_. ])|^(?:auth|keys?|config\.auth)\.(?:json|txt|ya?ml|ini)$/i
// Reject recognized credential material even in a source file. This is a conservative filter.
const sensitiveText = /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:AKIA[A-Z0-9]{16}|gh[pousr]_[\w-]{25,}|github_pat_[\w-]{25,}|sk-(?:proj-)?[\w-]{20,}|xox[baprs]-[\w-]{12,})|(?:api[_-]?key|password|secret|access[_-]?token|auth[_-]?token|private[_-]?key)["']?\s*[:=]\s*["'][^"'$\s]{8,}["']|(?:^|\n)[\w]*(?:API_KEY|PASSWORD|SECRET|ACCESS_TOKEN|AUTH_TOKEN)\s*=\s*[\w+/.=-]{8,}\s*(?:$|\r?\n)/i
const invalidPart = /^[.\s]|[. ]$|[<>:"|?*\\/\p{Cc}\p{Cf}]|~\d|^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³])(?:\s*\.|$)/iu
const validPart = s => s && s.length <= 240 && s.isWellFormed() && !invalidPart.test(s) && !ignored.test(s) && !sensitiveName.test(s)
const sourceName = name => source.test(name) && !/\.min\.[cm]?(?:js|css)$/i.test(name)
const key = s => process.platform === 'win32' ? s.toLowerCase() : s
const digest = s => s === null ? null : createHash('sha256').update(s).digest('hex')
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const stat = p => fs.lstatSync(p, { bigint: true, throwIfNoEntry: false })
const same = (a,b) => a && b && a.dev === b.dev && a.ino === b.ino
const identity = info => info ? [info.dev,info.ino].join(':') : null
const version = (content,id) => content === null ? null : id + ':' + digest(content)
const stampOf = info => [info.dev,info.ino,info.ctimeNs,info.mtimeNs,info.size].join(':')
const undoDigest = (p,id,current,previous) => digest(JSON.stringify([p,id,current,previous]))
const conflict = p => Error('Changed on disk since the last read: ' + p + '. Review the latest file before continuing.')

function relative(p) {
  if (typeof p !== 'string' || p.length > 1024) throw Error('Expected a relative file path.')
  const parts = p.replaceAll('\\', '/').split('/')
  const name = parts.at(-1)
  if (parts.length > 24 || !parts.every(validPart) || !sourceName(name))
    throw Error('Unsupported or protected path: ' + p)
  return parts.join('/')
}

// Match typed paths against the same rules as project files. Do not resolve
// a path from a prompt on disk. Keep punctuation inside framework routes.
export function mentionedPaths(query,lines) {
  const found=new Set()
  const parts=/"([^"\r\n]{1,1024})"|\x60([^\x60\r\n]{1,1024})\x60|'([^'\r\n]{1,1024})'|“([^”\r\n]{1,1024})”|[^\s"\x60“”]+/gu
  const input=query.slice(0,14000).replace(/(^|\s)\[[^[\]\r\n]{1,140}\]\(/g,'$1(')
  for(const part of input.matchAll(parts)){
    const [raw,double,code,single,curly]=part
    if(raw.length>1026)continue
    const quoted=double||code||single||curly
    let file=(quoted||raw).replaceAll('\\','/').replace(/[.,;:!?]+$/,'')
    if((file.startsWith('(')&&file.endsWith(')'))||(file.startsWith('[')&&file.endsWith(']')))file=file.slice(1,-1)
    file=file.replace(/^\.\//,'')
    const location=file.match(/(?::(\d+)(?::\d+)?|#L(\d+)(?:-L?\d+)?)$/i)
    if(location)file=file.slice(0,location.index)
    if(!source.test(path.posix.basename(file)))continue
    try {
      const pieces=quoted?[file]:file.split(/[,;]/)
      const refs=pieces.length>1&&pieces.every(p=>source.test(path.posix.basename(p))) ? pieces : [file]
      if(refs.some(p=>/(?:^|\/)(?:private|appdata)\//i.test(p)))continue
      const names=refs.map(relative)
      for(const name of names)found.add(name)
      if(lines){
        const pos=part.index+raw.length
        const at=location||(quoted&&input.slice(pos,pos+32).match(/^(?::|#L)(\d+)/i))
        if(at)lines.push({name:names.at(-1),line:Number(at[1]||at[2])-1})
      }
    } catch { /* Invalid, absolute or protected reference. */ }
  }
  return found
}

// Single words such as “Save” are often also component or function names.
// Pair delimiters so contractions like "can't" never swallow a label.
export function quotedPhrases(text) {
  const pattern=/(?<![\p{L}\p{N}])(["'\x60])([^\n]{1,140}?)\1(?![\p{L}\p{N}])|“([^”\n]{1,140})”|‘([^’\n]{1,140})’/gu
  return [...text.matchAll(pattern)].map(m=>m[2]||m[3]||m[4])
}

// Only treat a quoted word as UI text when the adjacent wording says so.
export function uiWords(prompt) {
  const ui=/^(?:button|link|label|heading|title|caption|tab|menu|action|placeholder|tooltip|message|toast)$/i
  const labels=new Set()
  const quoted=/(?:\b([a-z]+)\s+(?:(?:named|called|labelled|labeled)\s+)?)?["'\x60“‘]([\p{L}][\p{L}\p{M}\d_$-]{1,63})["'\x60”’](?=\s+([a-z]+)|\W|$)/giu
  for(const [,before,text,after] of prompt.slice(0,14000).matchAll(quoted)){
    if(ui.test(before)||ui.test(after)||/^(?:click|tap|press)$/i.test(before))labels.add(text)
    if(labels.size===2)break
  }
  return labels
}

function text(s) {
  if (typeof s !== 'string' || Buffer.byteLength(s) > FILE_BYTES) throw Error('Expected text up to 512 KiB.')
  if (!s.isWellFormed() || /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(s)) throw Error('Binary or invalid UTF-8 data.')
  if (sensitiveText.test(s)) throw Error('This file appears to contain credentials.')
  return s
}

// Find each needle once per matching line. Count intervening line breaks
// without allocating or lowercasing an array of every line in a large file.
function collectLines(path,content,lowered,matches) {
  const breaks = /\r\n?|\n/g
  let start=0, line=1
  // Case conversion can expand a character. Keep the original snippet
  // offsets in that case, as well as the single-line search contract.
  const originals = lowered.length === content.length ? null : content.split(/\r\n?|\n/)
  for (const job of matches) if (/[\r\n]/.test(job.needle)) job.offset=-1
  while (true) {
    let first=Infinity
    for (const job of matches) if (job.offset>=0 && job.offset<first) first=job.offset
    if (first===Infinity) break
    while (breaks.test(lowered) && breaks.lastIndex<=first) {
      start=breaks.lastIndex
      line++
    }
    const next=breaks.lastIndex
    const end=next ? next-(lowered.endsWith('\r\n',next)?2:1) : lowered.length
    const source=originals ? originals[line-1] : content.slice(start,end)
    for (const job of matches) {
      if (job.offset<0 || job.offset>=end) continue
      const {needle,hits}=job
      const i=job.offset-start
      hits.push({path,line,text:source.slice(Math.max(0,i-120),i+needle.length+160)})
      job.offset=next && hits.length<MAX_HITS ? lowered.indexOf(needle,next) : -1
    }
    if (!next) break
    start=next
    line++
  }
}

/** A local text overlay with explicit apply and a single exportable undo.
 * The application should serialize edits to the same project. Content comparisons
 * catch ordinary external edits. They cannot lock out concurrent OS writers.
 */
export class Workspace {
  #root
  #identity
  #seen = new Map()
  #pending = new Map()
  #draft = {}
  #checkpoints = new WeakMap()
  #listed = new Map()
  #undo = null

  constructor(root) {
    if (typeof root !== 'string' || !root.trim()) throw Error('Choose a project folder.')
    const dir = path.resolve(root)
    if (!stat(dir)?.isDirectory()) throw Error('Choose an existing folder. Linked folders are blocked.')
    this.#root = fs.realpathSync.native(dir)
    this.#identity = stat(this.#root)
  }
  get root() { return this.#root }
  get name() { return path.basename(this.#root) || this.#root }
  get canUndo() { return this.#undo !== null && !this.#pending.size }

  // Persist file identities with a draft, keeping the UI's change records
  // unchanged. Older saved drafts have content checks but no identity field.
  exportPending() {
    // New files have no base identity. Their folder can also be replaced
    // between sessions while another project reuses the same path.
    const rootId = identity(this.#identity)
    return Array.from(this.#pending.values(), ({path,before,after,id,parentId}) =>
      ({path,before,after,baseId:id,rootId,...(parentId && {parentId})}))
  }
  importPending(entries) {
    if (this.#pending.size || !Array.isArray(entries) || entries.length>100) return false
    const rollback = this.checkpoint()
    try {
      for (const row of entries) {
        if (Object.hasOwn(row,'rootId') && row.rootId!==identity(this.#identity)) throw conflict(row.path)
        this.stage(row.path,row.after,row.before===null)
        const applied = this.#pending.get(key(relative(row.path)))
        if (!applied || row.before!==applied.before || (Object.hasOwn(row,'baseId') && row.baseId!==applied.id) ||
            (row.parentId && row.parentId!==applied.parentId)) throw conflict(row.path)
      }
      if (this.#pending.size!==entries.length) throw Error('Duplicate draft path.')
      return true
    } catch { rollback(); return false }
  }

  // Only persist the previous version and a checksum tied to the applied bytes.
  // Keep the resulting data in private app storage outside the project.
  exportUndo() {
    if (!this.#undo) return null
    const files = this.#undo.reverse.map(({path:p,before,after,id}) => {
      return {path:p,id,previous:after,check:undoDigest(p,id,before,after)}
    })
    const folders = this.#undo.created.map(({dir,info}) => ({
      path:path.relative(this.#root,dir).split(path.sep).join('/'), id:identity(info)
    }))
    return {version:1,root:this.#root,identity:identity(this.#identity),files,folders}
  }
  importUndo(data) {
    if (this.#pending.size || this.#undo || data?.version !== 1 || data.root !== this.#root ||
        data.identity !== identity(this.#identity) || !Array.isArray(data.files) ||
        !data.files.length || data.files.length > 100 || !Array.isArray(data.folders) ||
        data.folders.length > data.files.length * 23) return false
    try {
      const seen = new Set(), parents = new Set()
      const reverse = data.files.map(({path:p,id,previous,check}) => {
        if (relative(p) !== p || seen.has(key(p))) throw Error('Invalid undo path.')
        seen.add(key(p))
        const before = this.#disk(p)
        const after = previous === null ? null : text(previous)
        if (before === null || before === after || id !== identity(stat(path.join(this.#root,p))) ||
            check !== undoDigest(p,id,before,after)) throw conflict(p)
        if (after === null) {
          const parts = p.split('/')
          while (parts.length > 1) { parts.pop(); parents.add(parts.join('/')) }
        }
        return {path:p,id,before,after}
      })
      const created = data.folders.map(({path:p,id}) => {
        if (!parents.delete(p)) throw Error('Invalid undo folder.')
        const dir = this.#folder(p.split('/'))
        const info = dir && stat(dir)
        if (!info || id !== identity(info)) throw conflict(p)
        return {dir,info}
      })
      this.#undo = {reverse,created}
      return true
    } catch { return false } // A stale or damaged checkpoint never blocks opening the project.
  }

  // Recheck each parent on disk, including at apply and undo time.
  #folder(parts, created, observed) {
    let dir = this.#root
    let info = stat(dir)
    if (!info?.isDirectory() || !same(info, this.#identity)) throw Error('Project folder was replaced.')
    for (const part of parts) {
      dir = path.join(dir, part)
      info = stat(dir)
      if (!info) {
        if (!created) return null
        fs.mkdirSync(dir)
        info = stat(dir)
        created.push({ dir, info })
      }
      if (!info?.isDirectory() || fs.realpathSync.native(dir) !== dir) throw Error('Linked, aliased or invalid folder.')
    }
    if (observed && parts.length) observed.parentId = identity(info)
    return dir
  }

  #metadata(p, scanning, observed) {
    // During a scan the containing directory is checked once per listing.
    if (!scanning && !this.#folder(p.split('/').slice(0,-1),undefined,observed)) return null
    const file = path.join(this.#root,p)
    const info = stat(file)
    if (!info) return null
    if (!info.isFile() || info.nlink !== 1n) throw Error('Linked or invalid file: ' + p)
    if (info.size > FILE_BYTES) throw Error('File exceeds 512 KiB: ' + p)
    return {file,info}
  }
  #disk(p, scan, observed = scan) {
    const meta = this.#metadata(p,scan,observed)
    if (observed) observed.info = meta?.info
    if (!meta) return null
    const {file,info} = meta
    // Cache eligibility for names only. Every actual read still checks the bytes.
    if (scan) scan.budget -= Number(info.size)
    const stamp = scan?.names ? stampOf(info) : null
    if (stamp && this.#listed.get(p) === stamp) {
      scan.names.set(p,stamp)
      return ''
    }
    if (fs.realpathSync.native(file) !== file) throw Error('Aliased file: ' + p)
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    try {
      if (!same(info, fs.fstatSync(fd,{ bigint: true }))) throw conflict(p)
      const buffer = Buffer.alloc(Number(info.size) + 1)
      if (fs.readSync(fd, buffer) !== Number(info.size)) throw conflict(p)
      const s = text(decode.decode(buffer.subarray(0,-1)))
      if (stamp) scan.names.set(p,stamp)
      return s
    } finally { fs.closeSync(fd) }
  }

  *#paths(visits) {
    const folders = ['']
    for (const prefix of folders) {
      const parts = prefix ? prefix.split('/') : []
      let entries
      try { entries = fs.readdirSync(this.#folder(parts), { withFileTypes:true }) }
      catch { continue }
      for (const entry of entries) {
        if (--visits < 0) return {limited:true}
        // Every parent already passed validPart and the depth check on
        // entry. Skip non-source assets without throwing for each one.
        const file = entry.isFile?.()
        if ((file && !sourceName(entry.name)) || !validPart(entry.name)) continue
        const next = prefix ? prefix + '/' + entry.name : entry.name
        if (file) {
          if (next.length <= 1024) yield next
        } else if (entry.isDirectory() && parts.length < 23 && next.length < 1024) folders.push(next)
      }
    }
    return {limited:false}
  }
  #stamp(p, scanning) {
    const meta = this.#metadata(p, scanning)
    if (!meta) return null
    if (fs.realpathSync.native(meta.file) !== meta.file) throw Error('Aliased file: ' + p)
    return stampOf(meta.info)
  }
  // Metadata for the disk index only. The worker must call read() to verify
  // text and credentials, then check indexStamp() to detect in-flight edits.
  indexStamp(path) {
    const p = relative(path)
    return this.#pending.has(key(p)) ? null : this.#stamp(p, false)
  }
  *indexEntries() {
    const paths = this.#paths(500_000)
    let remaining = 100_000
    while (true) {
      const {value:p, done} = paths.next()
      if (done) return p
      let stamp
      try { stamp = this.#stamp(p, true) } catch { continue }
      if (!stamp) continue
      if (--remaining < 0) return {limited:true}
      yield {path:p,stamp}
    }
  }
  *#files(names) {
    for (const edit of this.#pending.values()) yield [edit.path, edit.after]
    const scan = { names, budget:32 * 1024 * 1024 }
    let left = FILES - this.#pending.size
    for (const p of this.#paths(10_000)) {
      if (this.#pending.has(key(p))) continue
      let s
      try { s = this.#disk(p,scan) }
      catch { /* Skip inaccessible, oversized, binary and sensitive files. */ }
      if (s != null) {
        left--
        yield [p,s,identity(scan.info)]
      }
      if (left <= 0 || scan.budget <= 0) return
    }
  }
  list(limit=FILES) {
    const names=new Map(),files=[]
    for(const [file] of this.#files(names)){
      files.push(file)
      // A partial scan must never replace the validated full catalog stamps.
      if(files.length===limit&&limit<FILES)return files.sort()
    }
    this.#listed=names
    return files.sort()
  }
  has(path) {
    const p = relative(path)
    return this.#pending.has(key(p)) || this.#disk(p) !== null
  }
  // Preview comparison must never acknowledge a new external version for
  // a pending editor save. Keep this read out of the editor's seen map.
  originalSnapshot(path) {
    const p = relative(path)
    const observed = {}
    const content = this.#disk(p,undefined,observed)
    const change = this.#pending.get(key(p))
    if (change && (change.before !== content || change.id !== identity(observed.info) ||
        (change.parentId && change.parentId !== observed.parentId))) throw conflict(p)
    return observed.info ? {content,stamp:stampOf(observed.info)} : {content,stamp:null,parentId:observed.parentId}
  }
  readOriginal(path) {
    const {content:original} = this.originalSnapshot(path)
    if (original === null) throw Object.assign(Error('File not found: ' + path), {code:'ENOENT'})
    return original
  }
  // The token belongs to the exact file and overlay shown by this editor.
  // Preview loads, scans and other tabs cannot acknowledge a later disk edit.
  #editorVersion(p,base,stamp) {
    const body = this.#pending.get(key(p))?.after ?? base
    return digest(JSON.stringify([this.#root,key(p),stamp,digest(base),digest(body)]))
  }
  editorSnapshot(path) {
    const p = relative(path)
    const {content:base,stamp} = this.originalSnapshot(p)
    const content = this.#pending.get(key(p))?.after ?? base
    if (content === null) throw Object.assign(Error('File not found: ' + p),{code:'ENOENT'})
    return {content,version:this.#editorVersion(p,base,stamp)}
  }
  inspect(path) {
    const p = relative(path)
    const edit = this.#pending.get(key(p))
    if (edit) return edit.after
    const s = this.#disk(p)
    if (s === null) throw Object.assign(Error('File not found: ' + p), {code:'ENOENT'})
    return s
  }
  read(path) {
    const p = relative(path)
    const edit = this.#pending.get(key(p))
    if (edit) return edit.after
    const observed = {}
    const s = this.#disk(p,undefined,observed)
    this.#seen.set(key(p),version(s,identity(observed.info)))
    if (s === null) throw Object.assign(Error('File not found: ' + p), {code:'ENOENT'})
    return s
  }
  search(query) {
    return this.searchMany([query])[0]
  }
  // Share one fresh scan across a group of literal searches. No source text
  // or match results are retained between requests.
  searchMany(queries) {
    if (!Array.isArray(queries) || !queries.length || queries.length > 8) throw Error('Use 1–8 search queries.')
    const jobs = Array.from(queries, query => {
      if (typeof query !== 'string' || !query || query.length > 1024) throw Error('Use 1–1,024 search characters.')
      return { needle:query.toLowerCase(), hits:[] }
    })
    for (const [path, content, id] of this.#files()) {
      const lowered = content.toLowerCase()
      const matches = []
      for (const job of jobs) {
        if (job.hits.length === MAX_HITS) continue
        const offset = lowered.indexOf(job.needle)
        if (offset >= 0) matches.push({...job,offset})
      }
      if (!matches.length) continue
      if (!this.#pending.has(key(path))) this.#seen.set(key(path),version(content,id))
      collectLines(path,content,lowered,matches)
      if (jobs.every(j => j.hits.length === MAX_HITS)) break
    }
    return jobs.map(j => j.hits)
  }

  stage(path, content, createOnly = false, expected) {
    const p = relative(path), k = key(p), after = text(content)
    const observed = {}
    const before = this.#disk(p,undefined,observed)
    const id = identity(observed.info), current = version(before,id)
    const parentId = before === null ? observed.parentId : undefined
    const previousParent = this.#pending.get(k)?.parentId
    if (previousParent && previousParent !== parentId) throw conflict(p)
    if (createOnly && (before !== null || this.#pending.has(k))) throw Error('File already exists: ' + p)
    if (typeof expected === 'string') {
      if (expected !== this.#editorVersion(p,before,observed.info ? stampOf(observed.info) : null)) throw conflict(p)
    } else {
      if (this.#seen.has(k) && current !== this.#seen.get(k)) throw conflict(p)
      if (expected && (expected.content !== before || expected.stamp !== (observed.info ? stampOf(observed.info) : null) ||
          (expected.parentId && expected.parentId !== parentId))) throw conflict(p)
    }
    for (const other of this.#pending.keys()) {
      if (other.startsWith(k + '/') || k.startsWith(other + '/')) throw Error('A staged file cannot be a directory.')
    }
    if (this.#pending.size >= 100 && !this.#pending.has(k)) throw Error('Apply or discard the first 100 edits.')
    this.#seen.set(k,current)
    if (before === after) this.#pending.delete(k)
    else this.#pending.set(k, { path:p, before, after, id, parentId })
    this.#draft = {}
  }
  stageBatch(edits) {
    const previous = this.#pending, seen = this.#seen, draft = this.#draft
    this.#pending = new Map(previous)
    this.#seen = new Map(seen)
    try {
      for (const { path, content, createOnly } of edits) this.stage(path, content, createOnly)
      return { count:this.#pending.size }
    } catch (e) {
      this.#pending = previous
      this.#seen = seen
      this.#draft = draft
      throw e
    }
  }
  changes() { return Array.from(this.#pending.values(), ({path,before,after}) => ({path,before,after})) }
  // Keep provisional model edits and failed repairs private. During a run,
  // read-only requests keep seeing the last completed project revision.
  isolateDraft() {
    const draft=this.#draft, workspace=new Workspace(this.#root)
    if (!same(this.#identity,workspace.#identity)) throw Error('The project folder changed.')
    workspace.#pending=new Map(this.#pending)
    workspace.#seen=new Map(this.#seen)
    workspace.#listed=new Map(this.#listed)
    return {workspace,accept:()=>{
      if (this.#draft!==draft) throw Error('The project draft changed during the request.')
      // Reverting a staged file removes it from the generated overlay. Keep
      // the user's previous draft if that file changed before acceptance.
      for (const [k,edit] of this.#pending) {
        const next=workspace.#pending.get(k)
        if (!next || next.id!==edit.id || next.before!==edit.before) this.#verify(edit)
      }
      for (const edit of workspace.#pending.values()) workspace.#verify(edit)
      this.#pending=new Map(workspace.#pending)
      this.#seen=new Map(workspace.#seen)
      this.#listed=new Map(workspace.#listed)
      this.#draft={}
    }}
  }
  // Capture immutable strings, never touch disk on cancellation.
  checkpoint() {
    const pending = new Map(this.#pending), seen = new Map(this.#seen), draft = this.#draft
    const restore = () => {this.#pending = new Map(pending); this.#seen = new Map(seen); this.#draft = draft}
    this.#checkpoints.set(restore,draft)
    // User-requested rewind is stricter than rolling back a failed operation.
    // Even an edit followed by discard invalidates the response checkpoint.
    restore.restoreIfCurrent = after => {
      if (this.#checkpoints.get(after)!==this.#draft) throw Error('The project draft changed since that reply. Your current draft is unchanged.')
      for (const edit of this.#pending.values()) this.#verify(edit)
      const target = new Map(pending), guards = new Map(seen)
      for (const [k,edit] of pending) {
        const repair = this.#draft.repaired?.get(k)
        if (repair && repair.from===edit.id) target.set(k,{...edit,id:repair.id})
        this.#verify(target.get(k))
        if (repair) guards.set(k,version(edit.before,target.get(k).id))
      }
      for (const [k,v] of this.#seen) if (!pending.has(k)) guards.set(k,v)
      this.#pending = target
      this.#seen = guards
      this.#draft = {}
    }
    return restore
  }
  discard() { this.#pending.clear(); this.#seen.clear(); this.#draft = {} }

  #verify({path:p,before,id,parentId}) {
    const observed = {}
    if (this.#disk(p,undefined,observed) !== before || identity(observed.info) !== id ||
        (parentId && parentId !== observed.parentId)) throw conflict(p)
    // The read handle can still describe the old file after an editor saves
    // over its path. Recheck the destination before replacing or deleting it.
    if (observed.info) {
      const current = stat(path.join(this.#root,p))
      if (!current || current.nlink !== 1n || stampOf(current) !== stampOf(observed.info)) throw conflict(p)
    }
  }
  #removePartial(file,fd,after) {
    // Another editor may have written to our new file without replacing it.
    // A short write may split a UTF-8 character, so compare the raw prefix.
    try {
      const info = fs.fstatSync(fd,{bigint:true}), expected = Buffer.from(after)
      if (info.nlink !== 1n || info.size > expected.length) return
      const bytes = Buffer.alloc(Number(info.size))
      // Bytes beyond our descriptor's write position belong to another writer.
      if (bytes.length && fs.readSync(fd,bytes,0,1,null)) return
      if (fs.readSync(fd,bytes,0,bytes.length,0) !== bytes.length || !expected.subarray(0,bytes.length).equals(bytes)) return
      const current = stat(file)
      if (current && stampOf(current) === stampOf(info)) fs.unlinkSync(file)
    } catch { /* Leave uncertain contents intact and report the original error. */ }
  }
  #write(edit, created, reverse) {
    const {path:p, before, after} = edit
    const file = path.join(this.#root,p)
    // A created file is already visible when close reports a delayed write
    // error. Record it first so normal rollback verifies its identity and text.
    const record = id => {
      reverse?.unshift({ path:p, before:after, after:before, id })
      return id
    }
    this.#verify(edit)
    if (after === null) { fs.unlinkSync(file); return record(null) }
    if (before === null) {
      // Recheck the parent after lookup. Never recreate a folder that was
      // already present when this file was staged.
      const observed = {}
      this.#folder(p.split('/').slice(0,-1),edit.parentId ? undefined : created,observed)
      if (edit.parentId && edit.parentId !== observed.parentId) throw conflict(p)
      const fd = fs.openSync(file,'wx+')
      try {
        const id = identity(fs.fstatSync(fd,{bigint:true}))
        fs.writeFileSync(fd,after)
        return record(id)
      }
      catch (e) { this.#removePartial(file,fd,after); throw e }
      finally { fs.closeSync(fd) }
    }
    const temp = path.join(path.dirname(file),'.vela-'+randomUUID())
    const fd = fs.openSync(temp,'wx',fs.statSync(file).mode & 0o777)
    let id
    try {
      try {
        id = identity(fs.fstatSync(fd,{bigint:true}))
        fs.writeFileSync(fd,after)
      } finally { fs.closeSync(fd) }
      this.#verify(edit)
      if (identity(stat(temp)) !== id) throw conflict(p)
      fs.renameSync(temp,file)
      return record(id)
    } catch (error) {
      try { if (id && identity(stat(temp)) === id) fs.rmSync(temp,{force:true}) } catch {}
      throw error
    }
  }
  #removeEmpty(created) {
    for (const {dir,info} of [...created].reverse()) {
      try { if (same(info,stat(dir))) fs.rmdirSync(dir) } catch { /* Preserve new files. */ }
    }
  }
  #commit(edits) {
    const created = [], reverse = []
    for (const e of edits) this.#verify(e)
    try {
      for (const e of edits) this.#write(e,created,reverse)
    } catch (e) {
      const failed = []
      for (const edit of reverse) {
        try {
          // A successful rollback recreates the file. Rebind only guards for
          // the exact original object that this transaction replaced.
          const id = this.#write(edit,[])
          const original = edits.find(x=>x.path===edit.path)
          const undo = this.#undo?.reverse.find(x=>x.path===edit.path&&x.id===original.id)
          // A reply checkpoint may still reference the file before rollback.
          // Chain only verified restorations for this draft, even across retries.
          const repaired = this.#draft.repaired ??= new Map(), k = key(edit.path)
          repaired.set(k,{from:repaired.get(k)?.from ?? original.id,id})
          if (undo) undo.id=id
          original.id=id
          if (this.#pending.has(key(edit.path))) this.#seen.set(key(edit.path),version(edit.after,id))
        } catch { failed.push(edit.path) }
      }
      this.#removeEmpty(created)
      if (failed.length) throw Error('Rollback incomplete. Review: ' + failed.join(', '), {cause:e})
      throw e
    }
    this.discard()
    return { reverse, created }
  }
  apply() {
    const edits = [...this.#pending.values()]
    if (edits.length) this.#undo = this.#commit(edits)
    return { count:edits.length }
  }
  undo() {
    if (this.#pending.size) throw Error('Apply or discard staged edits before undoing.')
    if (!this.#undo) return { count:0 }
    const {reverse,created} = this.#undo
    this.#commit(reverse)
    this.#removeEmpty(created)
    this.#undo = null
    return { count:reverse.length }
  }
}
