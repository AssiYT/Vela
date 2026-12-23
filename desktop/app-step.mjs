// Serialized into a sandboxed app frame. Return fixed codes only. The runner
// can poll assertions, but a mutating step performs at most one action.
export function appStep(step, strict = false, expectCheckboxLabel = false) {
  const ok = {ok:true}
  const fail = reason => ({ok:false,reason})
  const tidy = value => String(value ?? '').replace(/\s+/gu,' ').trim().toLowerCase()
  try {
    const {op,name,text,value} = step || {}
    if (!document.body) return fail('not-ready')
    const styles = new Map(), visibility = new Map()
    function style(el) {
      if (!styles.has(el)) styles.set(el,getComputedStyle(el))
      return styles.get(el)
    }
    function shown(el) {
      if (!el) return true
      if (visibility.has(el)) return visibility.get(el)
      const css = style(el)
      const clipped = strict && (css.clip === 'rect(0px, 0px, 0px, 0px)' ||
        (!['inline','contents'].includes(css.display) &&
          (el.clientHeight===0 && /^(hidden|clip)$/.test(css.overflowY) ||
           el.clientWidth===0 && /^(hidden|clip)$/.test(css.overflowX))))
      const visible = !clipped && !el.hidden && !el.inert && el.getAttribute('aria-hidden') !== 'true' &&
        css.display !== 'none' && css.visibility !== 'hidden' && css.visibility !== 'collapse' &&
        css.contentVisibility !== 'hidden' && css.opacity !== '0' && css.clipPath !== 'inset(50%)' &&
        (css.display === 'contents' || !el.checkVisibility || el.checkVisibility({opacityProperty:true,visibilityProperty:true})) &&
        shown(el.parentElement)
      visibility.set(el,visible)
      return visible
    }
    function offered(option) {
      const group = option.closest('optgroup')
      return !option.closest('[hidden]') && (!group || style(group).display !== 'none') &&
        style(option).display !== 'none' && style(option).visibility !== 'hidden'
    }
    // innerText on a select can expose every option. Count only the displayed
    // choice in a closed dropdown and never include it in a wrapping label.
    let spacingTarget,spacingDiffers=false
    function prose(el, body = false, omitControls = false) {
      if (el.nodeType === 3) {
        if (strict && body && el.parentElement && el.nodeValue.trim()) {
          const css=style(el.parentElement)
          if (css.fontSize==='0px') return ''
          // Screen-reader text positioned outside the left edge is not a
          // visible result. Keep normally scrollable and RTL text eligible.
          if (document.createRange && document.scrollingElement?.scrollLeft===0) {
            const range=document.createRange()
            range.selectNodeContents(el)
            if (range.getBoundingClientRect().right<=0) {
              let p=el.parentElement
              while(p && p.scrollLeft===0 && style(p).direction!=='rtl')p=p.parentElement
              if (!p) return ''
            }
          }
        }
        if(spacingTarget&&omitControls&&tidy(el.nodeValue).replace(/ /g,'')===spacingTarget)spacingDiffers=true
        return el.nodeValue
      }
      if (el.nodeType !== 1 || /^(script|style|template|noscript|datalist|option|optgroup|svg|title)$/.test(el.localName)) return ''
      if (!shown(el)) return ''
      if (omitControls && (/^(button|summary|select)$/.test(el.localName) ||
        el.localName==='a' && el.getAttribute('href')!=null ||
        el.localName==='label' && /^(checkbox|radio)$/.test(el.control?.type) ||
        /^(button|link|tab|menuitem|checkbox|radio|switch)$/.test(el.getAttribute('role')))) return '\0'
      if (el.localName === 'select') {
        const selected = el.selectedOptions?.[0]
        return body && !el.multiple && !(el.size > 1) && selected && offered(selected) ? ' '+selected.label+' ' : ' '
      }
      // A read-only field can be the app's output pane. Never use text the
      // test itself entered into editable inputs as evidence of a result.
      if (body && el.readOnly && (el.localName==='textarea' || el.localName==='input'&&el.type==='text'))
        return ' '+el.value+' '
      if (/^(textarea|input|br)$/.test(el.localName)) return ' '
      const display = style(el).display
      const content = Array.from(el.childNodes,node=>prose(node,body,omitControls)).join(/flex|grid/.test(display)?' ':'')
      // A caption belongs to its control, even if an inline output follows
      // immediately without a literal space between the HTML tags.
      if (strict && body && el.localName==='label' && el.control) return ' '+content+' '
      return /^(inline|contents)$/.test(display) ? content : ' '+content+' '
    }
    if (op === 'visible' || op === 'absent') {
      if (typeof text !== 'string' || !tidy(text)) return fail('invalid-step')
      const expected=tidy(text), page=tidy(prose(document.body,true))
      let found=page.includes(expected)
      if (strict && found) {
        // Match a whole word or number. In particular 1 cannot prove 10,
        // and a partial decimal cannot prove an amount.
        const literal=expected.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')
        const left=/^[\p{L}\p{M}\p{N}_]/u.test(expected)?'(?<![\\p{L}\\p{M}\\p{N}_])':''
        const right=/[\p{L}\p{M}\p{N}_]$/u.test(expected)?'(?![\\p{L}\\p{M}\\p{N}_])':''
        const start=/^\d/.test(expected)?'(?<!\\d[.,])(?<![-−])':''
        const end=/\d$/.test(expected)?'(?![.,]\\d)':''
        const match=new RegExp(left+start+literal+end+right,'u')
        found=match.test(page)
        // A button saying "Mark paid" is insufficient evidence of "Paid".
        // Report an inconclusive result, never a request to change the page.
        if (found && op==='visible' && !match.test(tidy(prose(document.body,true,true)))) {
          // A trusted walkthrough may explicitly check for a named checkbox
          // appearing. Its exact caption proves presence, never checked state.
          const caption=expectCheckboxLabel && Array.from(document.querySelectorAll('input[type=checkbox]')).some(el=>
            shown(el) && Array.from(el.labels||[]).some(label=>tidy(prose(label))===expected))
          if (!caption) return fail('control-only')
        }
      }
      // Compare only a single visible text node. Never join separate
      // controls, expose page text, or relax the actual assertion.
      if(strict&&!found&&op==='visible'&&expected.length<=96&&/\p{L}/u.test(expected)){
        spacingTarget=expected.replace(/ /g,'')
        prose(document.body,true,true)
        if(spacingDiffers)return fail('text-spacing')
      }
      return op === 'visible' ? (found ? ok : fail('not-visible')) : (found ? fail('still-visible') : ok)
    }
    if (typeof name !== 'string' || !tidy(name)) return fail('invalid-step')
    const wanted = tidy(name)
    function named(el) {
      const aria = el.getAttribute('aria-label')
      const ids = el.getAttribute('aria-labelledby') || ''
      const referenced = ids.trim().split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent).join(' ')
      const labels = Array.from(el.labels || [], label=>prose(label))
      const names = [aria,referenced,...labels,labels.join(' '),prose(el)]
      if (el.localName === 'input' && /^(button|submit|reset)$/.test(el.type)) names.push(el.value)
      if (!names.some(n=>tidy(n))) names.push(el.getAttribute('title'),el.getAttribute('placeholder'),el.getAttribute('alt'))
      return names.some(n=>tidy(n)===wanted)
    }
    const selectors = {
      click:'button,a[href],summary,input[type=button],input[type=submit],input[type=reset],input[type=image],[role=button],[role=link],[role=tab],[role=menuitem]',
      fill:'input,textarea', choose:'select', check:'input[type=checkbox]',
      enabled:'button,input,textarea,select', disabled:'button,input,textarea,select'
    }
    if (!Object.hasOwn(selectors,op)) return fail('invalid-step')
    const controls = []
    for (const el of document.querySelectorAll(selectors[op])) {
      if (el.localName === 'input' && el.type === 'hidden') continue
      let target=el
      if (!shown(el)) {
        // A styled checkbox can be transparent and rely on a real visible
        // label for activation. Click that same label and verify the change.
        if (op!=='check'||style(el).opacity!=='0'||el.hidden||el.inert||
            el.getAttribute('aria-hidden')==='true'||!shown(el.parentElement)) continue
        const labels=Array.from(el.labels||[]).filter(label=>label.control===el&&shown(label)&&tidy(prose(label))===wanted)
        if (labels.length!==1) continue
        target=labels[0]
      }
      if (op === 'fill' && el.localName === 'input' &&
        !/^(text|search|email|tel|url|number|date|datetime-local|time|month|week)$/.test(el.type)) continue
      const rect = target.getBoundingClientRect()
      if (!rect.width || !rect.height || !named(el)) continue
      controls.push({el,target})
    }
    if (controls.length !== 1) return fail(controls.length ? 'ambiguous' : 'not-found')
    const {el,target}=controls[0], disabled = el.disabled || el.matches(':disabled')
    if (op === 'disabled') return disabled ? ok : fail('not-disabled')
    if (op === 'enabled') return disabled ? fail('not-enabled') : ok
    if (disabled) return fail('disabled')
    if (op === 'click' || op === 'check') {
      if (strict && [el,target].some(node=>node.getAttribute('aria-disabled')==='true'||
          node.closest?.('[aria-disabled]')?.getAttribute('aria-disabled')==='true')) return fail('aria-disabled')
      if (style(target).pointerEvents === 'none') return fail('not-clickable')
      if (strict && document.elementFromPoint) {
        const r=target.getBoundingClientRect()
        if (r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight) {
          const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
          if (hit && !target.contains(hit) && !hit.contains(target) && !Array.from(el.labels||[]).some(l=>l.contains(hit))) {
            const b=hit.getBoundingClientRect()
            if (b.left<=r.left && b.top<=r.top && b.right>=r.right && b.bottom>=r.bottom) return fail('occluded')
          }
        }
      }
      const checked = op === 'check' && el.checked
      target.click()
      // Preventing the default checkbox action can silently restore its old value.
      if (strict && op === 'check' && el.checked === checked) return fail('value-rejected')
      return ok
    }
    let field = 'value', next = value
    if (op === 'choose') {
      if (typeof value !== 'string') return fail('invalid-step')
      const options = Array.from(el.options).filter(option => offered(option) && tidy(option.label) === tidy(value))
      if (options.length !== 1) return fail(options.length ? 'ambiguous' : 'option-not-found')
      if (options[0].matches(':disabled') || options[0].closest('optgroup[disabled]')) return fail('option-disabled')
      field = 'selectedIndex'
      next = options[0].index
    } else {
      if (el.readOnly) return fail('readonly')
      if (typeof next !== 'string' && !Number.isFinite(next)) return fail('invalid-step')
      next = String(value)
    }
    // Use the prototype setter for React-controlled inputs whose instance
    // setter would mark the value as already observed before the input event.
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),field)?.set
    if (set) set.call(el,next)
    else el[field] = next
    if (el[field] !== next) return fail('value-rejected')
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
    return ok
  } catch {
    return fail('exception')
  }
}
