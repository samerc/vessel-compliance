import { useEffect, useState } from 'react'
import { ok } from '../utils/ipc'
import type { QuotationChange, QuotationChanges as Changes } from '../../../shared/types'

const text = (c: QuotationChange): React.ReactNode => {
  if (c.kind === 'added') return <>added{c.to ? `: ${c.to}` : ''}</>
  if (c.kind === 'removed') return <>removed{c.from ? ` (was ${c.from})` : ''}</>
  if (c.kind === 'wording') return 'wording changed'
  return (
    <>
      {c.from || 'none'} to <b>{c.to || 'none'}</b>
    </>
  )
}

/** Changes in lists, one per section */
export function ChangesBySection({ changes }: { changes: QuotationChange[] }): React.JSX.Element {
  const sections = [...new Set(changes.map((c) => c.section))]
  return (
    <>
      {sections.map((s) => (
        <div key={s}>
          <div className="muted">{s}</div>
          <ul>
            {changes
              .filter((c) => c.section === s)
              .map((c, i) => (
                <li key={i}>
                  {c.name}: {text(c)}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </>
  )
}

/** For who approves: what changed since the last approval, or since the revision before.
 *  Nothing on a quotation that was never approved and has no earlier revision */
export default function QuotationChanges({
  quotationId
}: {
  quotationId: string
}): React.JSX.Element | null {
  const [state, setState] = useState<Changes | null | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let alive = true
    window.api
      .quotationGetChanges(quotationId)
      .then((r) => alive && setState(ok(r)))
      .catch(() => alive && setState('failed'))
    return () => {
      alive = false
    }
  }, [quotationId])

  if (state === null) return null
  if (state === 'loading') return <p className="muted">Looking for changes...</p>
  if (state === 'failed')
    return (
      <p role="alert" style={{ color: 'var(--danger)' }}>
        The list of changes could not be read. Check the quotation before approving.
      </p>
    )
  if (!state.changes.length) return <p className="muted">Nothing changed since {state.since}.</p>
  return (
    <section className="quotation-changes" aria-label="What changed">
      <h4>Changed since {state.since}</h4>
      <div className="quotation-changes-list" tabIndex={0}>
        <ChangesBySection changes={state.changes} />
      </div>
    </section>
  )
}
