export const utilities = [
  {
    task:'Recipe quantities',
    prompt:'When I change a recipe’s serving count, the quantity label should use measuring cups. Scale the original amount by the serving ratio, then round to the nearest eighth of a cup, rounding ties up. Show a reduced fraction, a whole number or a mixed number like "2 1/4". Keep zero as "0", omit units and keep the exported function.',
    files:{
      'recipe.js':`// Nonnegative numeric cups and positive integer serving counts.
// Always return a string for the label.
export function quantity(cups, originalServings, newServings) {
  return (cups * newServings / originalServings).toFixed(2)
}
`
    },
    tests:`import { quantity } from './recipe.js'
expect(quantity(1,2,1),'1/2','reduce a proper fraction')
expect(quantity(1.5,2,3),'2 1/4','scale a mixed number')
expect(quantity(1,3,1),'3/8','round after scaling')
expect(quantity(0.0625,1,1),'1/8','small tie rounds up')
expect(quantity(1.9375,1,1),'2','carry to the next whole cup')
expect(quantity(0.04,1,1),'0','below the first rounding boundary')
expect(quantity(0,3,7),'0','zero quantity')
expect(quantity(3,4,5),'3 3/4','reduce the fractional remainder')
expect(quantity(0.18,1,2),'3/8','avoid rounding the starting amount')`
  },
  {
    task:'Shareable filter links',
    prompt:'Fix the filter links we copy from our catalog. Replace every occurrence of the chosen key with one key=value pair per new value, in order, at the position of its first occurrence. Append if absent. Encode only the new values using encodeURIComponent. Passing [] clears that filter. Preserve all unrelated fields verbatim and in order, including duplicates. Keep the fragment intact and omit the question mark if no fields remain.',
    files:{
      'links.js':`// A path with an optional query followed by an optional #fragment.
// Fields separated by & have a plain ASCII key and may have an =value.
// Values are strings. Compare keys exactly and case-sensitively.
// Keep this independent of browser and Node APIs.
export function setFilter(url, key, values) {
  const path = url.split('?')[0]
  return path + '?' + key + '=' + values.join(',')
}
`
    },
    tests:`import { setFilter } from './links.js'
expect(setFilter('/p?a=1&tag=x&b=2&tag=y#z','tag',['b','a']),
  '/p?a=1&tag=b&tag=a&b=2#z','replace at the first matching field')
expect(setFilter('/p?flag&q=A+B&q=%2f#top','t',['tea & milk','a/b?']),
  '/p?flag&q=A+B&q=%2f&t=tea%20%26%20milk&t=a%2Fb%3F#top','append without normalizing existing values')
expect(setFilter('/p#frag?tag=1&x','tag',['café']),'/p?tag=caf%C3%A9#frag?tag=1&x','fragment comes after the new query')
expect(setFilter('/p?tag&tag=a#end','tag',[]),'/p#end','clear the last filter')
expect(setFilter('/p?tag2=x&tag=y&TAG=A&flag','tag',[]),'/p?tag2=x&TAG=A&flag','exact key removal')
expect(setFilter('/p?x=a=b','tag',['','+','+']),'/p?x=a=b&tag=&tag=%2B&tag=%2B','empty and repeated new values')
expect(setFilter('/p','tag',[]),'/p','clear an absent filter')`
  },
  {
    task:'Subscription date picker',
    prompt:'Our monthly subscription preview skips February for some customers. Fix shiftMonth so it moves the supplied date directly by the signed number of calendar months. Keep the original day if possible, otherwise use the destination month’s last day. Handle leap years and year changes in both directions. Keep YYYY-MM-DD formatting and make the result independent of the computer’s time zone.',
    files:{
      'dates.js':`// Valid Gregorian YYYY-MM-DD dates and whole months.
// Input and destination years are between 1800 and 2200.
export function shiftMonth(date, months) {
  const value = new Date(date)
  value.setUTCMonth(value.getUTCMonth() + months)
  return value.toISOString().slice(0,10)
}
`
    },
    tests:`import { shiftMonth } from './dates.js'
expect(shiftMonth('2023-01-31',1),'2023-02-28','clamp to February')
expect(shiftMonth('2024-03-31',-1),'2024-02-29','backwards into a leap month')
expect(shiftMonth('2023-01-31',2),'2023-03-31','skip over a short month')
expect(shiftMonth('2023-12-30',2),'2024-02-29','forward over a year boundary')
expect(shiftMonth('2023-01-03',-14),'2021-11-03','negative multi-year offset')
expect(shiftMonth('2000-01-31',1),'2000-02-29','leap century')
expect(shiftMonth('2100-01-31',1),'2100-02-28','non-leap century')
expect(shiftMonth('2024-02-29',0),'2024-02-29','no change')
expect(shiftMonth('2024-02-29',12),'2025-02-28','anniversary after leap day')`
  },
  {
    task:'Sensor chart sampling',
    prompt:'The dashboard chart smooths away sharp peaks. Split readings into consecutive buckets of bucketSize positions, including a short last bucket. For each bucket keep the indices of its smallest and largest numeric readings, choosing the first occurrence of each. Emit them in time order, just once if they coincide. Nulls take up positions but contribute no value. Skip buckets containing only nulls. Leave the readings unchanged.',
    files:{
      'chart.js':`// readings contains finite numbers or null. bucketSize is a positive integer.
// Return an array of zero-based indices into the original readings.
export function sample(readings, bucketSize) {
  const selected = []
  for (let i=0; i<readings.length; i+=bucketSize) selected.push(i)
  return selected
}
`
    },
    tests:`import { sample } from './chart.js'
expect(sample(frozen([8,3,1,2,-1,5]),3),[0,2,4,5],'order extrema by source index')
expect(sample(frozen([null,null,7,3,null,5,4]),2),[2,3,5,6],'skip empty buckets and retain the tail')
expect(sample(frozen([1,1,6,6,7,7,7,7]),4),[0,2,4],'first equal extrema')
expect(sample(frozen([null,4,1,null,9,0]),3),[1,2,4,5],'nulls retain their original positions')
expect(sample(frozen([0,null,-1]),1),[0,2],'zero and negative singleton buckets')
expect(sample(frozen([0,5,-3,8]),10),[2,3],'one short bucket')
expect(sample(frozen([]),4),[],'empty readings')`
  },
  {
    task:'Garage payment preview',
    prompt:'Our garage charges by calendar day. Fix the parking fee preview so each day of a visit gets its own first 10 minutes free, then costs 125 cents per started half hour, capped at 900 cents per day. Split visits at midnight, including visits lasting more than two days. Show the total in integer cents. A zero-length visit is free.',
    files:{
      'rates.js':`// A single day's parked minutes, from 0 to 1440. Return cents.
export function dayFee(minutes) {
  return 125 * Math.floor(minutes / 30)
}
`,
      'visit.js':`import { dayFee } from './rates.js'
// Absolute minute numbers since midnight on day zero, 0 <= start <= end.
// The end minute is excluded. Each day lasts exactly 1440 minutes.
export function visitFee(start, end) {
  return dayFee(end - start)
}
`
    },
    tests:`import { dayFee } from './rates.js'
import { visitFee } from './visit.js'
expect(dayFee(10),0,'grace period')
expect(dayFee(11),125,'first charged minute')
expect(dayFee(40),125,'exactly one paid block')
expect(dayFee(41),250,'partial second block')
expect(dayFee(220),875,'seven paid blocks')
expect(dayFee(221),900,'daily ceiling')
expect(visitFee(1430,1450),0,'separate grace periods across midnight')
expect(visitFee(1400,1481),375,'charges on both days')
expect(visitFee(100,1440),900,'leave precisely at midnight')
expect(visitFee(1440,1440),0,'no duration')
expect(visitFee(1429,4331),2050,'two entire days and two short visits')`
  },
  {
    task:'Sync activity summary',
    prompt:'Our sync panel shows every file event separately. Collapse a batch to at most one event per path describing the net change. A file added and removed within the batch disappears. Removing and recreating an existing file counts as a save. Saving a new file still counts as adding it. Order results by each path’s first appearance in the batch, even after cancellation and reappearance. Preserve the input.',
    files:{
      'activity.js':`// Events are {path,kind}, with exact case-sensitive string paths.
// add creates an absent file, save edits a present file, remove deletes it.
// All event sequences are valid. Return an array of {path,kind}.
export function summarize(events) {
  const last = new Map()
  for (const event of events) last.set(event.path, event)
  return [...last.values()]
}
`
    },
    tests:`import { summarize } from './activity.js'
const event=(path,kind)=>({path,kind})
const a=event('a','add'),s=event('a','save'),r=event('a','remove')
const b=event('b','add'),c=event('c','save')
expect(summarize(frozen([a,s,s])),[a],'saves after creation')
expect(summarize(frozen([r,a])),[s],'recreated original file')
expect(summarize(frozen([a,b,r,c])),[b,c],'cancel new file')
expect(summarize(frozen([a,b,r,c,a])),[a,b,c],'remember the first appearance')
expect(summarize(frozen([s,c,s,r])),[r,c],'remove after several edits')
expect(summarize(frozen([r,a,r])),[r],'remove a recreated file')
expect(summarize(frozen([a,event('A','save'),r])),[event('A','save')],'distinct path case')
expect(summarize(frozen([])),[],'nothing to sync')`
  }
]
