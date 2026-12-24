import { useEffect, useRef, useState } from 'react'
import { ok } from '../utils/ipc'
import { formatDate } from '../utils/dateUtils'
import type { QuotationCandidates } from '../../../shared/types'

/** The quotation a policy accepts: null = none, undefined = not said (the record is left as it is) */
export type AcceptedQuotation = { id: string; reference: string } | null | undefined

type Candidate = QuotationCandidates['list'][number]

const describe = (q: Candidate): string =>
  [
    q.reference,
    formatDate(q.date),
    q.premium ? `${q.currency} ${q.premium.toLocaleString('en-US')}` : '',
    q.vessels > 1 ? `${q.vessels} vessels` : '',
    q.lost ? 'marked as lost' : ''
  ]
    .filter(Boolean)
    .join(', ')

/**
 * "This policy accepts quotation ...": found by vessel, cover and start date. One that fits is
 * ticked, several are asked, none shows nothing. It never stops the policy from being saved.
 */
export default function AcceptQuotation({
  vesselId,
  policyTypeId,
  start,
  policyId,
  preselect = true,
  value,
  onChange
}: {
  vesselId: string
  policyTypeId: string
  /** yyyy-mm-dd */
  start: string | null
  policyId?: string | null
  /** Tick the only one that fits; off when an older policy is only being corrected */
  preselect?: boolean
  value: AcceptedQuotation
  onChange: (q: AcceptedQuotation) => void
}): React.JSX.Element | null {
  const [found, setFound] = useState<QuotationCandidates | null>(null)
  const change = useRef(onChange)
  useEffect(() => {
    change.current = onChange
  })

  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      let r: QuotationCandidates = { linked: null, list: [] }
      if (vesselId && policyTypeId)
        try {
          r = ok(
            await window.api.policyQuotationCandidates({ vesselId, policyTypeId, start, policyId })
          )
        } catch {
          /* the policy is saved without it */
        }
      if (!alive) return
      setFound(r)
      const linked = r.list.find((q) => q.id === r.linked)
      const only = preselect && r.list.length === 1 ? r.list[0] : undefined
      const first = linked || only
      change.current(first ? { id: first.id, reference: first.reference } : undefined)
    }
    void load()
    return () => {
      alive = false
    }
  }, [vesselId, policyTypeId, start, policyId, preselect])

  if (!found?.list.length) return null
  const pick = (id: string): void => {
    const q = found.list.find((x) => x.id === id)
    onChange(q ? { id: q.id, reference: q.reference } : null)
  }
  if (found.list.length === 1) {
    const [q] = found.list
    return (
      <label className="accept-quotation">
        <input
          type="checkbox"
          checked={value?.id === q.id}
          onChange={(e) => pick(e.target.checked ? q.id : '')}
        />
        <span>
          This policy accepts quotation <b>{q.reference}</b>
          <span className="muted"> ({describe(q).slice(q.reference.length + 2)})</span>
        </span>
      </label>
    )
  }
  return (
    <label className="accept-quotation">
      <span>Which quotation does this policy accept?</span>
      <select
        value={value?.id ?? (value === null ? 'none' : '')}
        onChange={(e) => pick(e.target.value)}
      >
        {value === undefined && <option value="">Choose...</option>}
        {found.list.map((q) => (
          <option key={q.id} value={q.id}>
            {describe(q)}
          </option>
        ))}
        <option value="none">None of them</option>
      </select>
    </label>
  )
}
