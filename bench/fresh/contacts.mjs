export default {
  task: 'Merge imported contacts',
  prompt: 'After vCard import, let users merge duplicates into a chosen contact. matchingIds must return the keeper and all contacts connected through shared email addresses, even indirectly, in list order. Ignore blank addresses, surrounding whitespace and case. A missing keeper yields []. mergeDuplicates should keep the chosen row in place with its metadata, removing other matches. Combine emails keeper first, then other matches in list order. Trim, discard blanks and preserve the first spelling of each address. Redirect any absorbed selection to the keeper. Preserve everything else without mutation. Return the original state when nothing merges.',
  files: {
    'contacts.js': `// Each imported contact has a unique string id, a name, emails (string[]) and optional metadata.
export function matchingIds(contacts, keeperId) {
  const keeper = contacts.find(row => row.id === keeperId)
  if (!keeper) return []
  return contacts.filter(row => row.emails[0] === keeper.emails[0]).map(row => row.id)
}
`,
    'list.js': `import { matchingIds } from './contacts.js'

// state holds contacts, selectedId (a contact id or null) and other list settings.
export function mergeDuplicates(state, keeperId) {
  const matches = matchingIds(state.contacts, keeperId)
  const contacts = state.contacts.filter(row => !matches.includes(row.id) || row.id === keeperId)
  return { ...state, contacts, selectedId: keeperId }
}
`
  },
  tests: `import { matchingIds } from './contacts.js'
import { mergeDuplicates } from './list.js'
const contact = (id, emails, extra = {}) => Object.freeze({ id, name: 'Sam', emails: Object.freeze(emails), ...extra })
const rows = Object.freeze([
  contact('early', [' Bond@Example.test ', 'river@example.test', '  '], { favorite: false }),
  contact('left', [' ', 'moss@example.test']),
  contact('keep', [' Rae@example.test ', 'rae@EXAMPLE.test', '', 'z@example.test'], { name: 'Rae', favorite: true, source: 'phone' }),
  contact('late', ['Z@example.test', 'Leaf@example.test']),
  contact('bridge', ['RAE@example.test', 'bond@example.test', ' lake@example.test ']),
  contact('right', ['Moss@example.test'])
])
const state = Object.freeze({ contacts: rows, selectedId: 'early', filter: 'favorites' })
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
verify(same(matchingIds(rows, 'keep'), ['early','keep','late','bridge']), 'include indirect matches in original order')
verify(same(matchingIds(rows, 'gone'), []), 'missing keeper has no matches')
const blanks = [contact('first', [' ', '']), contact('second', ['']), contact('third', [])]
verify(same(matchingIds(blanks, 'first'), ['first']) && same(matchingIds(blanks, 'third'), ['third']), 'empty addresses never link contacts')
const merged = mergeDuplicates(state, 'keep')
verify(same(merged.contacts.map(row => row.id), ['left','keep','right']), 'retain keeper position and unrelated duplicate group')
const keeper = merged.contacts[1]
verify(same(keeper.emails, ['Rae@example.test','z@example.test','Bond@Example.test','river@example.test','Leaf@example.test','lake@example.test']), 'combine addresses in keeper then list order with first spelling')
verify(keeper.name === 'Rae' && keeper.favorite === true && keeper.source === 'phone' && merged.filter === 'favorites', 'preserve keeper and list metadata')
verify(merged.selectedId === 'keep' && state.selectedId === 'early' && rows.length === 6 && rows[2].emails[0] === ' Rae@example.test ', 'redirect an absorbed selection without changing input')
verify(mergeDuplicates({...state, selectedId:'right'}, 'keep').selectedId === 'right' && mergeDuplicates({...state, selectedId:null}, 'keep').selectedId === null, 'leave unrelated or empty selection alone')
verify(mergeDuplicates(merged, 'keep') === merged && mergeDuplicates(state, 'gone') === state, 'return the original state for repeated or missing merges')`
}

export const reference = {
  'contacts.js': `export function matchingIds(contacts, keeperId) {
  if (!contacts.some(row => row.id === keeperId)) return []
  const ids = new Set([keeperId])
  const known = new Set()
  let changed = true
  while (changed) {
    changed = false
    for (const row of contacts) {
      const keys = row.emails.map(email => email.trim().toLowerCase()).filter(Boolean)
      if (!ids.has(row.id) && !keys.some(key => known.has(key))) continue
      ids.add(row.id)
      for (const key of keys) {
        if (known.has(key)) continue
        known.add(key)
        changed = true
      }
    }
  }
  return contacts.filter(row => ids.has(row.id)).map(row => row.id)
}
`,
  'list.js': `import { matchingIds } from './contacts.js'

export function mergeDuplicates(state, keeperId) {
  const ids = new Set(matchingIds(state.contacts, keeperId))
  if (ids.size < 2) return state
  const keeper = state.contacts.find(row => row.id === keeperId)
  const others = state.contacts.filter(row => row.id !== keeperId && ids.has(row.id))
  const unique = new Map()
  for (const row of [keeper, ...others]) {
    for (const raw of row.emails) {
      const email = raw.trim()
      const key = email.toLowerCase()
      if (key && !unique.has(key)) unique.set(key, email)
    }
  }
  const contacts = state.contacts.filter(row => row.id === keeperId || !ids.has(row.id))
    .map(row => row.id === keeperId ? { ...keeper, emails: [...unique.values()] } : row)
  const selectedId = ids.has(state.selectedId) ? keeperId : state.selectedId
  return { ...state, contacts, selectedId }
}
`
}
