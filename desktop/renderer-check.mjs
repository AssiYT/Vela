// Only called by the isolated packaged verifier. Exercises the normal preload
// and the real preview frame without granting the renderer any test privileges.
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

// These functions execute in Chromium. They receive only literal test labels.
function ui(op, label, scope = 'body') {
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
  const root = document.querySelector(scope)
  if (!root) return false
  const buttons = [...root.querySelectorAll('button')].filter(visible)
  const name = el => el.getAttribute('aria-label') || el.innerText.trim().split('\n')[0]
  if (op === 'scope') {
    const control=buttons.find(b=>name(b)==='Only edit pinned files')
    if(label==='absent')return !control
    const notice=root.querySelector('.toast')
    const entry=root.querySelector('.compose')
    if(visible(notice)&&visible(entry)&&notice.getBoundingClientRect().bottom>entry.getBoundingClientRect().top)return false
    return control?.getAttribute('aria-pressed')===label&&
      control.offsetWidth>=control.scrollWidth&&!!buttons.find(b=>name(b)==='Remove sum.js')
  }
  if (op === 'controls') return buttons.map(name).filter(Boolean).join(', ').slice(-365)
  if (op === 'draftRestored') return buttons.some(b=>name(b)==='Undo this edit')&&
    !root.querySelector('article .by small')&&root.innerText.includes('Updated sum.')
  if(op==='reactPass')return [...document.querySelectorAll('article')].at(-1)?.innerText.includes('Passed 2 steps at 390 px and 1,040 px.')
  if(op==='reactLine'){
    const ed=document.querySelector('textarea[aria-label="Edit App.tsx"]')
    return !!visible(ed)&&ed.value.slice(ed.selectionStart,ed.selectionEnd).includes('<span>{label}</span>')
  }
  if (op === 'selected') {
    const ed = document.querySelector('textarea[aria-label="Edit index.html"]')
    return !!visible(ed) && ed.value.slice(ed.selectionStart,ed.selectionEnd).includes(label)
  }
  if (op === 'source') {
    const source=buttons.find(b=>b.matches('.vi-source') && (label?b.innerText===label:/^index\.html:\d+$/.test(b.innerText)))
    if(!source || source.disabled)return false
    source.click()
    return true
  }
  if (op === 'dependency') return buttons.some(b=>b.closest('.vi-impact') && /index\.html:\d+/.test(b.innerText))
  if (op === 'compare') {
    const hold=document.querySelector('.vb-hold')
    const before=document.querySelector('.vb-original iframe[title="Original preview"]')
    if (!hold || !before || before.getAttribute('sandbox')!=='allow-scripts' || !before.inert)return false
    if (label==='down'||label==='up') {
      hold.focus()
      hold.dispatchEvent(new KeyboardEvent('key'+label,{key:' ',code:'Space',bubbles:true,cancelable:true}))
      return true
    }
    return before.parentElement.dataset.active===String(label) && hold.getAttribute('aria-pressed')===String(label)
  }
  if (op === 'click') {
    const button = buttons.find(el => name(el) === label || el.innerText.trim() === label || (scope==='.vs-tabs'&&name(el).startsWith(label)) ||
      [...el.querySelectorAll('strong,span')].some(child => child.innerText.trim() === label))
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return false
    button.click()
    return true
  }
  if(op==='functionRepeat')return !!document.querySelector('article:last-of-type .page-trial [role="status"].good')
  if(op==='linkedResult'){
    const last=[...document.querySelectorAll('article')].at(-1)
    return last?.innerText.includes('total(7, 9)')&&last.innerText.includes('total() · 2 files')
  }
  if(op==='linkedManager')return document.querySelector('[role="dialog"]')?.innerText.includes('cart/total.ts · with imports')
  if(op==='functionResult'){
    const last=[...document.querySelectorAll('article')].at(-1)
    return last?.innerText.includes('sum('+label+', 7)')&&last.innerText.includes('1 requested example passed for sum.js')&&
      !![...last.querySelectorAll('button')].find(b=>name(b)==='Protect'&&!b.disabled)
  }
  if(op==='functionManager')return document.querySelector('[role="dialog"]')?.innerText.includes('sum(101,7) → 108')
  if(op==='chooseFile'){
    const button=document.querySelector('.vs-picker .vs-file')
    if(!visible(button)||button.disabled)return false
    button.click()
    return true
  }
  if(op==='behavior'){
    const view=document.querySelector('.vs-behavior')
    if(!visible(view))return false
    const input=view.querySelector('input')
    const problem=view.querySelector('[role="alert"]')
    if(problem)throw Error('Behavior check unavailable. '+problem.textContent)
    if(label==='ready'&&input&&!input.disabled&&input.value!=='sum(6, 7)')throw Error('Unexpected suggestion. '+input.value)
    if(label==='ready')return input?.value==='sum(6, 7)'&&!input.disabled
    return view.innerText.includes('42')&&view.innerText.includes('13')&&
      !!view.querySelector('tbody tr.vs-changed')&&view.scrollWidth<=view.clientWidth+1
  }
  if(op==='sourceExamples'){
    const pick=document.querySelector('.vs-examples .vs-example')
    return !!(visible(pick)&&!pick.disabled&&pick.innerText.includes('sum() · sum.test.js')&&
      pick.innerText.includes('sum(6,7) → 13')&&pick.innerText.includes('sum(2,-1) → 1'))
  }
  if(op==='fromTest')return document.querySelector('textarea[aria-label="Message Vela"]')?.value===label
  if(op==='reviewedExample')return [...document.querySelectorAll('article')].at(-1)?.innerText.includes('1 requested example passed for sum.js')
  if(op==='pickedCases')return [...document.querySelectorAll('article')].at(-1)?.innerText.includes('2 requested examples passed for sum.js')
  if(op==='newGame'||op==='counterFolder'){
    const field=document.querySelector(op==='newGame'?'input[aria-label="New project"]':'input[aria-label="Open folder"]')
    if(!visible(field)||field.disabled)return false
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,label)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    return true
  }
  if(op==='editCounter'||op==='counterStaged'){
    const field=document.querySelector('textarea[aria-label="Edit index.html"]')
    if(!visible(field)||field.readOnly)return false
    if(op==='counterStaged')return field.value===label&&!document.querySelector('[title="Edit to stage"]')
    if(field.value!==label.saved)return false
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,label.draft)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    return true
  }
  if(op==='counterReview'){
    const undo=buttons.some(b=>name(b)==='Undo suggested fix'&&!b.disabled)
    const changes=[...document.querySelectorAll('.vs-diff .vs-add')].map(el=>el.textContent).join('\n')
    return undo===label&&changes.includes('navy')&&changes.includes('count += 2')===!label
  }
  if(op==='emptyGame')return document.querySelector('.dock footer button')?.innerText.trim()===label&&
    !document.querySelector('.chat article')&&!!document.querySelector('.model .picker[title="Choose model"]')
  if(op==='gameTurn'){
    const turns=[...document.querySelectorAll('.chat article')]
    const turn=turns.at(-1)
    return turns.length===label&&turn.querySelector('.turnactions')?.innerText.includes('Vela 3D')&&
      turn.innerText.includes(label===1?'I built':'I updated')&&turn.innerText.includes('1-stage hover race')&&
      turn.innerText.includes('narrow and wide previews')&&!!document.querySelector('.model .picker[title="Choose model"]')
  }
  if(op==='gameDesign'){
    const field=document.querySelector('textarea[aria-label="Edit game-design.json"]')
    if(!visible(field)||!field.value)return false
    const spec=JSON.parse(field.value)
    return spec.mode==='race'&&spec.seed===42&&spec.levels===1&&spec.speed===1.15
  }
  if(op==='walkthrough'){
    const field=document.querySelector('textarea[aria-label="Message Vela"]')
    if(!visible(field)||field.disabled)return false
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,label)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    return true
  }
  if(op==='removed')return !document.querySelector('dialog[open]')&&
    !buttons.some(b=>name(b)==='Protected checks')&&buttons.some(b=>name(b)==='Protect'&&!b.disabled)
  if (op === 'ready') return !!window.vela && !!document.querySelector('.app .chat')
  if (op === 'project') return document.querySelector('.dock footer button')?.innerText.trim() === (label || 'Still')
  if (op === 'preview') {
    const frame = document.querySelector('iframe[title="Project preview"]')
    return !!visible(frame) && frame.getAttribute('sandbox') === 'allow-scripts'
  }
  if (op === 'point') {
    const frame = document.querySelector('iframe[title="Project preview"]')
    if (!visible(frame)) return false
    const r = frame.getBoundingClientRect()
    const x = Math.round(r.x + (frame.clientLeft + label.x) * r.width / frame.offsetWidth)
    const y = Math.round(r.y + (frame.clientTop + label.y) * r.height / frame.offsetHeight)
    return document.elementFromPoint(x, y) === frame && { x, y }
  }
  if (op === 'fit') {
    const result = root.querySelector('.vf-check[aria-busy="false"]')
    if (!visible(result)) return false
    const rows = [...result.querySelectorAll('.vf-size[data-width]')].map(el =>
      ({ width: Number(el.dataset.width), state: el.dataset.state }))
    return [320, 390, 768].every(width => rows.some(row => row.width === width)) && rows
  }
  if (op === 'name') {
    const field = root.querySelector('input[aria-label="Take name"]')
    return visible(field) && field.value.trim()
  }
  if (op === 'saved') {
    const item = [...root.querySelectorAll('ul[aria-label="Saved takes"] li')].find(row =>
      row.querySelector('strong')?.textContent === label)
    if (!visible(item) || !/\d+ files?\b/.test(item.innerText)) return false
    return ['Restore','Remove'].every(action => buttons.some(el => item.contains(el) && name(el) === action))
  }
  if (op === 'replay') {
    const bar = root.querySelector('.vr-replay')
    if (!visible(bar)) return false
    if (bar.dataset.phase === 'fail') throw Error('Replay failed. '+bar.innerText.slice(0,200))
    const summary = bar.querySelector('.vr-summary')?.innerText || ''
    if (typeof label === 'number') return bar.dataset.phase === 'record' && summary.startsWith(label+' / ')
    if (bar.dataset.phase !== label) return false
    if (label !== 'ready') return true
    return /\b2 clicks\b/i.test(summary) && summary.includes('15:00')
  }
  return false
}

