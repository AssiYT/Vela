import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, CircleAlert, LoaderCircle, RotateCw, X } from 'lucide-react'
import { checkWidth, controlHints, fitLabels, fitReport, fitSizes } from './fit.js'
import './fit.css'

const descriptions = {
  pending: 'Checking', pass: 'No issues detected', issue: 'Review findings',
  partial: 'Only partially checked', error: 'Could not measure'
}

export default function FitCheck({ doc, onReport, onClose }) {
  const panel = useRef(null)
  const [results, setResults] = useState([])
  const [revision, rerun] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const preview = panel.current.closest('.vs-pane')?.querySelector('iframe[title="Project preview"]')
    const bounds = (preview || panel.current.parentElement).getBoundingClientRect()
    const queue = fitSizes(bounds.width, bounds.height)
    setResults(queue.map(size => ({ ...size, state: 'pending', issues: [] })))
    async function worker() {
      while (queue.length && !signal.aborted) {
        const size = queue.shift()
        const result = await checkWidth(doc, size, signal).catch(() => ({ ...size, state: 'error', issues: [] }))
        if (!signal.aborted) setResults(list => list.map(item => item.width === size.width ? result : item))
      }
    }
    // Limit live documents on canvas-heavy pages.
    worker()
    worker()
    return () => controller.abort()
  }, [doc, revision])

  const busy = !results.length || results.some(item => item.state === 'pending')
  const incomplete = results.filter(item => ['error', 'partial'].includes(item.state))
  const issues = results.flatMap(({ width, issues }) => issues.map(issue => ({ width, ...issue })))
  const hints = controlHints(results)
  const status = busy ? 'Checking layout and controls…'
    : issues.length && hints.length ? 'Review layout and usability'
    : issues.length ? 'Possible overflow or clipped content'
    : hints.length ? 'Possible usability issues'
    : incomplete.length ? 'Some layouts could not be fully checked.'
    : 'No obvious layout, label, button size or contrast issues detected.'
  return <section ref={panel} className="vf-check" aria-busy={busy} aria-label="Fit check">
    <div className="vf-head">
      <strong>Fit check</strong>
      <button type="button" aria-label="Recheck layout" disabled={busy} onClick={() => rerun(r => r + 1)}>
        <RotateCw size={13}/> Recheck
      </button>
      <button type="button" aria-label="Close fit check" onClick={onClose}><X size={15}/></button>
    </div>
    <div className="vf-sizes">
      {results.map(({ width, height, current, state }) => {
        const Icon = state === 'pending' ? LoaderCircle : state === 'pass' ? Check : CircleAlert
        const title = width + ' × ' + height + ' px' + (current ? ' · Preview at last check' : '') + ' · ' + descriptions[state]
        return <span key={width} className="vf-size" data-width={width} data-state={state} title={title} aria-label={title}>
          <Icon size={13}/>{width}px
        </span>
      })}
    </div>
    <div role="status" title="Samples visible controls and direct text on solid backgrounds. Check with a keyboard and screen reader too.">{status}</div>
    {issues.length > 0 && <ul>
      {issues.map(({ width, selector, kind, px }, i) => <li className="vf-issue" key={i}>
        <span>{width}px</span><code>{selector}</code><span>{px}px {fitLabels[kind]}</span>
      </li>)}
    </ul>}
    {hints.length > 0 && <ul aria-label="Possible usability issues">
      {hints.map(({selector,label,widths},i) => {
        const sizes = widths.map(w=>w+'px').join(', ')
        return <li className="vf-issue vf-hint" key={i}>
          <span title={sizes} aria-label={sizes}>{widths.length===1 ? sizes : widths.length===results.length ? 'All' : widths.length+' sizes'}</span>
          <code>{selector}</code><span>{label}</span>
        </li>
      })}
    </ul>}
    {!busy && incomplete.length > 0 && <div className="vf-incomplete">
      Incomplete at {incomplete.map(item => item.width + 'px').join(', ')}. Check for script errors, large pages or timeouts.
    </div>}
    {!busy && (issues.length > 0 || hints.length > 0) && onReport && <button className="vf-report" type="button"
      title="Add these findings to your prompt for review" onClick={() => onReport(fitReport(results))}>
      Send to Vela <ArrowUpRight size={14}/>
    </button>}
  </section>
}
