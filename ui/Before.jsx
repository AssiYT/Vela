import React, { useEffect, useRef, useState } from 'react'
import { SplitSquareHorizontal, X } from 'lucide-react'
import './Before.css'

export function originalFiles(files, changes) {
  const added = new Set(changes.filter(c => c.before === null).map(c => c.path))
  return files.filter(file => !added.has(file))
}

// Serialized into the existing sandbox. Only the staged frame can provide
// the viewport offset, and only the read-only original can receive it.
export function installScroll(origin, original) {
  addEventListener('message', event => {
    if (event.source !== parent || event.origin !== origin) return
    const data = event.data?.velaBefore
    if (!original && data === 'offset' && event.ports[0]) {
      event.stopImmediatePropagation()
      event.ports[0].postMessage([scrollX, scrollY])
      event.ports[0].close()
    } else if (original && Array.isArray(data) && data.length === 2 && data.every(Number.isFinite)) {
      event.stopImmediatePropagation()
      scrollTo({left:data[0], top:data[1], behavior:'instant'})
    }
  })
}

export function alignOriginal(staged, original) {
  if (!staged || !original) return
  const {port1,port2} = new MessageChannel()
  port1.onmessage = ({data}) => {
    port1.close()
    if (Array.isArray(data) && data.length === 2 && data.every(Number.isFinite)) {
      original.postMessage({velaBefore:[data[0],data[1]]}, '*')
    }
  }
  staged.postMessage({velaBefore:'offset'}, '*', [port2])
  return () => {port1.onmessage = null; port1.close()}
}

export function holdEvents(setHeld) {
  const release = () => setHeld(false)
  const key = e => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (!e.repeat) setHeld(e.type === 'keydown')
  }
  return {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setHeld(true)
    },
    onPointerUp:release, onPointerCancel:release, onLostPointerCapture:release, onBlur:release,
    onKeyDown:key, onKeyUp:key, onContextMenu:e=>e.preventDefault(),
    // Assistive devices can dispatch click without a preceding pointer event.
    onClick:e=>{if(e.detail===0)setHeld(v=>!v)}
  }
}

// Consume Escape before the app's document listener can dismiss the whole
// workspace on small screens. All other shortcuts keep their normal routing.
export function comparisonKey(event, onClose) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  onClose()
}

// Keep the staged preview mounted. A new project revision or page gets
// a new comparison instance, so late results cannot replace a newer build.
export default function Before({ build, mobile, frame, onClose }) {
  const pending = useRef(null), original = useRef(null)
  const [html,setHtml] = useState('')
  const [phase,setPhase] = useState('loading')
  const [held,setHeld] = useState(false)
  useEffect(() => {
    let active = true
    pending.current ??= build()
    pending.current.then(
      page => {if(active)setHtml(page.html)},
      () => {if(active)setPhase('error')}
    )
    return () => {active = false}
  }, [])
  useEffect(() => {
    if (phase !== 'loading') return
    const timer = setTimeout(() => setPhase('error'), 15000)
    return () => clearTimeout(timer)
  }, [phase])
  useEffect(() => {
    if (held) return alignOriginal(frame.current?.contentWindow, original.current?.contentWindow)
  }, [held])
  useEffect(() => {
    const release = () => setHeld(false)
    window.addEventListener('blur',release)
    document.addEventListener('visibilitychange',release)
    return () => {
      window.removeEventListener('blur',release)
      document.removeEventListener('visibilitychange',release)
    }
  }, [])
  return <>
    {html && phase !== 'error' && <div aria-hidden="true" className={'vb-original vs-stage' + (mobile ? ' vs-phone' : '')} data-active={held}>
      <iframe ref={original} title="Original preview" inert tabIndex={-1} sandbox="allow-scripts" referrerPolicy="no-referrer"
        srcDoc={html} onLoad={() => setPhase('ready')}/>
    </div>}
    <div className="vb-controls" role="group" aria-label="Compare changes" onKeyDown={event=>comparisonKey(event,onClose)}>
      {phase === 'ready' ? <>
        <span role="status">{held ? 'Original' : 'Draft'}</span>
        <button type="button" className="vb-hold" aria-pressed={held} aria-label="Hold for original"
          title="Hold with the mouse or Space to see the saved page" {...holdEvents(setHeld)}>
          <SplitSquareHorizontal size={14}/>Hold for original
        </button>
      </> : <span role="status">{phase === 'error' ? 'Original preview unavailable' : 'Loading original…'}</span>}
      <button type="button" aria-label="Close comparison" title="Close comparison" onClick={onClose}><X size={14}/></button>
    </div>
  </>
}
