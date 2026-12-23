import {build} from 'esbuild'
import {readFileSync as file,writeFileSync,mkdirSync,renameSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {toolkits} from '../server/toolkits.mjs'

const root=dirname(import.meta.dirname)
const manifest=JSON.parse(file(join(root,'package-lock.json'),'utf8')).packages
const target=join(root,'build','toolkits.json')
const packages={}
for(const name of Object.keys(toolkits)){
  const entry=JSON.stringify(name)
  const named=!['matter-js','dayjs'].includes(name)
  const defaults=!['three','lucide-react'].includes(name)
  const contents=(named?'export * from '+entry+';':'')+(defaults?'export {default} from '+entry+';':'')
  const bundle=await build({absWorkingDir:root,stdin:{contents,resolveDir:root,sourcefile:'library.js'},
    format:'esm',target:'es2022',platform:'browser',external:['react'],minify:name!=='lucide-react',bundle:true,write:false,
    legalComments:'none',metafile:true,tsconfigRaw:{},define:{'process.env.NODE_ENV':'"production"'}})
  const used=new Set()
  for(const path in bundle.metafile.inputs){
    if(path==='library.js')continue
    const pkg=path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]
    if(!pkg||!manifest['node_modules/'+pkg]?.integrity||path.indexOf('/node_modules/')!==-1)throw Error('Unpinned package in '+path)
    used.add(pkg)
  }
  for(const out of Object.values(bundle.metafile.outputs))
    if(out.imports.some(row=>row.path!=='react'))throw Error('Unexpected external module in '+name)
  const notices=[]
  for(const pkg of [...used].sort()){
    let license
    for(const f of ['LICENSE','LICENSE.md','LICENCE.md','LICENCE']){
      try{license=file(join(root,'node_modules',pkg,f),'utf8');break}catch{}
    }
    if(!license)throw Error('Missing license for '+pkg)
    notices.push(pkg+' '+manifest['node_modules/'+pkg].version+'\n'+license.trim())
  }
  let compiled=bundle.outputFiles[0].text
  if(name==='lucide-react'){
    // A flat bundle loses the package's per-icon sideEffects:false boundary.
    // Restore it only on calls with the pinned package's static icon literals.
    compiled=compiled.replace('__export(icons_exports, {','/* @__PURE__ */ __export(icons_exports, {')
      .replace(/^__iconData\d*\.node;$/gm,'')
      .replace(/^(var \w+ = )createLucideIcon\((__iconData\d*)\);$/gm,'$1/* @__PURE__ */ createLucideIcon($2);')
  }
  packages[name]={contents:compiled,notices:notices.join('\n\n')}
}
mkdirSync(dirname(target),{recursive:true})
const tmp=target+'.'+randomUUID()
try{
  writeFileSync(tmp,JSON.stringify(packages),{flag:'wx'})
  renameSync(tmp,target)
}finally{rmSync(tmp,{force:true})}