function timer(op, label) {
  const clock = document.querySelector('#clock')
  if (document.readyState !== 'complete') return false
  if(op==='counter'){
    const button=document.querySelector('button#more'),output=document.querySelector('output')
    if(!button||!output)return false
    if(output.textContent!=='Count 0')throw Error('Expected a fresh counter before clicking.')
    button.click()
    if(output.textContent!=='Count '+label||getComputedStyle(button).color!=='rgb(0, 0, 128)')
      throw Error('Counter response or independent style changed unexpectedly.')
    return true
  }
  if(op==='game'||label==='Play'){
    const panel=document.querySelector('#panel'),canvas=document.querySelector('canvas#world')
    if(!panel||!canvas?.width||!canvas.height||!(Number(panel.dataset.triangles)>0))return false
    if(op==='game')return panel.dataset.screen===label&&(label!=='playing'||Number(panel.dataset.tick)>0)
    const button=panel.querySelector('button.play')
    if(panel.dataset.screen!=='intro'||!button?.textContent.includes('Play')||button.disabled)return false
    const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
    return button.contains(document.elementFromPoint(x,y))&&{x,y}
  }
  if(label==='second Confirm'){
    const buttons=[...document.querySelectorAll('button')]
    if(buttons.length!==3||buttons.slice(0,2).some(b=>b.textContent!=='Confirm'))return false
    if(window.vela||window.require||window.process)throw Error('Host privileges exposed in preview.')
    const r=buttons[1].getBoundingClientRect()
    return r.width>0&&r.height>0&&{x:r.x+r.width/2,y:r.y+r.height/2}
  }
  if(!clock)return false
  if(op==='storage'){
    try{
      const key='vela-theme'
      if(localStorage.getItem(key)!==null||sessionStorage.getItem(key)!==null)return 'leak'
      localStorage.setItem(key,'draft-only')
      sessionStorage[key]='other'
      return localStorage[key]==='draft-only'&&sessionStorage.getItem(key)==='other'?'isolated':'wrong value'
    }catch(error){return error.name}
  }
  const modes = [...document.querySelectorAll('nav[aria-label="Timer mode"] button')]
  if (op === 'state') {
    const selected = modes.find(el => el.getAttribute('aria-pressed') === 'true')
    return selected && selected.textContent.trim() + ' ' + clock.textContent.trim()
  }
  const el = label === 'clock' ? clock : modes.find(el => el.textContent.trim() === label)
  if (!el || el.disabled) return false
  const r = el.getBoundingClientRect()
  const x = r.x + r.width / 2, y = r.y + r.height / 2
  return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(x, y)) && { x, y }
}

