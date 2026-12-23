import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { prepareDiagnostics, verifyEngine } from '../desktop/diagnostics.mjs'

function folder(t, prefix = 'vela-verify-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return dir
}

test('diagnostics isolate projects and model discovery before server initialization', t => {
  const dir = folder(t), root = realpathSync.native(dir)
  const env = {
    VELA_DATA: dir, VELA_PROJECTS: 'external-projects', VELA_MODELS: 'external-models',
    VELA_BASE_URL: 'external-api', VELA_API_KEY: 'external-key', VELA_MODEL: 'external-name', VELA_LLAMA: 'external-engine'
  }
  prepareDiagnostics(env)
  assert.deepEqual(env, { VELA_DATA: root, VELA_PROJECTS: join(root, 'projects'), VELA_MODELS: join(root, 'models') })
  assert.deepEqual(readdirSync(dir), [])
})

test('diagnostics reject missing, wrongly named and nonempty profiles without altering them', t => {
  assert.throws(() => prepareDiagnostics({}), /temporary profile/)
  assert.throws(() => prepareDiagnostics({ VELA_DATA: folder(t, 'ordinary-profile-') }), /temporary profile/)
  const dir = folder(t)
  writeFileSync(join(dir, 'history.json'), 'untouched')
  const env = { VELA_DATA: dir, VELA_PROJECTS: 'ordinary-projects' }
  assert.throws(() => prepareDiagnostics(env), /temporary profile/)
  assert.equal(env.VELA_PROJECTS, 'ordinary-projects')
  assert.deepEqual(readdirSync(dir), ['history.json'])
})

test('a placeholder server executable cannot pass the engine binary check', t => {
  const dir = folder(t), file = join(dir, 'llama-server.exe')
  assert.throws(() => verifyEngine(undefined), /Missing packaged/)
  writeFileSync(file, 'fixture')
  assert.throws(() => verifyEngine(file), /Invalid Windows x64 engine binary llama-server\.exe/)
})
