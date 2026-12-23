import { test } from 'node:test'
import assert from 'node:assert/strict'
import { check } from '../server/checks.mjs'

function inspect(staged, disk = {}, touched, reads = []) {
  const overlay = Object.entries(staged).map(([path,after]) => ({path,after,before:disk[path] ?? null}))
  return check({
    changes: () => overlay,
    read(path) {
      reads.push(path)
      if (Object.hasOwn(disk,path)) return disk[path]
      throw Object.assign(Error('Missing'), {code:'ENOENT'})
    },
    list() { throw Error('A project walk would be too expensive') }
  }, touched && new Set(touched))
}

test('catches missing local named and default bindings even though both files parse', async () => {
  for (const binding of ['{ wrong as render }','render']) {
    const result = await inspect({'ui/main.js':'\nimport ' + binding + ' from "./view.js"; render()'}, {
      'ui/view.js':'export const show = () => {}'
    })
    assert.equal(result.ok, false, result.detail)
    assert.match(result.detail, /ui\/main.js:2:.*No matching export in "ui\/view.js" for import "(wrong|default)"/)
  }
})

test('recognizes JSX inside App.js and detects missing component files', async () => {
  const sources = {'App.js':"import Panel from './components/Panel'; export default () => <Panel />"}
  const missing = await inspect(sources)
  assert.equal(missing.ok, false, missing.detail)
  assert.match(missing.detail, /Missing local module .\/components\/Panel/)
  const present = await inspect({...sources, 'components/Panel/index.tsx':'export default () => <div />'})
  assert.equal(present.ok, true, present.detail)
  assert.equal(present.checked,2)
})

test('skips aliases, type-only paths, binary assets, virtual modules, optional imports and project code', async () => {
  const reads = []
  const result = await inspect({'page.tsx':[
    "import { text } from '@/locale'; import view from 'virtual:viewer';",
    "import logo from './logo.png'; import './skin.module.css'; import svg from './image.svg?raw';",
    "import type { User } from './user'; import Widget from './Widget.vue';",
    "const v: User = view(); throw Error(text + logo + svg); import('./optional');"
  ].join('\n')}, {}, undefined, reads)
  assert.equal(result.ok, true, result.detail)
  assert.deepEqual(reads, [])
})

test('accepts TS runtime extension substitution, CommonJS and framework components', async () => {
  const result = await inspect({
    'index.ts':"import {n} from './n.js'; import c from './legacy.js'; import V from './Widget'; console.log(n, c, V)"
  }, {'n.ts':'export const n: number = 2','legacy.js':'module.exports = () => 1', 'Widget.vue':'<template/>'})
  assert.equal(result.ok, true, result.detail)
  assert.doesNotMatch(result.detail,/unavailable/i)
})

test('checks staged callers when a touched export changes, leaving unrelated files out', async () => {
  const result = await inspect({
    'api.ts':'export const renamed = 1',
    'caller.ts':"import {old} from './api'; console.log(old)",
    'broken.js':'const nope = ;'
  }, {'api.ts':'export const old = 1'}, ['api.ts'])
  assert.equal(result.ok,false,result.detail)
  assert.match(result.detail,/caller.ts.*api.ts.*old/)
  assert.doesNotMatch(result.detail,/broken/)
})

test('prior broken imports do not request new repairs, but newly broken imports do', async () => {
  const before = "import {a} from './module.js'; console.log(a)"
  const disk = {'main.js':before,'module.js':'export const b = 1'}
  const unchanged = await inspect({'main.js':'\n'+before+'; console.log(1)'}, disk)
  assert.equal(unchanged.ok,true,unchanged.detail)
  assert.match(unchanged.detail,/Pre-existing issue/)
  const changed = await inspect({'main.js':"import {z} from './module.js'; console.log(z)"}, disk)
  assert.equal(changed.ok,false,changed.detail)
  assert.match(changed.detail,/import "z"/)
})

test('namespace probes and unavailable dependencies do not trigger speculative repairs', async () => {
  const sources = {'app.js':"import * as widget from './widget.js'; if (widget.optional) widget.optional()"}
  const optional = await inspect(sources, {'widget.js':'export const main = 1'})
  assert.equal(optional.ok,true,optional.detail)
  assert.match(optional.detail,/warnings/)
  const unavailable = await inspect(sources, {'widget.js':'const nope = ;'})
  assert.equal(unavailable.ok,true,unavailable.detail)
  assert.match(unavailable.detail,/could not be checked/)
})

test('does not resolve packages or follow unrelated imports of a direct dependency', async () => {
  const reads = []
  const result = await inspect({'main.js':"import {v} from './api.js'; console.log(v)"}, {
    'api.js':"import {other} from './deep.js'; export const v = other"
  }, undefined, reads)
  assert.equal(result.ok,true,result.detail)
  assert.deepEqual(reads,['api.js'])
})

test('no supported static checks produces a distinct result', async () => {
  const result = await inspect({'readme.md':'hello'})
  assert.equal(result.checked,0)
  assert.equal(result.unchecked,1)
  assert.match(result.detail,/No static checks available/)
  assert.doesNotMatch(result.detail,/passed/i)
})