// Use the already sandboxed sample page. Each case sees the same guards as
// project code, including Chromium's restrictions on native form submission.
function formProbe(op, mode) {
  const id = 'vela-probe-form'
  if (op === 'finish') {
    const form = document.getElementById(id)
    // A key fallback can enqueue a click which can itself enqueue a submit.
    // Keep counting for both turns so a late duplicate also fails the test.
    return new Promise(resolve => setTimeout(() => setTimeout(() => {
      form.remove()
      resolve({ events: form.events.join(' '), keys: form.keys.join(' ') })
    }, 0), 0))
  }
  const form = document.createElement('form')
  form.id = id
  form.style.cssText = 'position:fixed;top:0;left:0'
  form.events = []
  form.keys = []
  const field = document.createElement('input')
  field.required = mode === 'invalid'
  field.oninvalid = event => { event.preventDefault(); form.events.push('invalid') }
  const button = document.createElement(mode === 'request' ? 'input' : 'button')
  button.type = 'submit'
  button.disabled = mode === 'disabled'
  button.onclick = event => {
    form.events.push('click')
    if (mode === 'cancel') event.preventDefault()
    if (mode === 'request') form.requestSubmit(button)
  }
  form.onsubmit = event => {
    event.preventDefault()
    const expected = mode === 'single' ? null : button
    form.events.push(event instanceof SubmitEvent && event.submitter === expected &&
      event.bubbles && event.defaultPrevented ? 'submit' : 'wrong-submit')
  }
  for (const type of ['keydown', 'keypress', 'keyup']) field.addEventListener(type, event => {
    if (event.isTrusted && event.key === 'Enter') form.keys.push(type)
    if (mode === 'prevent' && type === 'keypress') event.preventDefault()
  })
  form.append(field)
  if (mode !== 'single') form.append(button)
  document.body.append(form)
  field.focus()
  if (op === 'click') button.click()
  return document.activeElement === field
}

