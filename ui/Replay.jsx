import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { CircleCheck, CircleX, ListChecks, Play, ScanText, Trash2, X } from 'lucide-react'
import { clickLimit, reasons, replayMessage, replayReport, replayCheck, restoreRecipe, stepLabel } from './replay.js'
import './replay.css'

// Only completed steps survive closing the workspace. Keep outcomes and active
// sessions local to the current page revision and viewport.
export default function Replay({ frame, active, open, onRefresh, onClose, onReport, onDraft, replayStore, projectKey, page }) {
  const [recipe, setRecipe] = useState(() => restoreRecipe(replayStore?.current, projectKey, page))
  const [state, setState] = useState({})
  const live = useRef(null)
  const visible = active && open
  const phase = state.phase || (recipe ? 'ready' : 'idle')
  const summary = recipe && (recipe.length - 1) + (recipe.length === 2 ? ' click' : ' clicks') + ' → “' + recipe.at(-1).text + '”'

  function saveRecipe(steps) {
    if (replayStore && projectKey != null && page) replayStore.current = steps ? { projectKey, page, steps } : null
    setRecipe(steps)
  }

  function command(session, type) {
    // Opaque sandbox documents require '*'. The destination is only the new
    // frame window that announced readiness, scoped to this one session.
    session.source?.postMessage({ velaReplay: {
      id: session.id, type, ...(type === 'run' ? { steps: session.steps } : {})
    } }, '*')
  }
  function stop(next = {}) {
    const session = live.current
    if (session) {
      live.current = null
      clearTimeout(session.timer)
      command(session, 'cancel')
    }
    setState(next)
  }
  function watch(session) {
    clearTimeout(session.timer)
    session.timer = setTimeout(() => {
      if (live.current !== session) return
      if (!session.source) stop({ note: 'Preview unavailable. Refresh and try again.' })
      else if (session.mode === 'run') stop({ phase: 'fail', index: session.index, reason: 'timeout' })
      else stop({ note: 'Recording stopped after two inactive minutes.' })
    }, !session.source ? 10000 : session.mode === 'run' ? 4500 : 120000)
  }
  function start(mode) {
    if (live.current) return
    const session = {
      mode, id: crypto.randomUUID(), previous: frame.current?.contentWindow,
      index: 0, steps: mode === 'run' ? recipe : []
    }
    live.current = session
    setState({ phase: 'starting' })
    watch(session)
    onRefresh()
  }
  function checkText() {
    const session = live.current
    if (session?.mode !== 'record' || !session.steps.length) return
    session.mode = 'expect'
    command(session, 'expect')
    watch(session)
    setState({ phase: 'expect' })
  }

  const receive = useEffectEvent(event => {
    if (!active || !open) return
    const session = live.current
    const data = replayMessage(event, frame.current, session?.id)
    if (!data) return
    if (data.type === 'ready') {
      if (!session) {
        if (phase === 'pass' || phase === 'fail') setState({})
        return
      }
      if (session.source) {
        if (event.source !== session.source) stop({ note: 'Preview refreshed. Try again.' })
        return
      }
      if (event.source === session.previous) return
      session.source = event.source
      command(session, session.mode)
      watch(session)
      setState({ phase: session.mode, index: 0 })
      return
    }
    if (!session || event.source !== session.source) return
    if (session.mode === 'run') {
      if (data.index !== session.index) return
      const last = session.index === session.steps.length - 1
      if (data.type === 'fail') stop({ phase: 'fail', index: data.index, reason: data.reason })
      if (data.type === 'pass' && last) stop({ phase: 'pass' })
      if (data.type === 'progress' && !last) {
        watch(session)
        setState({ phase: 'run', index: ++session.index })
      }
      return
    }
    if (data.type === 'blocked' || data.type === 'unsuitable') {
      const note = data.type === 'blocked' ? 'Form fields and editable text are skipped.' : 'Choose a short, visible label.'
      setState({ phase: session.mode, index: session.steps.length, note })
      return
    }
    if (data.type !== 'step') return
    if (session.mode === 'expect' && data.step.kind === 'expect' && session.steps.length) {
      saveRecipe([...session.steps, data.step])
      stop()
    } else if (session.mode === 'record' && data.step.kind === 'click' && session.steps.length < clickLimit) {
      session.steps.push(data.step)
      if (session.steps.length === clickLimit) session.mode = 'expect'
      watch(session)
      setState({ phase: session.mode, index: session.steps.length, last: data.step })
    }
  })

  useEffect(() => {
    if (!visible) return
    function listener(event) { receive(event) }
    window.addEventListener('message', listener)
    return () => {
      window.removeEventListener('message', listener)
      stop()
    }
  }, [visible])
  if (!visible) return null

  const recording = phase === 'record'
  const failed = phase === 'fail'
  const running = ['starting', 'record', 'expect', 'run'].includes(phase)
  const prompt=onDraft&&!running&&replayCheck(recipe)
  let title = state.note
  if (!title) {
    if (phase === 'starting') title = 'Refreshing preview…'
    if (phase === 'record') title = state.index ? state.index + ' / ' + clickLimit + ' · ' + stepLabel(state.last) : 'Click up to ' + clickLimit + ' controls in the preview.'
    if (phase === 'expect') title = 'Click the text you expect to see.'
    if (phase === 'run') title = 'Step ' + (state.index + 1) + ' · ' + stepLabel(recipe[state.index])
    if (failed) title = 'Step ' + (state.index + 1) + ' failed · ' + stepLabel(recipe[state.index])
    if (phase === 'pass') title = 'Passed · ' + summary
    if (phase === 'ready') title = summary
    if (phase === 'idle') title = 'Record clicks and check visible text.'
  }
  return <section className="vr-replay" data-phase={phase} aria-label="Replay">
    <div className="vr-status" role="status">
      {failed ? <CircleX size={15}/> : phase === 'pass' ? <CircleCheck size={15}/> :
        phase === 'expect' ? <ScanText size={15}/> : running && <span className="vr-dot"/>}
      <div>
        <div className="vr-summary" title={title}>{title}</div>
        {failed && <div className="vr-reason">{reasons[state.reason]}</div>}
      </div>
    </div>
    <div className="vr-buttons">
      {running ? <>
        {recording && <button type="button" className="vs-btn" disabled={!state.index} onClick={checkText}>
          <ScanText size={14}/>Check text
        </button>}
        <button type="button" className="vr-cancel" onClick={() => stop()}>Cancel</button>
      </> : recipe ? <>
        {failed && onReport && <button type="button" className="vs-btn"
          title="Add the failed steps to your prompt for review"
          onClick={() => onReport(replayReport(recipe, state))}>Send to Vela</button>}
        <button type="button" className="vs-btn" title="Refresh the preview and replay the recorded clicks" onClick={() => start('run')}>
          <Play size={13}/>Run replay
        </button>
        {prompt && <button type="button" className="vs-icon" aria-label="Draft a local check"
          title="Turn this replay into an editable check for phone and desktop" onClick={()=>onDraft(prompt)}>
          <ListChecks size={15}/>
        </button>}
        <button type="button" className="vs-icon" title="Clear replay" aria-label="Clear replay" onClick={() => { stop(); saveRecipe(null) }}><Trash2 size={14}/></button>
      </> : <button type="button" className="vs-btn" title="Refresh the preview and record clicks. Form fields are skipped." onClick={() => start('record')}>
        <span className="vr-dot"/>Record clicks
      </button>}
      <button type="button" className="vs-icon" aria-label="Close replay" title="Close replay" onClick={() => { stop(); onClose() }}><X size={15}/></button>
    </div>
  </section>
}
