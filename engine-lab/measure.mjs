// Default mode only reads existing JSON. --run explicitly opts in to seven local launches.
import {execFileSync} from 'node:child_process'
import {existsSync, mkdirSync, readFileSync, statSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs, isDeepStrictEqual} from 'node:util'
import assert from 'node:assert/strict'

const {values: options} = parseArgs({options: {
  run:{type:'boolean'}, engine:{type:'string'}, model:{type:'string'}, dir:{type:'string'}
}})
const baseline = fileURLToPath(new URL('../docs/engine/', import.meta.url))
const bench = fileURLToPath(new URL('../bench/engine.mjs', import.meta.url))
const dir = options.dir ? resolve(options.dir) : baseline
const trials = ['custom3','clone3','tail3','iq3','iq4','custom9','adaptive9']
const read = (root,name) => JSON.parse(readFileSync(resolve(root,name+'.json'), 'utf8'))
const labels = ['code','prose','short','repeat','reuse','long','same']

if (options.run) {
  if (!options.engine || !options.model || !options.dir) {
    throw Error('Provide --engine, --model and a new --dir for --run.')
  }
  const engine = resolve(options.engine), model = resolve(options.model)
  if (!statSync(engine).isFile() || !statSync(model).isFile()) throw Error('Expected two files.')
  if (statSync(model).size !== read(baseline, 'custom3').modelBytes) {
    throw Error('The model size differs from the original 27B GGUF.')
  }
  if (existsSync(dir)) throw Error('Use a new --dir to preserve earlier runs.')
  mkdirSync(dir)
  for (const name of trials) {
    const config = read(baseline, name)
    const env = {...process.env}
    for (const key of Object.keys(env)) {
      if (/^(VELA_|LLAMA_ARG_|GGML_CUDA_GRAPH_CHUNK_SIZE$)/i.test(key)) delete env[key]
    }
    Object.assign(env, config.overrides)
    console.log('Measuring', name)
    execFileSync(process.execPath, [bench, '--parity', '--engine', engine, '--model', model,
      '--extra', JSON.stringify(config.flags), '--out', resolve(dir,name+'.json')],
      {env, stdio:'inherit', windowsHide:true})
  }
} else if (options.engine || options.model) {
  throw Error('Remove --engine and --model to analyze logs, or explicitly specify --run.')
}

const results = Object.fromEntries(trials.map(name => [name,read(dir,name)]))
const sum = (rows, key) => rows.reduce((total,row) => total + row[key],0)
const drafts = rows => sum(rows,'n_draft_accepted')+'/'+sum(rows,'n_draft')
const summary = [], pairs = []
for (const name of trials) {
  const data = results[name], saved = read(baseline, name)
  assert.equal(data.complete,true,name+' is incomplete')
  assert.equal(data.engineHash,results.custom3.engineHash,name+' uses another executable')
  assert.deepEqual(data.libraryHashes,results.custom3.libraryHashes,name+' uses other libraries')
  assert.deepEqual(data.flags,saved.flags,name+' has unexpected server flags')
  assert.deepEqual(data.overrides,saved.overrides,name+' has unexpected experimental settings')
  assert.deepEqual(data.sampler,saved.sampler,name+' has unexpected sampler settings')
  assert.equal(data.modelBytes,saved.modelBytes,name+' has unexpected GGUF size')
  assert.equal(data.adaptive,name==='adaptive9',name+' has unexpected adaptive status')
  const rows = data.rows
  assert.deepEqual(rows.map(r=>r.label),labels)
  for (const row of rows) {
    for (const key of ['count','n_draft','n_draft_accepted','decodeMs','prefillMs','cachedTokens']) {
      assert(Number.isFinite(row[key]) && row[key]>=0, name+' has invalid '+key)
    }
    for (const key of ['tokenHash','textHash']) assert.match(row[key],/^[0-9a-f]{64}$/)
  }
  const control = name.endsWith('9') ? 'custom9' : 'custom3'
  const ref = results[control].rows
  const same = rows.map((r,i) => ['tokenHash','textHash','count'].every(k=>r[k]===ref[i][k]))
  const matched = rows.filter((_,i)=>same[i]), original = ref.filter((_,i)=>same[i])
  summary.push({name,control,match:matched.length+'/7',tokens:sum(rows,'count'),
    accepted:drafts(rows),decodeMs:sum(rows,'decodeMs').toFixed(3),
    prefillMs:sum(rows,'prefillMs').toFixed(3),
    changed:labels.filter((_,i)=>!same[i]).join(', ') || '-'})
  if (name===control) continue
  if (!isDeepStrictEqual(rows.map(r=>r.cachedTokens),ref.map(r=>r.cachedTokens))) {
    console.warn(name+': cache counts differ. Inspect the raw rows before comparing times.')
  }
  const before = sum(original,'decodeMs'), after = sum(matched,'decodeMs')
  pairs.push({name,control,tokens:sum(matched,'count'),beforeDrafts:drafts(original),
    afterDrafts:drafts(matched),beforeMs:before.toFixed(3),afterMs:after.toFixed(3),
    delta:before ? ((after/before-1)*100).toFixed(2)+'%' : 'n/a'})
}
console.log('All rows. Drafts are accepted/proposed. A match requires identical token and text hashes.')
console.table(summary)
console.log('Decode time on identical outputs only. Filtering changed outputs can bias comparisons.')
console.table(pairs)
