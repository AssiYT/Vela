import React from 'react'
import {LoaderCircle, MousePointerClick, Undo2} from 'lucide-react'
import './explore-changes.css'

const summaries = {
  same: 'No difference observed in these checks',
  changed: 'The draft responded differently from the saved version',
  uncertain: 'Comparison inconclusive',
  failed: 'Could not complete the comparison'
}

export default function ExploreChanges({run, disabled, restore, undo, result, checking}) {
  if(!run)return null
  const n=Number.isSafeInteger(result?.checks)&&result.checks>0?result.checks:0
  const state=result&&Object.hasOwn(summaries,result.state)&&(n||result.state!=='same')?result.state:'uncertain'
  const fix=state==='changed'&&n?result?.proposal:null
  return <section className="vi-impact vi-explore">
    <button type="button" disabled={disabled || checking} onClick={run}
      title="Compare how controls respond in the draft and the version on disk">
      {checking ? <LoaderCircle aria-hidden="true" size={15} className="spin"/> : <MousePointerClick aria-hidden="true" size={15}/>}
      {checking ? 'Comparing controls…' : 'Try controls'}
    </button>
    {undo&&<button type="button" disabled={disabled||checking} onClick={undo}><Undo2 aria-hidden="true" size={14}/>Undo suggested fix</button>}
    <div role="status" aria-atomic="true" aria-busy={checking}>
      {result && <p>
        <strong>{summaries[state]}{n > 0 && ' · '+n+(n === 1 ? ' check' : ' checks')}</strong>
        {result.detail && <bdi>{result.detail}</bdi>}
      </p>}
    </div>
    {fix&&restore&&<div className="vi-offer">
      <p>One small edit restored the earlier response in my checks at both widths. Other behavior could change.</p>
      <details>
        <summary>Review edit in <bdi>{fix.path}</bdi> · line {fix.line}</summary>
        {fix.removed&&<pre><del>{'− '+fix.removed}</del></pre>}
        {fix.insert&&<pre><ins>{'+ '+fix.insert}</ins></pre>}
      </details>
      <button type="button" disabled={disabled||checking} onClick={()=>restore(fix.id)}>Try this fix in draft</button>
    </div>}
  </section>
}
