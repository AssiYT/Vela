import {fileURLToPath} from 'node:url'
import {appRuntime} from '../desktop/bundle-app.mjs'
try{
  const verified=appRuntime(fileURLToPath(new URL('../',import.meta.url)))
  console.log('Verified app launcher and notices',verified.launcher)
}catch{
  console.error('Build the Windows launcher first. Run pwsh -NoProfile -File scripts/build-app-host.ps1.')
  process.exitCode=1
}
