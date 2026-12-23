import React, {useRef, useState} from 'react'
import {FlaskConical, LoaderCircle} from 'lucide-react'
import './related-checks.css'

const outcomes = {
  passed: 'Passed in the draft',
  regression: 'Passed on disk, failed in the draft',
  existing: 'Failed on disk and in the draft',
  unavailable: 'Could not verify'
}

export default function RelatedChecks({count, run, disabled, onDraft}) {
  return count > 0 ? <Flows key={count} {...{count, run, disabled, onDraft}}/> : null
}

function Flows({count, run, disabled, onDraft}) {
  const pending = useRef(false)
  const [checking, setChecking] = useState(false)
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  async function check() {
    if (pending.current || disabled || !run) return
    pending.current = true
    setChecking(true)
    setRows([])
    setError('')
    try {
      const results = await run()
      if (!Array.isArray(results) || !results.length) setError('No earlier flows could be checked.')
      else setRows(results)
    } catch (e) {
      setError(e?.message || 'Could not check earlier flows. Try again.')
    } finally {
      pending.current = false
      setChecking(false)
    }
  }
  return <section className="vi-impact vi-related" aria-label="Earlier flows">
    <button type="button" disabled={disabled || checking || !run} onClick={check}>
      {checking ? <LoaderCircle aria-hidden="true" size={15} className="spin"/> : <FlaskConical aria-hidden="true" size={15}/>}
      {checking ? 'Checking' : 'Check'} {count} earlier {count === 1 ? 'flow' : 'flows'}
    </button>
    <div aria-live="polite" aria-busy={checking}>
      {error && <p>{error}</p>}
      {rows.length > 0 && <ul>
        {rows.map(row => {
          const state = Object.hasOwn(outcomes,row.state) ? row.state : 'unavailable'
          return <li key={JSON.stringify([row.thread,row.tool])}>
            <bdi>{row.label}</bdi>
            <strong data-state={state}>{outcomes[state]}</strong>
            {row.detail && <div dir="auto">{row.detail}</div>}
            {state === 'regression' && onDraft && <button type="button" disabled={disabled}
              title="Draft a fix for review" aria-label={'Fix this · ' + row.label} onClick={() => onDraft(row)}>Fix this</button>}
          </li>
        })}
      </ul>}
      {rows.length > 0 && rows.length < count && <p>Results returned for {rows.length} of {count} flows.</p>}
    </div>
  </section>
}
