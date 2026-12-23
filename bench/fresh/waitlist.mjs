export default {
  task: 'Event signup waitlist',
  prompt: 'Fix signup and the live button label. respond(event, action, id) returns the updated event. On "join", append to going if space remains, otherwise append to waiting. Ignore duplicate signups in either list. On "leave", remove the person and promote the first waiting person only when a confirmed seat opens. Ignore unknown departures. Preserve order and metadata without mutating inputs. buttonLabel(event, id) returns "Going" for confirmed guests, "Waitlisted #1" and so on for waiting guests, and either "Join" or "Join waitlist" for newcomers depending on available space. Keep both named exports.',
  files: {
    'signup.js': `// Each valid event has a nonnegative integer capacity and two ordered
// arrays of unique, case-sensitive string IDs. A queue implies a full event.
export function respond(event, action, id) {
  if (action === 'join') return { ...event, going: [...event.going, id] }
  return { ...event, going: event.going.filter(guest => guest !== id) }
}
`,
    'button.js': `export function buttonLabel(event, id) {
  return event.going.includes(id) ? 'Going' : 'Join'
}
`
  },
  tests: `import { respond } from './signup.js'
import { buttonLabel } from './button.js'
const roster = (e, going, waiting) =>
  JSON.stringify(e.going) === JSON.stringify(going) && JSON.stringify(e.waiting) === JSON.stringify(waiting)
const start = Object.freeze({ capacity: 2, going: Object.freeze(['Sam']), waiting: Object.freeze([]), venue: 'Pier 4' })
const full = respond(start, 'join', 'sam')
verify(roster(full, ['Sam','sam'], []) && full.capacity === 2 && full.venue === 'Pier 4', 'fill the last seat and preserve event details')
verify(buttonLabel(start, 'Ada') === 'Join' && buttonLabel(full, 'Ada') === 'Join waitlist' && buttonLabel(full, 'sam') === 'Going', 'button labels at the capacity boundary')
const line = respond(respond(full, 'join', 'Zoe'), 'join', 'Ada')
verify(roster(line, ['Sam','sam'], ['Zoe','Ada']) && buttonLabel(line, 'Ada') === 'Waitlisted #2', 'queue in signup order with one-based positions')
verify(roster(respond(line, 'join', 'Sam'), ['Sam','sam'], ['Zoe','Ada']) && roster(respond(line, 'join', 'Ada'), ['Sam','sam'], ['Zoe','Ada']), 'ignore duplicate clicks on both lists')
const shorter = respond(line, 'leave', 'Zoe')
verify(roster(shorter, ['Sam','sam'], ['Ada']) && buttonLabel(shorter, 'Ada') === 'Waitlisted #1', 'leaving the queue frees no seat')
const promoted = respond(line, 'leave', 'Sam')
verify(roster(promoted, ['sam','Zoe'], ['Ada']) && buttonLabel(promoted, 'Zoe') === 'Going' && buttonLabel(promoted, 'Ada') === 'Waitlisted #1', 'promote only the oldest waiting guest')
verify(roster(respond(promoted, 'leave', 'Sam'), ['sam','Zoe'], ['Ada']) && roster(line, ['Sam','sam'], ['Zoe','Ada']), 'ignore repeated departure and preserve earlier states')
const open = respond(full, 'leave', 'sam')
verify(roster(open, ['Sam'], []) && buttonLabel(open, 'sam') === 'Join', 'release a seat with nobody waiting')
const closed = respond({ capacity: 0, going: [], waiting: [] }, 'join', 'Pat')
verify(roster(closed, [], ['Pat']) && buttonLabel(closed, 'Lee') === 'Join waitlist', 'zero seats')`
}

export const reference = {
  'signup.js': `export function respond(event, action, id) {
  const going = [...event.going]
  const waiting = [...event.waiting]
  if (action === 'join') {
    if (!going.includes(id) && !waiting.includes(id)) {
      const list = going.length < event.capacity ? going : waiting
      list.push(id)
    }
  } else if (action === 'leave') {
    const seat = going.indexOf(id)
    const position = waiting.indexOf(id)
    if (seat >= 0) {
      going.splice(seat, 1)
      if (waiting.length) going.push(waiting.shift())
    } else if (position >= 0) {
      waiting.splice(position, 1)
    }
  }
  return { ...event, going, waiting }
}
`,
  'button.js': `export function buttonLabel(event, id) {
  if (event.going.includes(id)) return 'Going'
  const position = event.waiting.indexOf(id)
  if (position >= 0) return 'Waitlisted #' + (position + 1)
  return event.going.length < event.capacity ? 'Join' : 'Join waitlist'
}
`
}
