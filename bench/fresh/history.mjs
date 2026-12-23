const start = `// Snapshots are immutable canvas objects, stored by reference.
// Both stacks have their next item at the end. limit is a positive integer.
// dragId is a nonempty string during a drag, otherwise null.
export function createHistory(present, limit = 30) {
  return { past: [], present, future: [], limit, dragId: null }
}
`

export default {
  task: 'Canvas drag history',
  prompt: 'Fix undo and redo in our visual builder. Keep the existing exports and state shape. Each commit saves the previous canvas, clears redo and keeps only the newest limit undo entries. Consecutive commits with the same non-null dragId form one undo step. Separate ungrouped edits always count individually. Undo and redo move one snapshot between stacks via present and reset dragId to null. Committing the current snapshot by reference or moving past a history boundary must return the original state unchanged. Never mutate inputs.',
  files: {
    'history.js': start + `
export function commit(state, next, dragId = null) {
  return { ...state, past: [...state.past, state.present], present: next, dragId }
}

export function undo(state) {
  return state
}

export function redo(state) {
  return state
}
`
  },
  tests: `import { createHistory, commit, undo, redo } from './history.js'
const [a,b,c,d,e,f] = [0,5,12,24,40,40].map(x => Object.freeze({ x }))
function lock(s) {
  Object.freeze(s.past)
  Object.freeze(s.future)
  return Object.freeze(s)
}
const same = (stack, ...items) => stack.length === items.length && items.every((v,i) => stack[i] === v)
const initial = lock(createHistory(a, 2))
verify(undo(initial) === initial && redo(initial) === initial, 'empty history is stable')
const moving = lock(commit(initial, b, 'move'))
const moved = lock(commit(moving, c, 'move'))
verify(moved.present === c && same(moved.past, a) && moved.dragId === 'move', 'one drag keeps its starting canvas')
const resized = lock(commit(moved, d, 'resize'))
verify(resized.present === d && same(resized.past, a, c) && resized.dragId === 'resize', 'different gestures start new steps')
const end = lock(commit(lock(commit(resized, e)), f))
verify(end.present === f && end.dragId === null && end.limit === 2 && same(end.past, d, e), 'cap ungrouped edits and keep distinct equal-looking snapshots')
const back = lock(undo(lock(undo(end))))
verify(back.present === d && same(back.past) && same(back.future, f, e) && undo(back) === back, 'undo reaches the retained boundary in order')
verify(commit(back, d, 'move') === back, 'a no-op preserves pending redo')
const forward = lock(redo(back))
verify(forward.present === e && same(forward.past, d) && same(forward.future, f) && redo(forward).present === f, 'redo restores snapshots in order')
const branch = lock(commit(forward, a, 'move'))
verify(same(branch.past, d, e) && branch.present === a && same(branch.future) && redo(branch) === branch, 'branching drops redo')
const beforeResize = lock(undo(resized))
const restored = lock(redo(beforeResize))
const again = commit(restored, e, 'resize')
verify(beforeResize.dragId === null && restored.dragId === null && same(again.past, c, d), 'history navigation ends the active gesture')`
}

export const reference = {
  'history.js': start + `
export function commit(state, next, dragId = null) {
  if (state.present === next) return state
  const past = dragId !== null && dragId === state.dragId
    ? state.past
    : [...state.past, state.present].slice(-state.limit)
  return { ...state, past, present: next, future: [], dragId }
}

function move(state, from, to) {
  const stack = state[from]
  if (!stack.length) return state
  return {
    ...state,
    [from]: stack.slice(0, -1),
    present: stack[stack.length - 1],
    [to]: [...state[to], state.present],
    dragId: null
  }
}

export function undo(state) {
  return move(state, 'past', 'future')
}

export function redo(state) {
  return move(state, 'future', 'past')
}
`
}
