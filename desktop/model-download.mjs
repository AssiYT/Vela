import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'

// Neither the renderer nor a redirect can select another model or filename.
const name='Qwen3.8-27B-UD-Q3_K_XL.gguf'
const source='https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/resolve/4af51b3542f775b0a8e4b310bfb3f17e01c306c9/'+name
const size=13146393504
const digest='7b20f0679da6f5c6ec7971e241630f44fe1e123e5c99bfea90c433268b355723'
const cdn=/^(?:huggingface\.co|cdn-lfs(?:-[a-z]+-\d+)?\.(?:hf|huggingface)\.co|cas-bridge\.xethub\.hf\.co|(?:[a-z0-9-]+\.)*cdn\.hf\.co)$/
const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
const same=(a,b)=>a&&b&&a.dev===b.dev&&a.ino===b.ino&&a.birthtimeNs===b.birthtimeNs
class DownloadError extends Error {}

async function transfer(file,signal,progress){
  const idle=new AbortController()
  const stop=AbortSignal.any([signal,idle.signal])
  const timer=setTimeout(()=>idle.abort(),90000)
  let url=new URL(source),response
  try{
    for(let redirects=0;;redirects++){
      stop.throwIfAborted()
      if(redirects>5||url.protocol!=='https:'||url.port||url.username||url.password||!cdn.test(url.hostname))
        throw new DownloadError('The model host returned an unsupported redirect.')
      response=await fetch(url,{signal:stop,credentials:'omit',redirect:'manual',referrerPolicy:'no-referrer',
        headers:{'Accept-Encoding':'identity'}})
      if(![301,302,303,307,308].includes(response.status))break
      const location=response.headers.get('location')
      await response.body?.cancel()
      response=undefined
      if(!location)throw new DownloadError('The model host returned an incomplete redirect.')
      url=new URL(location,url)
    }
    if(response.status!==200||!response.body)throw new DownloadError('The model host could not provide the file.')
    const length=response.headers.get('content-length')
    if(length!==null&&length!==String(size))throw new DownloadError('The model download has an unexpected size.')
    const hash=createHash('sha256')
    let bytes=0,next=0
    for await(const chunk of response.body){
      stop.throwIfAborted()
      timer.refresh()
      bytes+=chunk.byteLength
      if(bytes>size)throw new DownloadError('The model download exceeded the expected size.')
      hash.update(chunk)
      await file.writeFile(chunk)
      if(bytes===size||Date.now()>=next){
        progress(bytes)
        next=Date.now()+150
      }
    }
    stop.throwIfAborted()
    if(bytes!==size||hash.digest('hex')!==digest)
      throw new DownloadError('The model failed size or SHA-256 verification. Please try again.')
  }finally{
    clearTimeout(timer)
    if(response?.body&&!response.bodyUsed)await response.body.cancel().catch(()=>{})
  }
}

export async function downloadModel({parent,signal=new AbortController().signal,progress=()=>{}}){
  let folder,original,temp,file,owned
  try{
    signal.throwIfAborted()
    if(!path.isAbsolute(parent))throw new DownloadError('Choose an existing home folder.')
    folder=path.join(fs.realpathSync.native(parent),'Vela Models')
    try{fs.mkdirSync(folder,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
    original=stat(folder)
    if(!original?.isDirectory())throw new DownloadError('Vela Models must be a regular folder without links.')
    const target=path.join(folder,name)
    if(stat(target))throw new DownloadError('The model already exists. Select the existing Vela Models folder.')
    const {bavail,bsize}=fs.statfsSync(folder,{bigint:true})
    if(bavail*bsize<BigInt(size))throw new DownloadError('Free at least 13.2 GB for the model and try again.')
    temp=path.join(folder,'.'+randomUUID()+'.part')
    file=await fs.promises.open(temp,'wx',0o600)
    owned=await file.stat({bigint:true})
    if(!same(original,stat(folder)))throw new DownloadError('The model folder changed.')
    await transfer(file,signal,progress)
    await file.sync()
    const written=await file.stat({bigint:true})
    await file.close()
    signal.throwIfAborted()
    const current=stat(temp)
    if(!same(original,stat(folder))||!same(owned,current)||current.nlink!==1n||
       current.size!==BigInt(size)||current.mtimeNs!==written.mtimeNs)
      throw new DownloadError('The downloaded file changed before installation.')
    // Publish atomically. Unlike rename, link fails if another writer won.
    fs.linkSync(temp,target)
    return folder
  }catch(error){
    if(signal.aborted)throw new DOMException('Model download cancelled.','AbortError')
    if(error instanceof DownloadError)throw error
    if(error?.code==='ENOSPC')throw new Error('The model folder ran out of disk space.')
    if(error?.code==='EEXIST')throw new Error('A file already exists. No model was overwritten.')
    // Fetch and URL parsing errors can contain private signed CDN URLs.
    throw new Error('Model download failed. Check your connection and folder permissions, then try again.')
  }finally{
    if(file)await file.close().catch(()=>{})
    if(owned)try{
      if(same(original,stat(folder))&&same(owned,stat(temp)))fs.unlinkSync(temp)
    }catch{ /* Never delete a replacement or follow a changed folder. */ }
  }
}
