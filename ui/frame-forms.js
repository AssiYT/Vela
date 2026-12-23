// Chromium blocks native form submission in an allow-scripts sandbox before
// some apps even receive a submit event. Deliver the local event only. The
// iframe sandbox and CSP still prohibit a real submission, including fetch.
export function setupFrameForms(view) {
  const pending = new WeakMap(), firing = new WeakSet()
  const Form = view.HTMLFormElement, Input = view.HTMLInputElement, Button = view.HTMLButtonElement
  const isSubmit = control => control instanceof Button && control.type === 'submit' ||
    control instanceof Input && (control.type === 'submit' || control.type === 'image')
  const field = el => el instanceof Input && /^(text|search|tel|url|email|password|number)$/.test(el.type)
  function send(form,button) {
    if (!form.isConnected || firing.has(form)) return
    firing.add(form)
    try {
      // Use the prototype methods because a named control can shadow them.
      if (!view.Element.prototype.hasAttribute.call(form,'novalidate') && !button?.formNoValidate &&
          !Form.prototype.reportValidity.call(form)) return
      if (!form.isConnected) return
      view.EventTarget.prototype.dispatchEvent.call(form,
        new view.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:button}))
    } finally { firing.delete(form) }
  }

  function consume(form) {
    const action = pending.get(form)
    if (action) action.handled = true
  }
  function afterHandlers(form,event,run) {
    const action = {event,handled:false}
    pending.set(form,action)
    const finish = () => {
      if (pending.get(form) === action) pending.delete(form)
      if (!action.handled && !event.defaultPrevented && !action.press?.defaultPrevented && form.isConnected) run()
    }
    // Chromium can deliver keydown and the default click in different tasks.
    // Wait for the trusted key sequence before filling in a missing submission.
    if (event.type === 'keydown' && event.isTrusted) action.finish=finish
    else view.setTimeout(finish,0)
  }
  view.addEventListener('submit', event => {
    if (!firing.has(event.target)) consume(event.target)
  },true)
  view.addEventListener('click', event => {
    const button = event.target?.closest?.('button,input')
    const form = button?.form
    if (!form || firing.has(form) || !isSubmit(button) || button.matches(':disabled') || event.button > 0) return
    // Implicit Enter can already have produced a native click. The click
    // replaces the key fallback even if an app cancels it later.
    if (pending.get(form)?.event.type === 'keydown') consume(form)
    afterHandlers(form,event,()=>{
      if (button.form === form && isSubmit(button) && !button.matches(':disabled')) send(form,button)
    })
  }, true)
  view.addEventListener('keydown',event=>{
    const input=event.target
    if (event.key !== 'Enter' || event.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
        event.shiftKey || !field(input) || !input.form || input.matches(':disabled')) return
    const form=input.form
    if (firing.has(form)) return
    afterHandlers(form,event,()=>{
      if (input.form !== form || !field(input) || input.matches(':disabled')) return
      // Tree order includes external controls using form= and image inputs
      // (the latter are absent from form.elements).
      let fields=0
      for (const control of input.getRootNode().querySelectorAll('button,input')) {
        if (control.form !== form) continue
        if (isSubmit(control)) {
          if (!control.matches(':disabled')) control.click()
          return
        }
        if (field(control)) fields++
      }
      if (fields === 1) send(form,null)
    })
  },true)
  for (const type of ['keypress','keyup']) view.addEventListener(type,event=>{
    if (event.key !== 'Enter' || !event.isTrusted) return
    const action=pending.get(event.target?.form)
    if (!action?.finish || action.event.target !== event.target) return
    if (type === 'keypress') action.press=event
    else action.finish()
  },true)
  Form.prototype.requestSubmit = function(button=null) {
    if (!(this instanceof Form)) throw new TypeError('Expected a form.')
    if (button != null && !isSubmit(button)) throw new TypeError('Expected a submit button.')
    if (button != null && button.form !== this) throw new view.DOMException('The button belongs to another form.', 'NotFoundError')
    consume(this)
    send(this,button)
  }
}
