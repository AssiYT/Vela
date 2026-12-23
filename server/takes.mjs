import { createHash, randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'

const MAX_TAKES = 6
const MAX_TAKE = 2 * 1024 * 1024
const MAX_PROJECT = 8 * 1024 * 1024
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const stale = path => Error('Changed on disk since this draft was created: ' + path + '. Your current draft is unchanged.')
const metadata = ({id,name,time,files}) => ({id,name,time,files:files.length})
const records = p => Array.isArray(p.takes) ? p.takes : []
const hasMetadata = t => typeof t?.id === 'string' && typeof t.name === 'string' &&
  Number.isSafeInteger(t.time) && Array.isArray(t.files)

export function listTakes(p) {
  return records(p).filter(hasMetadata).slice(0,MAX_TAKES).map(metadata)
}

function find(p,id) {
  const take = typeof id === 'string' && records(p).find(t => t?.id === id)
  if (!take) throw Error('This take is no longer available.')
  if (!hasMetadata(take)) throw Error('This take is damaged.')
  return take
}

// Bind even an empty take or an all-new set of files to this project folder.
function checksum(p,w,{id,name,time,files}) {
  const info = lstatSync(w.root,{bigint:true})
  if (!info.isDirectory() || (p.root && p.root !== w.root)) throw Error('The project folder changed.')
  return digest([p.id,w.root,String(info.dev),String(info.ino),id,name,time,files])
}

// Read the disk version without resetting the overlay or editor read guards.
// A stamp catches same-content replacements between sessions.
function base(w,path) {
  const {stamp,content,parentId} = w.originalSnapshot(path)
  return {stamp,content,parentId,check:digest([stamp,content])}
}

export function saveTake(p,w,name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 64 ||
      !name.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(name)) throw Error('Give the take a name of 1–64 characters.')
  if (records(p).length >= MAX_TAKES) throw Error('Delete a take before saving another. Each project can keep six.')
  const changes = w.changes()
  const tooLarge = () => Error('This draft exceeds the 2 MiB limit for a take.')
  if (changes.reduce((n,c) => n + Buffer.byteLength(c.after),0) > MAX_TAKE) throw tooLarge()
  const take = {id:randomUUID(),name:name.trim(),time:Date.now(),files:[]}
  for (const {path,before,after} of changes) {
    const {content,check,parentId} = base(w,path)
    if (content !== before) throw stale(path)
    take.files.push({path,after,check,...(parentId && {parentId})})
  }
  take.checksum = checksum(p,w,take)
  if (bytes(take) > MAX_TAKE) throw tooLarge()
  const next = [take,...records(p)]
  if (bytes(next) > MAX_PROJECT) throw Error('Delete a take to free space. This project has an 8 MiB limit for takes.')
  p.takes = next
  return metadata(take)
}

export function restoreTake(p,w,id) {
  const take = find(p,id)
  if (take.files.length > 100 || bytes(take) > MAX_TAKE ||
      take.checksum !== checksum(p,w,take)) throw Error('This take is damaged or belongs to a different project folder.')
  const rollback = w.checkpoint()
  try {
    w.discard()
    for (const {path,after,check,parentId} of take.files) {
      const current = base(w,path)
      if (current.check !== check || (parentId && current.parentId !== parentId)) throw stale(path)
      w.stage(path,after,current.content === null,current)
    }
    if (w.changes().length !== take.files.length) throw Error('This take contains conflicting edits.')
    return metadata(take)
  } catch (error) {
    rollback()
    throw error
  }
}

export function deleteTake(p,id) {
  const take = find(p,id)
  p.takes = records(p).filter(t => t !== take)
  return metadata(take)
}
