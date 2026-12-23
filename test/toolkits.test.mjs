import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bundle} from '../server/bundle.mjs'
import {toolkits,toolkitHint} from '../server/toolkits.mjs'
import {checkPortableAssets} from '../ui/preview-assets.js'

const samples={three:'THREE.WebGLRenderer','chart.js/auto':'Chart',dayjs:'dayjs','decimal.js':'Decimal','lucide-react':'Search',zod:'z','matter-js':'Matter'}
for(const [name,kit] of Object.entries(toolkits)){
  test('offline import and attribution for '+name,async()=>{
    const reads=[]
    const {code,warnings}=await bundle({read:path=>{
      reads.push(path)
      return kit.example+';globalThis.example='+samples[name]
    }},'main.js')
    assert.deepEqual(reads,['main.js'])
    assert.equal(warnings.length,0)
    assert.ok(code.includes(name.split('/')[0]+' '))
    assert.match(code,/copyright/i)
    assert.doesNotMatch(code,/node_modules\/|[A-Za-z]:[\\/]Users[\\/]/)
    if(name==='lucide-react')assert.ok(code.length<80000,'Avoid including the full icon catalog')
    const script={localName:'script',hasAttribute:()=>false,getAttribute:()=>null,attributes:[],textContent:code}
    checkPortableAssets({querySelectorAll:s=>s==='template'?[]:[script]},true)
  })
}

test('library allowlist is exact, with no arbitrary disk resolution',async()=>{
  for(const name of ['three/addons','zod/../other','lucide-react/dist','constructor','__proto__','https://invalid.invalid/a.js']){
    const reads=[]
    await assert.rejects(bundle({read:path=>{reads.push(path);return 'import "' +name+'"'}},'main.js'))
    assert.deepEqual(reads,['main.js'])
  }
  assert.equal(toolkitHint('Change the heading'), '')
  assert.match(toolkitHint('Add 2D physics with Matter.js'),/matter-js/)
  assert.match(toolkitHint('3D viewer with schema validation'),/three/)
  const {code}=await bundle({read:()=>"import Chart from 'chart.js'; window.example=Chart"},'main.js')
  assert.match(code,/chart\.js 4\./)
})
