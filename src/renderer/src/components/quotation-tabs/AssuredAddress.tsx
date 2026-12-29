import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { EntityAddress, QuotationAssured } from '../../../../shared/types'
import { useUnsavedGuard } from '../../utils/useUnsavedGuard'

const NEW = '__new__'

/**
 * The address under an assured of a quotation. A company of the Directory uses one of its own
 * addresses, and a new one is added to it. A typed name keeps its address on the quotation until
 * the conversion adds the company (with this address) to the Directory.
 */
export function AssuredAddress({
  assured,
  text,
  currentId,
  addresses,
  missing,
  onPick,
  onType
}: {
  assured: QuotationAssured
  /** The address as it prints, '' when there is none */
  text: string
  /** The company's address in use */
  currentId?: string
  /** The company's addresses in the Directory */
  addresses: EntityAddress[]
  /** Addresses are printed and this one has none */
  missing: boolean
  onPick: (addressId: string) => Promise<boolean>
  onType: (text: string) => Promise<boolean>
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState('')
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  const inDirectory = !!assured.entityId
  const typing = !inDirectory || choice === NEW
  const start = inDirectory ? '' : text
  const changed = typing ? draft.trim() !== start.trim() : choice !== currentId
  useUnsavedGuard(editing && changed)

  const open = (): void => {
    setChoice(currentId || NEW)
    setDraft(start)
    setEditing(true)
  }
  const save = async (): Promise<void> => {
    if (saving) return
    // Nothing changed, or no address typed for a company: nothing to save
    if (!changed || (typing && inDirectory && !draft.trim())) return setEditing(false)
    setSaving(true)
    try {
      if (await (typing ? onType(draft.trim()) : onPick(choice))) setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (!editing)
    return (
      <button
        type="button"
        className="inline-edit"
        title={text ? 'Click to change the address' : 'Add an address'}
        aria-label={`${text ? 'Change' : 'Add'} the address of ${assured.name}`}
        onClick={open}
        style={{
          fontSize: '0.78rem',
          color: text
            ? 'var(--text-secondary)'
            : missing
              ? 'var(--warning)'
              : 'var(--accent-primary)'
        }}
      >
        {text ? (
          text.split('\n').join(', ')
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Plus size={12} /> Add address
          </span>
        )}
      </button>
    )

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setEditing(false)
        }
      }}
    >
      {inDirectory && addresses.length > 0 && (
        <select
          aria-label={`Address of ${assured.name}`}
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
        >
          {addresses.map((a) => (
            <option key={a.id} value={a.id}>
              {[a.addressLine1.split('\n').join(', '), a.city, a.country]
                .filter(Boolean)
                .join(', ')}
              {a.label ? ` (${a.label})` : ''}
            </option>
          ))}
          <option value={NEW}>+ New address...</option>
        </select>
      )}
      {typing && (
        <textarea
          autoFocus
          aria-label={`New address of ${assured.name}`}
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Full address, as it should print"
          style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
        />
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn-primary"
          disabled={saving}
          onClick={() => void save()}
          style={{ padding: '4px 12px', fontSize: '0.78rem' }}
        >
          Save
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={saving}
          onClick={() => setEditing(false)}
          style={{ padding: '4px 12px', fontSize: '0.78rem' }}
        >
          Cancel
        </button>
        {typing && (
          <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
            {inDirectory
              ? 'Added to this company in the Directory.'
              : 'Kept with this quotation. Saved in the Directory when it becomes a policy.'}
          </span>
        )}
      </div>
    </div>
  )
}
