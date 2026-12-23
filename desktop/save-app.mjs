import fs from 'node:fs'
import path from 'node:path'

const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
const same=(a,b)=>a&&b&&a.dev===b.dev&&a.ino===b.ino&&a.birthtimeNs===b.birthtimeNs
const unchanged=(a,b)=>same(a,b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs

function folderName(input){
  const raw=typeof input==='string'?input.slice(0,512).normalize('NFKC'):''
  const name=raw.replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu,' ').replace(/\.{2,}/g,' ')
    .replace(/ +/g,' ').slice(0,64).replace(/[\ud800-\udbff]$/,'').replace(/^[ .]+|[ .]+$/g,'')
  if(!name)return 'Vela App'
  return /^(?:con|prn|aux|nul|com\d|lpt\d) *(?:\.|$)/i.test(name)?'Vela '+name:name
}

function copySource(source,out){
  const original=stat(source)
  if(!original?.isFile())throw Error('Choose a regular launcher and notices file, without links.')
  const input=fs.openSync(source,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0))
  try{
    if(!same(original,fs.fstatSync(input,{bigint:true})))throw Error('The export source changed.')
    const buffer=Buffer.allocUnsafe(64*1024)
    let bytes=0
    while(bytes<original.size){
      const count=fs.readSync(input,buffer)
      if(!count)throw Error('The export source was truncated.')
      fs.writeFileSync(out,buffer.subarray(0,count))
      bytes+=count
    }
    if(BigInt(bytes)!==original.size||!unchanged(original,stat(source)))throw Error('The export source changed.')
  }finally{fs.closeSync(input)}
}

export function saveDesktopApp({parent,name,html,launcher,notices,validate,format='windows'}){
  if(format!=='windows'&&format!=='browser')throw Error('Choose a supported export format.')
  if(typeof parent!=='string'||!path.isAbsolute(parent))throw Error('Choose an absolute destination folder.')
  if(typeof html!=='string'||!html.isWellFormed()||Buffer.byteLength(html)>8*1024*1024)
    throw Error('The app must be UTF-8 text up to 8 MiB.')
  const root=path.resolve(parent),base=folderName(name)
  const original=stat(root)
  if(!original?.isDirectory())throw Error('Choose an existing destination folder without links.')
  const check=()=>{
    const result=validate()
    if(result===false||typeof result?.then==='function')throw Error('Could not validate the current draft.')
  }
  check()
  let folder,created
  for(let n=1;n<=1000;n++){
    if(!same(original,stat(root)))throw Error('The destination folder changed.')
    folder=path.join(root,n===1?base:base+' ('+n+')')
    try{fs.mkdirSync(folder,{mode:0o700})}
    catch(error){
      if(error.code!=='EEXIST')throw error
      if(stat(folder)?.isSymbolicLink())throw Error('The destination is a link. Choose another folder.')
      continue
    }
    created=stat(folder)
    break
  }
  if(!created?.isDirectory())throw Error('Could not create a fresh app folder.')
  const owned=[]
  const current=()=>same(original,stat(root))&&same(created,stat(folder))
  const intact=({file,info})=>unchanged(info,stat(file))
  function write(filename,content,mode=0o600){
    if(!current())throw Error('The destination folder changed.')
    const file=path.join(folder,filename)
    const fd=fs.openSync(file,'wx',mode)
    let id
    try{
      id=fs.fstatSync(fd,{bigint:true})
      if(!current()||!same(id,stat(file)))throw Error('The destination file changed.')
      content(fd)
      fs.fsyncSync(fd)
    }finally{
      try{fs.closeSync(fd)}finally{
        if(current()){
          const info=stat(file)
          if(same(id,info)&&info.nlink===1n)owned.push({file,info})
        }
      }
    }
    if(owned.at(-1)?.file!==file)throw Error('The destination file changed.')
    return file
  }
  try{
    if(format==='browser'){
      const document=write('index.html',fd=>fs.writeFileSync(fd,html,'utf8'))
      check()
      if(!current()||!owned.every(intact))throw Error('The exported app changed during saving.')
      return {folder,document}
    }
    write('app.vela',fd=>fs.writeFileSync(fd,html,'utf8'))
    write('Notices.txt',fd=>copySource(notices,fd))
    const executable=write('App.exe',fd=>copySource(launcher,fd),0o700)
    check()
    if(!current()||!owned.every(intact))throw Error('The exported app changed during saving.')
    return {folder,executable}
  }catch(error){
    // Never descend into a replaced directory or remove a file added by someone else.
    for(const entry of owned.reverse()){
      try{if(current()&&intact(entry))fs.unlinkSync(entry.file)}catch{}
    }
    try{if(current())fs.rmdirSync(folder)}catch{}
    throw error
  }
}
