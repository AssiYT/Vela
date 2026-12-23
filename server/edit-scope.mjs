// An explicit write allowlist is separate from preview matches and the
// files Vela can read. A missing attachment must never lift the limit.
export function editScope(b,workspace){
  if(b.editOnly===undefined)return
  const files=b.editOnly
  if(!['auto','fast','deep'].includes(b.mode)||!Array.isArray(files)||!files.length||
    files.length>100||new Set(files).size!==files.length||!Array.isArray(b.pins))
    throw Error('Select between 1 and 100 pinned files for this edit.')
  for(const path of files){
    if(typeof path!=='string'||path.includes('\\')||!b.pins.includes(path))
      throw Error('Only explicitly pinned files can be edit targets.')
    let present=false
    try{present=workspace.has(path)}catch{}
    if(!present)throw Error('A pinned file is unavailable. Check your attachments before sending.')
  }
  return files.slice()
}

export function requireTargets(scope,paths){
  if(scope&&paths.some(path=>!scope.includes(path)))
    throw Error('Edits are limited to the selected pins. Change only allowed files or explain which other file is needed.')
}
