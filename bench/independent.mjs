// Only each task's starter files and public prompt enter the model workspace.
// Reference implementations and negative controls live in the offline test.
import { utilities } from './independent/utilities.mjs'
import { interactions } from './independent/interactions.mjs'

const assertions = `
function frozen(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) frozen(item)
    Object.freeze(value)
  }
  return value
}
function equivalent(a,b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(b) && a.length !== b.length) return false
  const keys=Object.keys(b)
  return Object.keys(a).length === keys.length &&
    keys.every(k=>Object.hasOwn(a,k) && equivalent(a[k],b[k]))
}
function expect(actual, expected, label) { verify(equivalent(actual,expected),label) }
`

export const tasks = [...utilities,...interactions].map(({task,prompt,files,tests})=>({
  task, prompt, files, tests:assertions+tests
}))
