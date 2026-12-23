export default {
  task: 'Dinner split',
  prompt: 'Fix the dinner bill preview and attendee toggle. toggleGuest(state, id) flips only that guest’s selected flag, preserving order and all metadata. preview(state) returns one {id, share, balance} per guest in original order. Split totalCents equally among selected guests, giving leftover cents one apiece in listed order. Unselected guests have zero share. Balance is the negative share plus a credit of totalCents for the payer, who may be unselected. Return [] if nobody is selected. Never mutate inputs.',
  files: {
    'guests.js': `// State has totalCents (nonnegative integer), payerId and guests.
// Each guest has a unique string id, a boolean selected and optional metadata.
// payerId and the id passed to toggleGuest always identify a guest.
export function toggleGuest(state, id) {
  const guest = state.guests.find(person => person.id === id)
  guest.selected = !guest.selected
  return state
}
`,
    'preview.js': `// Called after each change. Both share and balance are integer cents.
export function preview(state) {
  const share = Math.round(state.totalCents / state.guests.length)
  return state.guests.map(guest => ({
    id: guest.id,
    share,
    balance: -share
  }))
}
`
  },
  tests: `import { toggleGuest } from './guests.js'
import { preview } from './preview.js'
const people = Object.freeze([
  Object.freeze({id:'zoe', selected:true, name:'Zoe'}),
  Object.freeze({id:'lee', selected:false, name:'Lee'}),
  Object.freeze({id:'ami', selected:true, name:'Ami'}),
  Object.freeze({id:'kai', selected:true, name:'Kai'})
])
const bill = Object.freeze({guests:people, payerId:'ami', totalCents:1001, currency:'EUR'})
function matches(rows, expected) {
  return Array.isArray(rows) && rows.length === expected.length &&
    expected.every(([id,share,balance],i) =>
      rows[i].id === id && rows[i].share === share && rows[i].balance === balance)
}
const first = preview(bill)
verify(matches(first,[['zoe',334,-334],['lee',0,0],['ami',334,667],['kai',333,-333]]),'split among attendees in displayed order')
verify(matches(preview({...bill,payerId:'lee'}),[['zoe',334,-334],['lee',0,1001],['ami',334,-334],['kai',333,-333]]),'nonparticipating payer')
const all = toggleGuest(bill,'lee')
verify(all.guests.map(g=>g.selected).join(',') === 'true,true,true,true' && !bill.guests[1].selected,'toggle without mutation')
verify(all.currency === 'EUR' && all.totalCents === 1001 && all.payerId === 'ami' && all.guests.map(g=>g.name).join(',') === 'Zoe,Lee,Ami,Kai','metadata survives the toggle')
verify(matches(preview(all),[['zoe',251,-251],['lee',250,-250],['ami',250,751],['kai',250,-250]]),'recalculate after joining')
verify(matches(preview({...all,totalCents:2}),[['zoe',1,-1],['lee',1,-1],['ami',0,2],['kai',0,0]]),'less than one cent per attendee')
verify(matches(preview({...bill,totalCents:0}),[['zoe',0,0],['lee',0,0],['ami',0,0],['kai',0,0]]),'zero bill retains the roster')
const solo = toggleGuest(toggleGuest(bill,'zoe'),'kai')
verify(matches(preview(solo),[['zoe',0,0],['lee',0,0],['ami',1001,0],['kai',0,0]]),'payer alone')
verify(matches(preview(toggleGuest(solo,'ami')),[]),'last attendee leaves')`
}

export const reference = {
  'guests.js': `export function toggleGuest(state, id) {
  const guests = state.guests.map(g => g.id === id ? {...g, selected: !g.selected} : g)
  return {...state, guests}
}
`,
  'preview.js': `export function preview({guests, totalCents, payerId}) {
  const count = guests.filter(g => g.selected).length
  if (!count) return []
  const base = Math.floor(totalCents / count)
  let extra = totalCents % count
  return guests.map(({id, selected}) => {
    const share = selected ? base + (extra > 0 ? 1 : 0) : 0
    if (selected && extra > 0) extra--
    return {id, share, balance: (id === payerId ? totalCents : 0) - share}
  })
}
`
}
