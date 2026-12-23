import './scripts/build-toolkits.mjs'
import {build} from 'esbuild'
import {copyFileSync} from 'node:fs'
await build({entryPoints:['ui/main.jsx'],bundle:true,format:'esm',target:'es2022',minify:true,jsx:'automatic',outdir:'public',loader:{'.woff2':'file'},logLevel:'info',define:{'process.env.NODE_ENV':'"production"'}})
copyFileSync('ui/vela.svg','public/vela.svg')
await build({entryPoints:['ui/try-page.jsx'],bundle:true,format:'iife',globalName:'previewCheck',jsx:'automatic',
  target:'es2022',minify:true,loader:{'.css':'empty'},outfile:'public/try-page.js',define:{'process.env.NODE_ENV':'"production"'}})
