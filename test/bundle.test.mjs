import test from 'node:test'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { bundle, isPackagedRuntime } from '../server/bundle.mjs'

function project(files) {
  const reads = []
  return {
    reads,
    read(path) {
      reads.push(path)
      if (!Object.hasOwn(files, path)) throw Error('Unavailable')
      return files[path]
    }
  }
}

test('only trusts fixed Vela React libraries from the current Electron resource archive', () => {
  const resourcesPath = resolve('Vela desktop', 'resources')
  const electron = { versions: {electron:'45.6.1'}, resourcesPath }
  const archive = join(resourcesPath, 'app.asar', 'node_modules')
  const react = join(archive, 'react/cjs/react.production.js')
  for (const name of ['react/cjs/react.production.js','react/cjs/react-jsx-runtime.production.js',
    'react-dom/cjs/react-dom.production.js','react-dom/cjs/react-dom-client.production.js','scheduler/cjs/scheduler.production.js']) {
    assert.ok(isPackagedRuntime(join(archive, name), electron))
  }
  assert.equal(isPackagedRuntime(react, { versions:{}, resourcesPath }), false)
  assert.equal(isPackagedRuntime(react, { versions:electron.versions }), false)
  assert.equal(isPackagedRuntime(react, { ...electron, resourcesPath:resolve('other','resources') }), false)
  assert.equal(isPackagedRuntime(join(archive, 'react/cjs/react.development.js'), electron), false)
  assert.equal(isPackagedRuntime(join(archive, 'other/cjs/react.production.js'), electron), false)
  assert.equal(isPackagedRuntime(join(resourcesPath, 'app.asar.unpacked/node_modules/react/cjs/react.production.js'), electron), false)
})

test('bundles a browser IIFE from staged JS, JSON, CSS, index files and aliases', async () => {
  const w = project({
    'src/main.js': "import './theme'; import {value} from '@/widgets'; throw Error(value)",
    'src/widgets/index.ts': "import data from '../data'; export const value: string = data.title",
    'src/data.json': '{"title":"vela-fixture"}',
    'src/theme.css': '@import "./palette"; p { color: var(--color) }',
    'src/palette.css': ':root { --color: red }',
    'tsconfig.json':'invalid configuration',
    'package.json':'invalid configuration'
  })
  const {code, css, warnings} = await bundle(w, './src/main.js')
  assert.match(code, /vela-fixture/)
  assert.doesNotMatch(code, /\bimport\b/)
  assert.match(css, /--color:\s*red/)
  assert.deepEqual(warnings, [])
  assert.ok(w.reads.every(f => f.startsWith('src/')))
})

test('mounts a default TSX component using only bundled React dependencies', async () => {
  const w = project({
    'src/App.tsx': "import {useState} from 'react'; export default function App(){ const [text] = useState<string>('vela-view'); return <p>{text}</p> }",
    'node_modules/react/index.js': 'throw Error("project-react")'
  })
  const {code, css, warnings} = await bundle(w, 'src/App.tsx', {mount:true})
  assert.match(code, /vela-view/)
  assert.match(code, /getElementById\("root"\)/)
  assert.doesNotMatch(code, /project-react/)
  assert.deepEqual(w.reads, ['src/App.tsx'])
  assert.deepEqual(warnings, [])
  assert.equal(css, '')
})

test('an entry can own its React mount and gets fresh workspace content each time', async () => {
  const files = {
    'index.jsx': "import {createRoot} from 'react-dom/client'; createRoot(document.querySelector('#custom')).render(<main>Hello</main>)"
  }
  const w = project(files)
  const {code} = await bundle(w, 'index.jsx')
  assert.match(code, /#custom/)
  assert.doesNotMatch(code, /getElementById\("root"\)/)
  files['index.jsx'] = 'document.title = "fresh"'
  assert.match((await bundle(w,'index.jsx')).code, /fresh/)
})

test('blocks untrusted imports before any read outside the project', async () => {
  for (const spec of ['../away.js','@/../../away.js','node:fs','react-dom/server','scheduler','unknown',
    '/absolute.js','https://invalid.example/lib.js','./node_modules/react/index.js','./x\\other.js']) {
    const w = project({'main.mjs':'import ' + JSON.stringify(spec)})
    await assert.rejects(bundle(w,'main.mjs'), /inside this project|local|Unsupported/)
    assert.deepEqual(w.reads, ['main.mjs'])
  }
  for (const entry of ['/app.js','../../app.js','C:\\app.js','node_modules/demo/index.js','demo.css']) {
    const w = project({})
    await assert.rejects(bundle(w,entry), /relative/)
    assert.deepEqual(w.reads, [])
  }
})

test('remote CSS imports fail, protected paths and malformed JS produce concise diagnostics', async () => {
  await assert.rejects(bundle(project({'app.js':"import './style.css'", 'style.css':'@import "https://invalid.example/theme.css";'}),'app.js'), /local/)
  await assert.rejects(bundle(project({'app.js':"import './missing.js'"}),'app.js'), /Cannot open project module/)
  await assert.rejects(bundle(project({'app.js':'// marker-never-log\nlet x = ;'}),'app.js'), error =>
    /app.js:2:/.test(error.message) && !error.message.includes('marker-never-log'))
  await assert.rejects(bundle(project({'app.jsx':'export const app = 1'}),'app.jsx',{mount:true}), /default/)
})

test('bounds project file count and total bytes', async () => {
  const chain = { read: p => "import './" + (Number.parseInt(p,10)+1) + ".js'" }
  await assert.rejects(bundle(chain,'0.js'), /96 project modules/)
  await assert.rejects(bundle(project({'app.js':' '.repeat(2*1024*1024+1)}), 'app.js'), /2 MiB/)
})
