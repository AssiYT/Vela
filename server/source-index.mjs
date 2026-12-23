import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import { hash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import { Workspace, mentionedPaths, uiWords, quotedPhrases } from './workspace.mjs'

// Only lookup keys go into FTS. Paths and metadata remain readable on this
// computer. Hashes of low-entropy identifiers are guessable.
export const term = word => hash('sha256', word.normalize('NFC').toLowerCase()).slice(0, 20)
export const tokens = text => text.match(/[\p{L}_$][\p{L}\p{M}\p{N}_$]*/gu) || []
export const parts = word => word.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[ _$]+/).filter(s => s.length > 1)
const inside = (parent, child) => {
  const rel = path.relative(parent, child)
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}

export function sourceWorkspace(root, data) {
  const w = new Workspace(root)
  const dir = w.root
  const projects = path.resolve(process.env.VELA_PROJECTS || path.join(data, 'projects'))
  if (path.relative(path.resolve(root), dir) || dir === path.parse(dir).root || inside(dir, homedir()) || inside(dir, data) ||
      (inside(data, dir) && (!inside(projects, dir) || projects === dir)) ||
      /^(?:\.|node_modules$|vendor$|secrets?$|credentials?$|private$|appdata$)/i.test(w.name) ||
      dir.split(path.sep).some(p => /^\.(?:ssh|aws|gnupg|git|azure|kube|config|codex)$/i.test(p)))
    throw Error('Choose a project folder outside private or system directories.')
  return w
}

const stop = /^(?:i|we|you|a|an|and|or|the|of|to|for|in|on|at|it|is|as|please|can|this|my|me|from|when|that|with|by|should|where|why|how|what|fix|change|update|find|add|make|use|show|file|function|class|const|export|import|return|button|component|method|label|called|project|code|js|ts|tsx|css|html)$/i
const postingLimit = 48
const codeName = /\p{Ll}\p{Lu}|[\p{L}\d]_[\p{L}\d]/u

// An older change can consume all seven retrieval slots. Under pressure
// prefer named files, a matched UI phrase and the short dependency chain.
export function sourceCandidates(query, memory, live, {labels,attached=0}={}) {
  const links=memory.flatMap(r=>r.paths)
  if(links.length+live.length<=Math.min(7,8-attached))return [...links,...live]
  const requested=new Set([...mentionedPaths(query)].map(p=>p.toLowerCase()))
  const first=new Set(live.filter(p=>requested.has(p.toLowerCase())||requested.has(path.posix.basename(p).toLowerCase())))
  const label=live.find(p=>labels?.has(p))
  if(label)first.add(label)
  const namedCode=(query.match(/\S+/gu)||[]).some(s=>codeName.test(s)&&!/[\\/]/.test(s)&&!/\.[a-z\d]{1,8}\b/i.test(s))
  if(namedCode||[...requested].some(p=>moduleExtension.test(p)))
    for(const p of live.slice(0,4))first.add(p)
  return [...first,...links,...live.filter(p=>!first.has(p))]
}

