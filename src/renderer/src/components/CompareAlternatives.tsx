import { Fragment, useEffect, useState } from 'react'
import { Check, Columns3 } from 'lucide-react'
import type { Quotation } from '../../../shared/types'
import type { ComparedItem, ComparedSection } from '../services/quotationAlternatives'
import { Modal, Spinner } from './ui'

export interface AlternativeColumn {
  id: string
  label: string
  /** Under the name: the premium, the limit or value when each alternative has its own */
  details: string[]
}

/**
 * The alternatives of a quotation side by side, one row per condition, warranty, deductible and
 * exclusion, so the right one is chosen before converting
 */
export default function CompareAlternatives({
  quotation,
  alternatives,
  selectedId,
  onSelect,
  onClose
}: {
  quotation: Quotation
  alternatives: AlternativeColumn[]
  selectedId: string
  onSelect: (id: string) => void
  onClose: () => void
}): React.JSX.Element {
  const [sections, setSections] = useState<ComparedSection[] | null>(null)
  const [error, setError] = useState('')
  const [onlyDifferent, setOnlyDifferent] = useState(false)

  useEffect(() => {
    let alive = true
    import('../services/quotationAlternatives')
      .then((m) => m.compareAlternatives(quotation))
      .then((s) => alive && setSections(s))
      .catch((e) => alive && setError((e instanceof Error && e.message) || 'Could not be read'))
    return () => {
      alive = false
    }
  }, [quotation])

  const has = (item: ComparedItem, altId: string): boolean => item.altIds.includes(altId)
  const differs = (item: ComparedItem): boolean => !alternatives.every((a) => has(item, a.id))
  // The alternatives of another vessel are not among the columns: neither are their items
  const shown = (sections || [])
    .map((s) => {
      const items = s.items.filter((i) => alternatives.some((a) => has(i, a.id)))
      return { title: s.title, all: items, items: onlyDifferent ? items.filter(differs) : items }
    })
    .filter((s) => s.items.length > 0)

  return (
    <Modal
      title="Compare alternatives"
      icon={<Columns3 size={18} />}
      width={1040}
      onClose={onClose}
      footer={
        <button className="btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <label
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '12px',
          fontSize: '0.85rem',
          cursor: 'pointer'
        }}
      >
        <input
          type="checkbox"
          checked={onlyDifferent}
          onChange={(e) => setOnlyDifferent(e.target.checked)}
        />
        Show only what differs
      </label>
      {error ? (
        <p style={{ color: 'var(--danger)' }}>{error}</p>
      ) : !sections ? (
        <Spinner />
      ) : (
        <div className="table-wrap" style={{ maxHeight: '60vh', overflow: 'auto' }}>
          <table className="data-table compare-alternatives">
            <thead>
              <tr>
                <th>Included in the cover</th>
                {alternatives.map((a) => (
                  <th key={a.id} className="alt">
                    <div>{a.label}</div>
                    {a.details.map((d) => (
                      <div key={d} className="detail">
                        {d}
                      </div>
                    ))}
                    <button
                      className={
                        a.id === selectedId ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'
                      }
                      aria-pressed={a.id === selectedId}
                      onClick={() => onSelect(a.id)}
                    >
                      {a.id === selectedId ? 'Selected' : 'Select'}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={alternatives.length + 1}>
                    {onlyDifferent
                      ? 'The alternatives have the same conditions, warranties, deductibles and exclusions.'
                      : 'Nothing is selected on the quotation yet.'}
                  </td>
                </tr>
              )}
              {shown.map((s) => (
                <Fragment key={s.title}>
                  <tr className="section">
                    <td>{s.title}</td>
                    {alternatives.map((a) => (
                      <td key={a.id} className="alt">
                        {s.all.filter((i) => has(i, a.id)).length}
                      </td>
                    ))}
                  </tr>
                  {s.items.map((i) => (
                    <tr key={`${i.ref}|${i.text}`} className={differs(i) ? 'differs' : undefined}>
                      <td>
                        {i.ref && <strong>{i.ref} </strong>}
                        {i.text}
                      </td>
                      {alternatives.map((a) => (
                        <td key={a.id} className="alt">
                          {has(i, a.id) ? (
                            <Check size={16} aria-label="Included" />
                          ) : (
                            <span aria-label="Not included">-</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}
