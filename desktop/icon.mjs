import fs from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
fs.mkdirSync('build',{recursive:true})
const svg=fs.readFileSync('ui/vela.svg','utf8').replace('0 0 32 32','-4 -4 40 40').replace('</defs>','</defs><rect x="-4" y="-4" width="40" height="40" rx="10" fill="#F6F5FF"/>')
const sizes=[16,24,32,48,64,128,256]
const header=Buffer.alloc(6+16*sizes.length)
header.writeUInt16LE(1,2)
header.writeUInt16LE(sizes.length,4)
let pos=header.length
const images=sizes.map((size,i)=>{
  const png=new Resvg(svg,{fitTo:{mode:'width',value:size}}).render().asPng()
  const offset=6+16*i
  header[offset]=header[offset+1]=size%256
  header.writeUInt16LE(1,offset+4)
  header.writeUInt16LE(32,offset+6)
  header.writeUInt32LE(png.length,offset+8)
  header.writeUInt32LE(pos,offset+12)
  pos+=png.length
  return png
})
fs.writeFileSync('build/icon.png',images.at(-1))
fs.writeFileSync('build/icon.ico',Buffer.concat([header,...images]))

