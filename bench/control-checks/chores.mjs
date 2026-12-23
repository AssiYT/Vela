const html=(title,body,js)=>'<!doctype html><meta charset="utf-8"><title>'+title+'</title><h1>'+title+'</h1>'+body+'<script>'+js+'</script>'
function scenario(name,before,add,regress,bug){
  const good=before.replace(...add)
  return {name,before,good,bad:good.replace(...regress),bug}
}

export default [
  scenario('practice',
    html('Guitar practice','<button id="song">Finish song</button><button id="rest">New session</button><output></output>',`
let songs = 0
const display = document.querySelector('output')
const render = () => display.textContent = 'Songs played: ' + songs
document.querySelector('#song').onclick = () => { songs++; render() }
document.querySelector('#rest').onclick = () => { songs = 0; render() }
render()`),
    ['render = () => display.textContent = \'Songs played: \' + songs',
     "render = () => display.textContent = 'Songs played: ' + songs + (songs >= 3 ? ' · Daily goal reached' : '')"],
    ['songs = 0; render()', 'songs = 0'],
    'Finish song then New session leaves the old count on screen.'),

  scenario('laundry',
    html('Laundry day','<button id="start">Wash load</button><button id="dry">Move to dryer</button><p></p>',`
let wet = 0
let drying = 0
function show() {
  document.querySelector('p').textContent = 'Washed: ' + wet + ' · Drying: ' + drying
}
document.querySelector('#start').onclick = () => { wet++; show() }
document.querySelector('#dry').onclick = () => {
  if (wet > 0) { wet--; drying++ }
  show()
}
show()`),
    ['wet++; show()', 'if (wet < 4) wet++; show()'],
    ['wet--; drying++', 'drying++'],
    'Wash load then Move to dryer counts the same load twice.'),

  scenario('plants',
    html('Window garden','<button id="fern">Water fern</button><button id="ivy">Water ivy</button><button id="day">Next day</button><output></output>',`
let watered = new Set()
function redraw() {
  const left = ['Fern','Ivy'].filter(name => !watered.has(name))
  document.querySelector('output').textContent = left.length ? 'Still dry: ' + left.join(', ') : 'All watered'
}
function water(name) { watered.add(name); redraw() }
document.querySelector('#fern').onclick = () => water('Fern')
document.querySelector('#ivy').onclick = () => water('Ivy')
document.querySelector('#day').onclick = () => { watered.clear(); redraw() }
redraw()`),
    ["watered.clear(); redraw() }", "watered.clear(); document.querySelector('h1').textContent = 'Window garden · Day ' + (++dayNumber); redraw() }\nlet dayNumber = 1"],
    ["water('Ivy')", "water('Fern')"],
    'Water ivy leaves Ivy dry and marks Fern watered.')
]

