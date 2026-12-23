export default {
  task: 'Tab strip drop targets',
  prompt: "Fix drag-and-drop in our tab strip. Place the dragged tab immediately before or after the target, keeping all other tabs in order. Update activeIndex so the same tab stays selected, including when dragged. Reject drops between pinned and regular tabs. For missing IDs, identical IDs, invalid sides or unchanged order, return the original state object. Real moves return a new state and a new tabs array, keeping extra state fields and the original tab objects. Never mutate the input.",
  files: {
    'tabs.js': `// state.tabs contains unique string IDs and boolean pinned flags, pinned tabs first.
// state.activeIndex is a valid zero-based index. Other state and tab fields are opaque.
// side is 'before' or 'after'. Return the resulting state.
export function dropTab(state, draggedId, targetId, side) {
  const tabs = state.tabs.slice()
  const from = tabs.findIndex(tab => tab.id === draggedId)
  const to = tabs.findIndex(tab => tab.id === targetId)
  if (from < 0 || to < 0) return state
  const [moved] = tabs.splice(from, 1)
  tabs.splice(to + (side === 'after' ? 1 : 0), 0, moved)
  return { ...state, tabs }
}
`
  },
  tests: `import { dropTab } from './tabs.js'
const tabs = Object.freeze(['p','q','a','b','c','d'].map((id,i)=>Object.freeze({id,pinned:i<2,title:'Tab '+id})))
const state = Object.freeze({tabs,activeIndex:3,workspace:'design'})
const move = (a,b,side) => dropTab(state,a,b,side)
const valid = (result,order,index) => result.tabs.map(tab=>tab.id).join('')===order && result.activeIndex===index
const forward = move('a','c','after')
verify(valid(forward,'pqbcad',2),'drag right using the target after removal')
verify(forward!==state && forward.tabs!==tabs && forward.workspace==='design' && forward.tabs.every(tab=>tabs.includes(tab)),'preserve metadata and tab objects')
verify(valid(move('d','b','before'),'pqadbc',4),'drag left across active tab')
verify(valid(move('b','d','before'),'pqacbd',4),'move active tab right')
verify(valid(move('b','a','before'),'pqbacd',2),'move active tab left')
verify(valid(move('p','q','after'),'qpabcd',3),'reorder pinned tabs')
verify(move('a','q','after')===state && move('q','c','before')===state,'reject both directions across pin groups')
verify(move('a','b','before')===state && move('c','b','after')===state && move('b','b','after')===state,'identity for unchanged order')
verify(move('missing','b','after')===state && move('d','missing','before')===state && move('a','c','above')===state,'invalid drop')
`
}

export const reference = {
  'tabs.js': `export function dropTab(state, draggedId, targetId, side) {
  if (draggedId === targetId || !['before','after'].includes(side)) return state
  const dragged = state.tabs.find(tab => tab.id === draggedId)
  const target = state.tabs.find(tab => tab.id === targetId)
  if (!dragged || !target || dragged.pinned !== target.pinned) return state
  const tabs = state.tabs.filter(tab => tab !== dragged)
  const insertAt = tabs.indexOf(target) + Number(side === 'after')
  if (state.tabs[insertAt] === dragged) return state
  tabs.splice(insertAt, 0, dragged)
  return { ...state, tabs, activeIndex:tabs.indexOf(state.tabs[state.activeIndex]) }
}
`
}