function requireDiagnosticWindow(win) {
  const dir = process.env.VELA_DATA
  if (!process.argv.includes('--vela-diagnostics') || !dir || !/^vela-verify-[a-zA-Z0-9]{6}$/.test(basename(dir)) ||
      relative(realpathSync.native(tmpdir()), dirname(realpathSync.native(dir))) ||
      process.env.VELA_PROJECTS !== join(dir, 'projects') || process.env.VELA_MODELS !== join(dir, 'models') ||
      win.isVisible() || win.webContents.getURL() !== 'vela://app/') {
    throw Error('Renderer checks require a hidden Vela window in the isolated verification profile.')
  }
}

export async function runRendererChecks({ win, timeoutMs = 58000 }) {
  requireDiagnosticWindow(win)
  const wc = win.webContents
  const start = Date.now(), deadline = start + Math.min(timeoutMs, 58000)
  const checks = []
  let step = 'opening Vela'
  const evaluate = (frame, fn, ...args) =>
    frame.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const page = (...args) => evaluate(wc.mainFrame, ui, ...args)
  async function preview(...args) {
    const frame = wc.mainFrame.frames.find(f => f.url === 'about:srcdoc')
    if (!frame) return false
    try { return await evaluate(frame, timer, ...args) }
    catch (error) {
      if (frame.isDestroyed() || frame.detached) return false
      throw error
    }
  }
  async function until(description, probe, budget = 4000) {
    step = description
    const end = Math.min(deadline, Date.now() + budget)
    while (Date.now() < end) {
      if (wc.isDestroyed() || win.isVisible() || wc.getURL() !== 'vela://app/') throw Error('Diagnostic window changed.')
      const result = await probe()
      if (result) return result
      await wait(45)
    }
    throw Error('Timed out waiting for '+step+'. Controls '+await page('controls'))
  }
  const click = (name, scope = 'body') => until('clicking '+name, () => page('click', name, scope))
  const clock = value => until('Still timer to show '+value, async () => await preview('state') === value)
  const replay = phase => until('Replay phase '+phase, () => page('replay',phase), 7000)
  const tool = async name => {
    await click('Preview tools')
    await click(name, '.vs-studio')
  }
  // Hidden webContents.sendInputEvent does not reliably reach an isolated
  // iframe. Target just this hidden preview for trusted keyboard/pointer input.
  async function attachPreview() {
    await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', {enabled:true})
    await wc.executeJavaScript("document.querySelector('iframe[title=\"Project preview\"]').focus();void 0")
    const {targetInfos}=await wc.debugger.sendCommand('Target.getTargets')
    const target=targetInfos.find(t=>t.type==='iframe'&&t.url==='about:srcdoc')
    if(!target)throw Error('Missing isolated preview frame.')
    return wc.debugger.sendCommand('Target.attachToTarget',{targetId:target.targetId,flatten:true})
  }
  async function checkForms() {
    const frame = wc.mainFrame.frames.find(f => f.url === 'about:srcdoc')
    const probe = (...args) => evaluate(frame, formProbe, ...args)
    const {sessionId} = await attachPreview()
    const enter = (type, text = '') => wc.debugger.sendCommand('Input.dispatchKeyEvent', {
      type, key:'Enter', code:'Enter', windowsVirtualKeyCode:13, nativeVirtualKeyCode:13, text
    }, sessionId)
    for (const [action, mode, expected] of [
      ['click', 'normal', 'click submit'], ['click', 'cancel', 'click'],
      ['click', 'request', 'click submit'], ['click', 'invalid', 'click invalid'],
      ['enter', 'normal', 'click submit'], ['enter', 'single', 'submit'],
      ['enter', 'cancel', 'click'], ['enter', 'request', 'click submit'],
      ['enter', 'invalid', 'click invalid'],
      ['enter', 'prevent', ''], ['enter', 'disabled', '']
    ]) {
      step = 'checking preview form '+action+' / '+mode
      if (!await probe(action, mode)) throw Error('Could not focus the preview form.')
      if (action === 'enter') {
        await enter('rawKeyDown')
        await enter('char', '\r')
        await enter('keyUp')
      }
      const {events, keys} = await probe('finish')
      if (events !== expected || keys !== (action === 'enter' ? 'keydown keypress keyup' : ''))
        throw Error(step+' got '+JSON.stringify({events, keys}))
    }
    await wc.debugger.sendCommand('Target.detachFromTarget',{sessionId})
  }
  async function pointAt(label) {
    await wc.capturePage(undefined,{stayHidden:true})
    await wait(120)
    await until('locating '+label+' in the preview', async () => {
      const target = await preview('point', label)
      return target && page('point', target)
    })
    // Recording deliberately ignores synthetic DOM events. Send input only
    // through this hidden webContents, in its own CSS-pixel coordinate space.
    const {sessionId}=await attachPreview()
    const local=await preview('point',label)
    const pointer=(type,button='none',buttons=0)=>wc.debugger.sendCommand('Input.dispatchMouseEvent',{ type,...local,button,buttons,clickCount:button==='none'?0:1 },sessionId)
    await pointer('mouseMoved')
    await pointer('mousePressed','left',1)
    await pointer('mouseReleased','left')
    await wc.debugger.sendCommand('Target.detachFromTarget',{sessionId})
    await wait(100)
  }

  async function run() {
    await until('the Vela renderer', () => page('ready'))
    await click('Undo this edit')
    await click('Redo this edit')
    await until('the restored response',()=>page('draftRestored'))
    checks.push('reply-edit')
    await click('Add project files to context')
    await click('sum.js','[role="dialog"]')
    await click('Done','[role="dialog"]')
    await until('default attachment access',()=>page('scope','false'))
    await click('Only edit pinned files')
    await until('limited attachment access',()=>page('scope','true'))
    await click('Remove sum.js')
    await until('clearing the final attachment',()=>page('scope','absent'))
    checks.push('edit-limit')
    // Very short turns used to finish the IPC invocation before the final
    // renderer event arrived. Exercise a burst in the release diagnostic.
    const count=process.argv.includes('--rapid-checks')?30:1
    for(let i=102-count;i<=101;i++){
      await until('entering a local function example',()=>page('walkthrough','Try: sum.js → sum('+i+', 7) → '+(i+7)))
      await click('Send')
      await until('a passing local example '+i,()=>page('functionResult',i))
    }
    await click('1 requested example passed for sum.js · sum()','article:last-of-type')
    await click('Run again','article:last-of-type')
    await until('repeating a saved example',()=>page('functionRepeat'))
    await click('Protect','article:last-of-type')
    await click('Protected checks')
    await until('the exact protected example',()=>page('functionManager'))
    await click('Remove protected check 1','[role="dialog"]')
    await until('removing the function example',()=>page('removed'))
    checks.push('protected-function')
    await until('entering a linked example',()=>page('walkthrough','Try: cart/total.ts → total(7, 9) → 16'))
    await click('Send')
    await until('a linked example',()=>page('linkedResult'))
    await click('1 requested example passed for cart/total.ts · total() · 2 files','article:last-of-type')
    await click('Run again','article:last-of-type')
    await until('repeating a linked example',()=>page('functionRepeat'))
    await click('Protect','article:last-of-type')
    await click('Protected checks')
    await until('the protected imports',()=>page('linkedManager'))
    await click('Remove protected check 1','[role="dialog"]')
    await until('removing the linked example',()=>page('removed'))
    checks.push('linked-example')
    await page('click','Show workspace')
    await click('Code','.vs-tabs')
    await until('opening the file list',()=>page('chooseFile'))
    await click('sum.js','.vs-items')
    await click('Examples from tests')
    await until('checking the source file test link',()=>page('sourceExamples'))
    checks.push('source-examples')
    await click('Examples from tests')
    await until('opening the test file list',()=>page('chooseFile'))
    await click('sum.test.js','.vs-items')
    await click('Examples from tests')
    await click('sum() · sum.js','.vs-examples')
    await until('copying two examples from a test',()=>page('fromTest','Try: sum.js\nsum(6,7) → 13\nsum(2,-1) → 1'))
    await click('Send')
    await until('checking the selected cases',()=>page('pickedCases'))
    checks.push('test-examples')
    await click('Changes','.vs-tabs')
    await click('Compare behavior in sum.js','.vs-diffs')
    await until('suggesting a comparison from the source test',()=>page('behavior','ready'))
    await click('Compare','.vs-behavior')
    await until('comparing the original and staged functions',()=>page('behavior'))
    await click('Use draft result 13 for sum(6, 7) in chat','.vs-behavior')
    await until('drafting an example from the reviewed output',()=>page('fromTest','Try: sum.js\nsum(6, 7) → 13'))
    await click('Send')
    await until('checking the reviewed example',()=>page('reviewedExample'))
    checks.push('behavior')

    await page('click','Show workspace')
    await click('Preview','.vs-tabs')
    await until('the React preview',()=>page('preview'))
    await until('two buttons with the same dynamic label',()=>preview('point','second Confirm'))
    await until('entering a React walkthrough',()=>page('walkthrough','Try: click "Add one" → see "Total 1"'))
    await click('Send')
    await until('a React walkthrough on phone and desktop',()=>page('reactPass'),8500)
    checks.push('react-check')
    await click('Select element')
    await pointAt('second Confirm')
    await until('the second JSX element',()=>page('source','App.tsx:3'))
    await until('the selected JSX line',()=>page('reactLine'))
    checks.push('react-source')
    await page('click','Show sidebar')
    await click('Still', '.projects')
    await until('the Still workspace', () => page('project'))
    await page('click','Show workspace')
    await click('Preview', '.vs-tabs')
    await until('the sandboxed preview', () => page('preview'))
    await clock('Focus 25:00')
    checks.push('preview')
    const storage=await preview('storage')
    if(storage!=='isolated')throw Error('Storage in preview: '+storage)
    await checkForms()
    checks.push('forms')

    await tool('Replay')
    await click('Record clicks')
    await replay('record')
    await clock('Focus 25:00')
    if(await preview('storage')!=='isolated')throw Error('Preview storage leaked after reload')
    checks.push('storage')
    await pointAt('Short break')
    await clock('Short break 05:00')
    await replay(1)
    await pointAt('Long break')
    await clock('Long break 15:00')
    await replay(2)
    await click('Check text')
    await replay('expect')
    await pointAt('clock')
    await replay('ready')
    await pointAt('Focus')
    await clock('Focus 25:00')
    await click('Run replay')
    await replay('pass')
    await clock('Long break 15:00')
    await click('Draft a local check')
    await until('drafting the recorded clicks as a local check',()=>page('fromTest','Try: click "Short break" → click "Long break" → see "15:00"'))
    checks.push('replay-check')
    await click('Close replay')
    checks.push('replay')

    await tool('Compare changes')
    await until('the isolated original page', () => page('compare',false))
    await page('compare','down')
    await until('showing original', () => page('compare',true))
    await page('compare','up')
    await until('returning to draft', () => page('compare',false))
    await click('Close comparison')
    await clock('Long break 15:00')
    checks.push('compare')

    await tool('Fit check')
    const fit = await until('Fit check results', () => page('fit'), 9000)
    if (fit.some(row => !['pass','issue'].includes(row.state))) throw Error('Incomplete Fit check '+JSON.stringify(fit))
    await click('Close fit check')
    checks.push('fit')

    await click('Select element')
    await pointAt('Short break')
    await until('the element source link', () => page('source'))
    await until('the selected HTML line', () => page('selected','Short break'))
    checks.push('source')
    await click('Changes','.vs-tabs')
    await click('What uses these files?')
    await until('the referring HTML file', () => page('dependency'))
    checks.push('dependencies')

    await click('Project takes')
    const dialog = '[role="dialog"]'
    const take = await until('a suggested take name', () => page('name', '', dialog))
    await click('Save take', dialog)
    await until('Restore and Remove on the saved take', () => page('saved', take, dialog))
    checks.push('takes')
    await click('Close',dialog)
    await until('entering a local walkthrough',()=>page('walkthrough','Try: click "Long break" → see "15:00"'))
    await click('Send')
    await click('Protect')
    await click('Protected checks')
    await click('Remove protected check 1',dialog)
    await until('removing the last protected check',()=>page('removed'))
    checks.push('protected-check')

    // Seed only the saved app. Stage, compare, accept and undo through the UI.
    const folder=mkdtempSync(join(process.env.VELA_PROJECTS,'Counter-'))
    const saved=`<!doctype html>
<style>button { color: black }</style>
<button id="more">More</button><output>Count 0</output>
<script>
let count = 0
document.querySelector('button').onclick = () => {
  count += 1
  document.querySelector('output').textContent = 'Count ' + count
}
</script>`
    const draft=saved.replace('black','navy').replace('count += 1','count += 2')
    writeFileSync(join(folder,'index.html'),saved,{flag:'wx'})
    await page('click','Show sidebar')
    await click('New project','.projects')
    await click('Open existing',dialog)
    await until('entering the counter folder',()=>page('counterFolder',folder))
    await click('Open folder',dialog)
    await until('opening the counter app',()=>page('project',basename(folder)))
    await page('click','Show workspace')
    await click('Code','.vs-tabs')
    await until('editing the counter and its color',()=>page('editCounter',{saved,draft}))
    await click('Stage','.vs-bar')
    await until('staging the counter draft',()=>page('counterStaged',draft))
    await click('Changes','.vs-tabs')
    await click('Try controls','.vi-explore')
    await click('Preview','.vs-tabs')
    await click('Changes','.vs-tabs')
    await until('a suggested counter repair',()=>page('click','Try this fix in draft','.vi-explore'),28000)
    await until('only the independent style edit remains',()=>page('counterReview',true))
    await click('Preview','.vs-tabs')
    await until('one increment with the draft color',()=>preview('counter',1))
    await click('Changes','.vs-tabs')
    await click('Undo suggested fix','.vi-explore')
    await until('restoring the original two draft edits',()=>page('counterReview',false))
    await click('Preview','.vs-tabs')
    await until('two increments with the draft color',()=>preview('counter',2))
    await click('Changes','.vs-tabs')
    await click('Try controls','.vi-explore')
    await until('restaging the suggested repair',()=>page('click','Try this fix in draft','.vi-explore'),28000)
    await until('confirming the fix before apply',()=>page('counterReview',true))
    await click('Apply changes','.vs-actions')
    await until('offering the Windows export after apply',()=>page('click','Save app','.saved-project'))
    await click('Cancel',dialog)
    checks.push('explore-draft')

    // Both turns must work from the ordinary composer in the empty model
    // profile. Inspect the edited design through the same file picker as a user.
    await page('click','Show sidebar')
    await click('New project','.projects')
    const project='Race check'
    await until('naming the game project',()=>page('newGame',project))
    await click('Create project',dialog)
    await until('a blank project without a model',()=>page('emptyGame',project))
    const gameTurn=async (prompt,n)=>{
      await until('entering the game request',()=>page('walkthrough',prompt))
      await click('Send')
      await until('completed Vela 3D turn '+n,()=>page('gameTurn',n),15000)
      await until('the game canvas and menu',async()=>await page('preview')&&await preview('game','intro'))
    }
    await gameTurn('Build a 3D racing game with 1 stage and seed 42',1)
    await pointAt('Play')
    await until('the race to advance',()=>preview('game','playing'))
    await gameTurn('Make it faster',2)
    await click('Code','.vs-tabs')
    await until('opening the game files',()=>page('chooseFile'))
    await click('game-design.json','.vs-items')
    await until('the faster version of the same race',()=>page('gameDesign'))
    checks.push('game-draft')
    return { checks, fit, elapsedMs: Date.now() - start }
  }

  // Bound IPC too, including a renderer that stops responding altogether.
  let timeout
  try {
    wc.debugger.attach('1.3')
    return await Promise.race([run(), new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error('Renderer deadline reached while '+step)), deadline - Date.now())
    })])
  } finally { clearTimeout(timeout);if(!wc.isDestroyed()&&wc.debugger.isAttached())wc.debugger.detach() }
}
