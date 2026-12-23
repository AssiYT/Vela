const {contextBridge,ipcRenderer}=require('electron')
if (process.isMainFrame) {
  const request=async (op,body)=>{
    const result=await ipcRenderer.invoke('vela:request',op,body)
    if(result.error)throw new Error(result.error)
    return result.value
  }
  contextBridge.exposeInMainWorld('vela',{
    version:process.argv.find(arg=>arg.startsWith('--vela-version='))?.split('=')[1],
    request,
    async download(id,progress){
      const receive=(_,job,bytes)=>{
        if(job===id&&typeof progress==='function'&&Number.isSafeInteger(bytes)&&bytes>=0)progress(bytes)
      }
      ipcRenderer.on('vela:download',receive)
      try{return await request('download',{id})}
      finally{ipcRenderer.removeListener('vela:download',receive)}
    },
    async run(body,write){
      // A quick run can finish before any progress IPC reaches the page.
      // Keep the terminal pair on the invoke channel and ignore late progress
      // belonging to an older run. The snapshot contains the entire turn.
      let received=false
      const onEvent=(_,chunk,id)=>{
        if(id!==body.runId)return
        received=true
        write(chunk)
      }
      ipcRenderer.on('vela:event',onEvent)
      let reply
      try { reply=await request('run',body) }
      finally { ipcRenderer.removeListener('vela:event',onEvent) }
      if(!received&&reply?.start)write(reply.start)
      if(!reply?.finish)throw Error('Missing final project state. Reload to review your draft.')
      write(reply.finish)
    }
  })
}

