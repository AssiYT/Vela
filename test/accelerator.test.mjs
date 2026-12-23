import test from 'node:test'
import assert from 'node:assert/strict'
import {tunedProfile,isTarget,detectTuned,lightDesktop} from '../server/accelerator.mjs'

test('extra headroom is limited to one lightly occupied 16 GiB target',()=>{
 const board='NVIDIA GeForce RTX 5070 Ti, 12.0, 16303, '
 for(const used of [620,768])assert.equal(lightDesktop(board+used+'\r\n'),true)
 for(const used of [0,-5,769,15020,NaN,'N/A','700 MiB','', '7e2', '700\n'+board+700])
   assert.equal(lightDesktop(board+used),false)
 for(const from of ['5070 Ti','12.0','16303'])assert.equal(lightDesktop(board.replace(from,'0')+'710'),false)
})
test('tuned profile is restricted to the measured single GPU and two GGUFs',async()=>{
 assert.ok(isTarget('NVIDIA GeForce RTX 5070 Ti, 12.0\r\n'))
 for(const other of ['NVIDIA GeForce RTX 5070 Ti Laptop GPU, 12.0','NVIDIA GeForce RTX 5070 Ti, 8.6','NVIDIA GeForce RTX 5070 Ti, 12.0\nNVIDIA GeForce RTX 5070 Ti, 12.0',''])assert.equal(isTarget(other),false)
 assert.equal(await detectTuned('absent/engine'),false)
 const dense='Qwen3.8-27B-UD-Q3_K_XL.gguf'
 const moe='Qwen3.6-35B-A3B-UD-IQ3_S.gguf'
 assert.equal(tunedProfile(dense,40960).VELA_MTP_VOCAB,'98304')
 assert.equal(tunedProfile(moe,65536).VELA_MOE_WARP,'1')
 assert.equal(tunedProfile(moe,131072),null)
 assert.equal(tunedProfile(dense,65536),null)
 assert.equal(tunedProfile('other.gguf',24576),null)
})