function queryTerms(query, named, files) {
  const weighted = new Map()
  for(const [,name] of query.matchAll(/\b(?:function|method|class)\s+[`'"]?([\p{L}_$][\p{L}\p{M}\p{N}_$]{1,95})(?![\p{L}\p{M}\p{N}_$])/giu)){
    if(!stop.test(name))named.add(name.toLowerCase())
  }
  function add(s, weight) {
    if (!s || s.length > 240) return
    const word = s.toLowerCase()
    weighted.set(word, Math.max(weighted.get(word) || 0, weight))
  }
  for (const file of files) {
    add(file, 8)
    add(path.posix.basename(file), 5)
  }
  for (const value of quotedPhrases(query)) {
    if(value.length>1)add(tokens(value).join(' '), 7)
  }
  const words = tokens(query)
  if (words.length === 1) add(words[0],5)
  for (let i=0; i<words.length; i++) {
    const word = words[i]
    // A visible label can begin with a common verb, e.g. "Change Profile".
    if(stop.test(word)&&/^\p{Lu}/u.test(word)&&/^\p{Lu}/u.test(words[i+1]||''))add(word+' '+words[i+1],1)
    if (stop.test(word) || word.length < 2 || word.length > 96) continue
    if (codeName.test(word)) named.add(word.toLowerCase())
    add(word, named.has(word.toLowerCase())||/[_$\d]/u.test(word) ? 5 : 2)
    if (words[i+1] && !stop.test(words[i+1])) add(word+' '+words[i+1], 1)
  }
  return [...weighted].sort((a,b) => b[1]-a[1]).slice(0,12)
}

// Two common terms can identify a single file outside both first pages.
// Intersect in the index before LIMIT. Use the best pair as a score floor
// so the same evidence cannot accumulate across overlapping pairs.
function intersectTerms(matches, terms, scores) {
  let probes = 0
  for (let i=0; i<terms.length; i++) {
    const a = terms[i]
    for (const b of terms.slice(i+1)) {
      if ((!a.capped && !b.capped) || a.key === b.key) continue
      if (++probes > 3) return
      const hits = matches.all(a.expression + ' AND ' + b.expression)
      if (hits.length === postingLimit) continue
      const floor = 4 * (a.weight + b.weight) / Math.log2(hits.length + 2)
      for (const {rowid} of hits) scores.set(rowid, Math.max(scores.get(rowid) || 0, floor))
    }
  }
}

// A file that matches three common clues can be missing from every
// truncated list, even after pairwise intersections. Run one bounded join
// on the stored keys before selecting files for live validation.
function intersectCommon(reader,common,scores,labelHits){
  if(common.length<3||common.length>8)return
  let hits=reader.joint.all(common.map(t=>t.expression).join(' AND '))
  // Descriptions of the symptom can include common words found only in
  // implementations. Retry a literal label plus at least two path terms.
  if(!hits.length&&common.some(t=>t.label)){
    const focused=common.filter(t=>t.label||t.path)
    if(focused.length>=3&&focused.length<common.length&&focused.filter(t=>t.path&&!t.label).length>=2){
      common=focused
      hits=reader.joint.all(common.map(t=>t.expression).join(' AND '))
    }
  }
  if(!hits.length||hits.length>postingLimit*4)return
  let best=-1,rows=[]
  for(const {rowid,path:file} of hits){
    // “Show history” also occurs in every showHistory.tsx. An actual
    // history directory distinguishes the requested feature.
    const folders=path.posix.dirname(file).normalize('NFC').toLowerCase().split('/')
    const n=common.filter(t=>folders.includes(t.word)).length
    if(n>best){best=n;rows=[]}
    if(n===best)rows.push(rowid)
  }
  if(rows.length>=postingLimit)return
  const floor=6*common.reduce((n,t)=>n+t.weight,0)/Math.log2(rows.length+2)
  const label=rows.length<=6&&common.some(t=>t.label)
  for(const id of rows){
    scores.set(id,Math.max(floor,scores.get(id)||0))
    if(label)labelHits?.add(id)
  }
}

const moduleExtension = /\.[cm]?[jt]sx?$/
// Ignore comments and strings except relative module specifiers. Compare
// paths as text. Never follow a source-derived import path on disk.
// Return true for a use or the exported spelling for a re-export.
function usesBinding(file,text,target,word) {
  const stem=target.replace(moduleExtension,'')
  // The bounded slice can end halfway through an escape or an import.
  const source=text.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\x60(?:[^\x60\\]|\\[\s\S])*(?:\x60|\\?$)|"(?:[^"\\]|\\[\s\S])*(?:"|\\?$)|'(?:[^'\\]|\\[\s\S])*(?:'|\\?$)/g,
    s=>/^["']\.\.?\/[\w./@-]{1,240}["']$/.test(s)?s:' ')
  const imports=/(?:^|;)[ \t]*(import|export)\s*(?:\{([^{}]{1,2048})\}|\*(?:\s*as\s+([\w$]+))?)\s*from\s*["'](\.\.?\/[^"'\r\n]{1,240})["']/gm
  for(const match of source.matchAll(imports)){
    const [,kind,list,namespace,spec]=match
    const base=path.posix.join(path.posix.dirname(file),spec)
    if(base!==target&&base!==stem&&base+'/index'!==stem&&
        !(base.endsWith('.js')&&base.slice(0,-3)===stem&&/\.tsx?$/.test(target)))continue
    if(kind==='export'&&!list&&!namespace)return source.match(/\bexport\b/g)?.length===1?word:null
    for (const item of list?.split(',')||['*']){
      const [name,local=name]=item.trim().split(/\s+as\s+/)
      if(!namespace&&name.toLowerCase()!==word)continue
      if(kind==='export')return namespace?null:local.toLowerCase()
      const body=source.slice(match.index+match[0].length).replace(/["'][^"']*["']/g,' ')
      if(namespace){
        for(const [,object,member] of body.matchAll(/(?<![\w$])([\w$]{1,96})\s*\.\s*([\w$]{1,96})/g))
          if(object===namespace&&member.toLowerCase()===word)return true
        return false
      }
      return tokens(body.replace(/\.\s*[\p{L}_$][\p{L}\p{M}\p{N}_$]*/gu,' ')).includes(local)
    }
  }
}

// Follow at most two re-exports within the original four-read and 40-stamp
// caps. Prefer a direct use and keep all stronger matches ahead of it.
function promoteCaller(reader,found,anchor,budget,limit){
  const first=found[0]
  if(first?.id!==anchor.id||!moduleExtension.test(first.path))return
  const slot=found.findIndex(f=>f.score<=anchor.gain)
  if(slot===0||slot<0&&found.length===limit)return
  let left=Math.min(4,Math.floor((budget-3)/2))
  const via=[]
  const key=name=>tokens(name).sort((a,b)=>b.length-a.length)[0]
  const current=h=>{try{return reader.w.indexStamp(h.path)===h.stamp}catch{return false}}
  let target=first.path,word=anchor.word
  while(left>0){
    const {name,dir}=path.posix.parse(target)
    const folder=path.posix.basename(dir),stem=key(name==='index'?folder:name)
    if(!stem)return
    const moduleTerm='i'+term(stem)
    const matches=name==='index'?'('+moduleTerm+' OR i'+term('index')+')':moduleTerm
    const probes=['r'+term(word)+' AND '+matches]
    // Narrow wildcard exports to the target directory before the posting cap.
    const near=tokens(dir).slice(-3)
    if(via.length<2&&near.length&&key(name))
      probes.push(['r'+term('export'),'i'+term(key(name)),...near.map(s=>'p'+term(s))].join(' AND '))
    let next
    const seen=new Set([first.id,...via.map(h=>h.id)])
    for(const expression of probes){
      if(!left||next)break
      for(const {rowid} of reader.matches.all(expression)){
        if(!left)break
        if(seen.has(rowid))continue
        seen.add(rowid)
        const hit=reader.get.get(rowid)
        if(!hit||!moduleExtension.test(hit.path)||/(?:^|\/)(?:private|appdata)\//i.test(hit.path))continue
        hit.id=rowid
        left--
        try {
          if(!current(hit))continue
          const use=usesBinding(hit.path,reader.w.inspect(hit.path).slice(0,65536),target,word)
          if(!use||!current(hit))continue
          if(use!==true){if(via.length<2)next??={hit,word:use};continue}
          if(!current(first)){found.shift();return}
          if(!via.every(current))return
          const prefix=found.slice(0,slot<0?found.length:slot)
          const selected=new Map()
          for(const row of [...prefix,hit,...via,...found])selected.set(row.path,row)
          found.splice(0,found.length,...[...selected.values()].slice(0,limit))
          return
        }catch{ /* Keep the ordinary ranking if a candidate disappears. */ }
      }
    }
    if(!next)return
    via.push(next.hit)
    target=next.hit.path
    word=next.word
  }
}

// Node worker threads resolve their entry and relative imports on disk.
// The worker, this module and workspace.mjs are unpacked together at build time.
export function sourceWorkerURL(moduleURL=import.meta.url, electron=process.versions.electron) {
  const workerURL = new URL('./source-worker.mjs', moduleURL)
  if (electron) workerURL.pathname = workerURL.pathname.replace('/app.asar/server/', '/app.asar.unpacked/server/')
  return workerURL
}

// One worker at a time bounds simultaneous disk traffic across project switches.
// The main thread does only bounded posting probes and a few live stamp checks.
export class SourceIndex {
  #data
  #dir
  #jobs = new Map()
  #states = new Map()
  #roots = new Map()
  #queue = Promise.resolve()
  #reader
  #closed = false

  constructor(dataDir) {
    fs.mkdirSync(dataDir, { recursive:true, mode:0o700 })
    this.#data = fs.realpathSync.native(dataDir)
    this.#dir = path.join(this.#data, 'source-index')
    fs.mkdirSync(this.#dir, { recursive:true, mode:0o700 })
  }

  #file(id) {
    if (typeof id !== 'string' || !id || id.length > 512) throw Error('Invalid project ID.')
    if (!fs.lstatSync(this.#dir).isDirectory() || fs.realpathSync.native(this.#dir) !== this.#dir)
      throw Error('Invalid source index directory.')
    const file = path.join(this.#dir, hash('sha256', id) + '.sqlite')
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const stat = fs.lstatSync(file + suffix, { throwIfNoEntry:false })
      if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('Invalid source index file.')
    }
    return file
  }
  #disconnect(id) {
    if (this.#reader && (!id || id === this.#reader.id)) {
      this.#reader.db.close()
      this.#reader = undefined
    }
  }
  #open(id) {
    if (this.#closed || this.#jobs.get(id)?.cancelled) return
    if (this.#reader?.id === id) return this.#reader
    this.#disconnect()
    const file = this.#file(id)
    if (!fs.existsSync(file)) return
    const db = new DatabaseSync(file, { readOnly:true, timeout:0 })
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
      const meta = db.prepare('SELECT root, stats FROM meta WHERE id=1').get()
      // Cancelling a rebuild can leave the prior SQLite snapshot intact.
      // Reuse it only for the folder currently bound to this project.
      if (!meta || this.#roots.has(id) && this.#roots.get(id) !== meta.root) {
        db.close()
        return
      }
      const stats = JSON.parse(meta.stats)
      // Older versions committed progress batches without a final timestamp.
      if (!stats?.updatedAt) { db.close(); return }
      const w = sourceWorkspace(meta.root, this.#data)
      const matches = db.prepare('SELECT rowid FROM words WHERE words MATCH ? LIMIT ' + postingLimit)
      const joint = db.prepare('SELECT m.rowid, f.path FROM (SELECT rowid FROM words WHERE words MATCH ? LIMIT ' +
        (postingLimit*4+1) + ') m JOIN files f ON f.id=m.rowid')
      const get = db.prepare('SELECT path,stamp FROM files WHERE id=?')
      this.#roots.set(id, w.root)
      this.#states.set(id, stats)
      this.#reader = {id, db, w, matches, get, joint}
      return this.#reader
    } catch (e) { db.close(); throw e }
  }
  status(id) {
    if (!this.#states.has(id)) {
      try { this.#open(id) } catch { /* Missing, busy or stale index. */ }
    }
    const job = this.#jobs.get(id)
    return {files:0, ...this.#states.get(id), busy:!!job, scanned:job?.scanned || 0}
  }

  async refresh(id, root, {force=false}={}) {
    if (this.#closed) throw Error('Source index closed.')
    const w = sourceWorkspace(root, this.#data)
    const current = this.#jobs.get(id)
    if (current) {
      if (current.root !== w.root) throw Error('A different folder is being indexed.')
      if (force && current.worker) current.again=true
      return current.promise
    }
    this.#file(id)
    if (this.#roots.get(id)!==w.root) this.#states.delete(id)
    this.#roots.set(id,w.root)
    if (this.#reader?.id === id) {
      if (this.#reader.w.root !== w.root) this.#disconnect(id)
      else this.#reader.w = w
    }
    // Keep a queued caller's promise independent of the scheduling chain so
    // pause() can release it immediately without starting a second worker.
    const job = {root:w.root, state:new Int32Array(new SharedArrayBuffer(4)), ...Promise.withResolvers()}
    this.#jobs.set(id, job)
    this.#queue = this.#queue.then(async () => {
      if (job.cancelled) return
      try {
        const stats = await this.#scan(id, job)
        if (!stats.cancelled) this.#states.set(id, stats)
        if (job.again && !stats.cancelled && !job.paused && !this.#closed) {
          // A save may change a path already scanned. Coalesce forced requests
          // into one fresh pass behind any projects already waiting.
          this.#jobs.delete(id)
          job.resolve(this.refresh(id,job.root))
        } else job.resolve(stats)
      } catch (error) { job.reject(error) }
      finally { if (this.#jobs.get(id)===job) this.#jobs.delete(id) }
    })
    return job.promise
  }

  #scan(id, job) {
    return new Promise((resolve,reject) => {
      const workerURL = sourceWorkerURL()
      if (!fs.existsSync(workerURL)) throw Error('Missing source index worker. Reinstall Vela to restore indexing.')
      const worker = job.worker = new Worker(workerURL, {
        workerData:{file:this.#file(id), root:job.root, data:this.#data, state:job.state}, execArgv:[]
      })
      let result, failure
      worker.on('message', msg => {
        if (msg.done) result = msg.stats
        else job.scanned = msg.scanned
      })
      worker.once('error', error => { failure = error })
      worker.once('exit', code => {
        if (job.cancelled) resolve({files:this.#states.get(id)?.files || 0, cancelled:true})
        else if (result && code === 0 && !failure) resolve(result)
        else reject(failure || Error('Indexing stopped before completion.'))
      })
    })
  }

  find(id, query, limit=6, options={}) {
    if (typeof query !== 'string' || !Number.isInteger(limit) || limit < 1) return []
    let reader
    try {
      reader = this.#open(id)
      if (!reader) return []
      // Pin one short WAL snapshot across posting probes and path lookups.
      reader.db.exec('BEGIN')
      const scores = new Map(), terms = [], common = [], named = new Set()
      let precise=false
      const labelHits=options?.labels instanceof Set ? new Set() : null
      let anchor
      const requested=mentionedPaths(query)
      const ui=new Set([...uiWords(query)].map(s=>s.toLowerCase()))
      for (const [word, weight] of queryTerms(query.slice(0,14000), named, requested)) {
        // Distinct FTS terms for paths, declarations, labels, imports and uses
        // keep a common reference from crowding a later definition out.
        const key = term(word), fields = []
        let largest = 0, definition
        for (const [kind, boost] of [['p',7],['d',9],['l',6],['i',2],['r',1]]) {
          const hits = reader.matches.all(kind + key)
          if(labelHits&&kind==='l'&&(word.includes(' ')||hits.length<=2&&ui.has(word))&&hits.length<=6)
            for(const hit of hits)labelHits.add(hit.rowid)
          if(hits.length===1 && weight>=5 && (kind==='p'&&word.includes('.') || kind==='d'&&named.has(word) || kind==='l'&&weight===7))precise=true
          if (hits.length) fields.push(kind + key)
          largest = Math.max(largest, hits.length)
          const gain = weight * boost / Math.log2(hits.length + 2)
          if (kind==='d' && hits.length===1) definition=hits[0].rowid
          if (!anchor && kind==='r' && definition && weight>=5 && limit>1 && options?.useSites!==false &&
              (hits.length>=Math.min(limit,20) || named.has(word)) && /^[\p{L}_$][\p{L}\p{M}\p{N}_$]{3,95}$/u.test(word)) {
            anchor={id:definition,word,gain}
          }
          for (const {rowid} of hits) {
            let score=(scores.get(rowid)||0)+gain
            // Posting keys are case folded. Prefer the exact spelling on ties.
            if(kind==='p'&&hits.length>1&&hits.length<=8&&word.includes('.')&&requested.size){
              const file=reader.get.get(rowid)?.path
              if(file&&(requested.has(file)||requested.has(path.posix.basename(file))))score+=0.01
            }
            scores.set(rowid,score)
          }
        }
        if (largest===postingLimit && weight>=2 && fields.length) {
          const label=weight===7&&(word.includes(' ')||ui.has(word))&&fields.includes('l'+key)
          const exact=word.includes('.')&&fields.includes('p'+key)
          const expression=label?'l'+key:exact?'p'+key:'('+fields.join(' OR ')+')'
          common.push({word,weight,expression,label,path:fields.includes('p'+key)})
        }
        if (largest > 1 && (weight === 2 || weight === 5) && !word.includes('.')) {
          terms.push({key,weight,capped:largest === postingLimit,expression:'(' + fields.join(' OR ') + ')'})
        }
      }
      intersectTerms(reader.matches,terms,scores)
      if(!precise)intersectCommon(reader,common,scores,labelHits)
      const found = []
      let budget=40
      for (const [rowid,score] of [...scores].sort((a,b)=>b[1]-a[1]).slice(0,budget)) {
        const hit = reader.get.get(rowid)
        if (!hit) continue
        try {
          budget--
          if (reader.w.indexStamp(hit.path) === hit.stamp) found.push({...hit,id:rowid,score})
        } catch { /* Links, deleted files and changed policies invalidate this result. */ }
        if (found.length === Math.min(limit,20)) break
      }
      if (anchor) promoteCaller(reader,found,anchor,budget,Math.min(limit,20))
      if(labelHits)for(const hit of found)if(labelHits.has(hit.id))options.labels.add(hit.path)
      return found.map(hit=>hit.path)
    } catch { return [] } // Retrieval is optional. Regular workspace tools still work.
    finally { if (reader?.db.isTransaction) reader.db.exec('ROLLBACK') }
  }

  async pause(id) {
    const job = this.#jobs.get(id)
    if (!job) return
    job.paused=true
    // 0 = scanning, 1 = cancelled, 2 = committing a complete snapshot.
    if (Atomics.compareExchange(job.state,0,0,1) === 0) {
      job.cancelled = true
      if (!job.worker) {
        this.#jobs.delete(id)
        job.resolve({files:this.#states.get(id)?.files || 0, cancelled:true})
        return
      }
      // A long filesystem operation can delay cooperative cancellation.
      const timer = setTimeout(() => job.worker.terminate(), 1000).unref()
      try { await job.promise.catch(() => {}) } finally { clearTimeout(timer) }
      return
    }
    await job.promise.catch(() => {})
  }
  async clear(id) {
    if (this.#jobs.has(id)) await this.pause(id)
    this.#disconnect(id)
    this.#states.delete(id)
    this.#roots.delete(id)
    const file = this.#file(id)
    for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(file + suffix, {force:true})
  }
  async close() {
    this.#closed = true
    this.#disconnect()
    await Promise.all([...this.#jobs.keys()].map(id => this.pause(id)))
  }
}
