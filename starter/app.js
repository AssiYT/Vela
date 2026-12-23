const $ = selector => document.querySelector(selector)
const modes = [...document.querySelectorAll('nav button')]
const fields = [...document.querySelectorAll('dialog input')]
const durations = [25, 5, 15]
let mode = 0, completed = 0, remaining = durations[0] * 60000
let deadline = 0, interval, noticeTimeout

function announce(text) {
  clearTimeout(noticeTimeout)
  $('#notice').textContent = text
  noticeTimeout = setTimeout(() => $('#notice').textContent = '', 3500)
}

function updateClock() {
  const seconds = Math.ceil(remaining / 1000)
  const digits = n => String(n).padStart(2, '0')
  const time = digits(Math.floor(seconds / 60)) + ':' + digits(seconds % 60)
  if ($('#clock').textContent === time) return
  $('#clock').textContent = time
  document.title = time + ' · Still'
}

function render() {
  updateClock()
  const session = mode === 0 ? completed % 4 + 1 : Math.max(1, completed)
  $('#toggle').classList.toggle('running', Boolean(deadline))
  $('#toggle span').textContent = deadline ? 'Pause' : remaining === durations[mode] * 60000 ? 'Start' : 'Resume'
  modes.forEach((button, i) => button.setAttribute('aria-pressed', i === mode))
  $('.dots').querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('current', i < session))
  $('#session').textContent = 'Session ' + session + ' of 4'
}

function reset(next = mode) {
  clearInterval(interval)
  deadline = 0
  mode = next
  remaining = durations[mode] * 60000
  render()
}

function tick() {
  if (!deadline) return
  remaining = Math.max(0, deadline - Date.now())
  if (remaining > 0) return updateClock()
  if (mode === 0) {
    announce('Focus complete. Time for a break.')
    completed = completed % 4 + 1
    reset(completed === 4 ? 2 : 1)
  } else {
    announce('Break complete. Ready to focus?')
    reset(0)
  }
}

function toggleTimer() {
  if (deadline) {
    tick()
    clearInterval(interval)
    deadline = 0
  } else {
    deadline = Date.now() + remaining
    interval = setInterval(tick, 250)
  }
  render()
}
$('#toggle').onclick = toggleTimer
$('#reset').onclick = () => reset()
modes.forEach((button, i) => button.onclick = () => { if (i !== mode) reset(i) })
document.addEventListener('visibilitychange', tick)

$('#settings').onclick = () => {
  fields.forEach((field, i) => field.value = durations[i])
  $('dialog').showModal()
}
$('#cancel').onclick = () => $('dialog').close()
$('#save').onclick = () => {
  if (!fields.every(field => field.reportValidity())) return
  fields.forEach((field, i) => durations[i] = field.valueAsNumber)
  $('dialog').close()
  reset()
}
$('dialog').onkeydown = event => {
  if (event.key === 'Enter' && fields.includes(event.target)) $('#save').click()
}

// A filtered, gently swelling noise loop. Audio starts only on a click.
let audio
$('#sound').onclick = async function () {
  this.disabled = true
  try {
    if (audio) {
      await audio.close()
      audio = null
    } else {
      audio = new AudioContext()
      await audio.resume()
      const buffer = audio.createBuffer(1, audio.sampleRate * 9, audio.sampleRate)
      const samples = buffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++) {
        const swell = Math.sin(Math.PI * i / samples.length)
        samples[i] = (Math.random() - .5) * (.15 + .35 * swell * swell)
      }
      const waves = audio.createBufferSource()
      const filter = audio.createBiquadFilter()
      filter.frequency.value = 660
      waves.buffer = buffer
      waves.loop = true
      waves.connect(filter).connect(audio.destination)
      waves.start()
    }
  } catch {
    audio?.close().catch(() => {})
    audio = null
    announce('Audio is unavailable in this browser.')
  } finally {
    this.disabled = false
    this.setAttribute('aria-pressed', Boolean(audio))
    this.title = audio ? 'Mute lake ambience' : 'Play lake ambience'
  }
}
render()
