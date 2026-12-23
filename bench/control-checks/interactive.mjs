function toy(name, bug, body, script) {
  const page = (updated, broken) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>${name}</title>
<style>
body { background:#f6f7fa; color:#223148; font:18px system-ui; margin:4rem auto; max-width:32rem }
main { padding:2rem; background:white; border-radius:1rem }
button, select, input { font:inherit; padding:.65rem; margin:.2rem; border:1px solid #71819a; border-radius:.4rem }
button { cursor:pointer; color:white; background:${updated?'#00705a':'#454696'} }
output { display:block; margin:1rem 0; font-size:1.3rem }
</style>
<main><h1>${name}</h1>${body(updated)}</main>
<script>
const result = document.querySelector('output')
${script(broken)}
</script></html>`
  return {name, before:page(false,false), good:page(true,false), bad:page(true,true), bug}
}

export default [
  toy('Tea break', 'Pick five minutes and restart. The timer resets to three minutes.',
    updated => `<label>${updated?'Break length':'Duration'}
      <select><option value="180">3 min</option><option value="300">5 min</option></select></label>
      <output>3:00</output><button>Start</button><button>Restart</button>`,
    broken => `
      const duration = document.querySelector('select')
      const [play, restart] = document.querySelectorAll('button')
      let left = 180, timer
      function show(){
        result.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2,'0')
      }
      duration.onchange = () => { left = Number(duration.value); show() }
      play.onclick = () => {
        clearInterval(timer)
        timer = setInterval(() => {
          if (left > 0) left--
          show()
          if (!left) clearInterval(timer)
        },1000)
      }
      restart.onclick = () => {
        clearInterval(timer)
        left = ${broken?'180':'Number(duration.value)'}
        show()
      }`),

  toy('Last pebble', 'Take three then two. The game credits the next player with the win.',
    updated => `<p>${updated?'Whoever takes the last pebble wins.':'Last pebble wins.'}</p>
      <output>Red to play · 5 left</output><button>Take 1</button><button>Take 2</button><button>Take 3</button>`,
    broken => `
      let total = 5, turn = 0
      const names = ['Red','Blue']
      document.querySelectorAll('button').forEach((button,i) => {
        button.onclick = () => {
          if (total < i + 1) return
          total -= i + 1
          turn = 1 - turn
          result.textContent = total ? names[turn] + ' to play · ' + total + ' left'
            : names[${broken?'turn':'1-turn'}] + ' wins!'
        }
      })`),

  toy('Paper garden', 'Plant twice and undo. Both flowers disappear.',
    updated => `<output>Empty pot</output><button>${updated?'Plant a flower':'Plant'}</button><button>Undo</button>`,
    broken => `
      const [plant, undo] = document.querySelectorAll('button')
      const plants = []
      function draw(){ result.textContent = plants.join(' ') || 'Empty pot' }
      plant.onclick = () => { plants.push('🌷'); draw() }
      undo.onclick = () => { plants.${broken?'splice(0)':'pop()'}; draw() }`),

  toy('Mirror word', 'Type level and check. A palindrome is rejected.',
    updated => `<label>${updated?'Try a palindrome':'Your word'} <input></label>
      <button>Check</button><output>Does it read the same backwards?</output>`,
    broken => `
      document.querySelector('button').onclick = () => {
        const word = document.querySelector('input').value.trim().toLowerCase()
        if (!word) return
        const reversed = Array.from(word).reverse().join(${broken?'':"''"})
        result.textContent = word === reversed ? 'Mirror match!' : 'Try again'
      }`),

  toy('Pocket arcade', 'Buy a star for exactly ten tickets. The prize is incorrectly refused.',
    updated => `<p>${updated?'Choose a prize':'Prizes'}</p><output>10 tickets</output>
      <button value="10">Star · 10</button><button value="4">Sticker · 4</button>`,
    broken => `
      let balance = 10
      for (const button of document.querySelectorAll('button')) {
        button.onclick = () => {
          const price = Number(button.value)
          if (balance ${broken?'<=':'<'} price) {
            result.textContent = 'Not enough tickets'
            return
          }
          balance -= price
          result.textContent = 'Prize unlocked! ' + balance + ' tickets left'
        }
      }`)
]

