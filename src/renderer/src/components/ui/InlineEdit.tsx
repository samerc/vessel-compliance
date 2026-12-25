import { useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import DateInput from './DateInput'
import { MoneyInput } from './MoneyInput'
import { useUnsavedGuard } from '../../utils/useUnsavedGuard'

export type InlineValue = string | number | null

/**
 * A value shown as text that becomes a field when clicked. Enter or the tick saves, Escape or the
 * cross leaves it as it was; leaving the field does nothing, so nothing is saved by accident.
 *
 *   <InlineEdit kind="date" label="End Date" value={end} onSave={save}>{formatDate(end)}</InlineEdit>
 */
export default function InlineEdit({
  kind,
  label,
  value,
  onSave,
  children
}: {
  kind: 'text' | 'amount' | 'date'
  label: string
  value: InlineValue | undefined
  /** Resolves false to keep the field open (it was refused) */
  onSave: (value: InlineValue) => Promise<boolean>
  /** The value as text */
  children: React.ReactNode
}): React.JSX.Element {
  const start: InlineValue = value ?? (kind === 'amount' ? null : '')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<InlineValue>(start)
  const [saving, setSaving] = useState(false)
  // Enter arrives in the same event as the last change of a date
  const latest = useRef<InlineValue>(start)
  useUnsavedGuard(editing && draft !== start)

  const put = (v: InlineValue): void => {
    latest.current = v
    setDraft(v)
  }
  const save = async (): Promise<void> => {
    if (saving) return
    const v = typeof latest.current === 'string' ? latest.current.trim() : latest.current
    if (v === start) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      if (await onSave(v)) setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (!editing)
    return (
      <button
        type="button"
        className="inline-edit"
        title={`Click to change: ${label}`}
        onClick={() => {
          put(start)
          setEditing(true)
        }}
      >
        {children}
      </button>
    )

  return (
    <span
      className="inline-edit-field"
      ref={(el) => {
        if (el && !el.contains(document.activeElement)) el.querySelector('input')?.focus()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault()
          void save()
        } else if (e.key === 'Escape') {
          e.stopPropagation()
          setEditing(false)
        }
      }}
    >
      {kind === 'date' ? (
        <DateInput
          aria-label={label}
          value={String(draft ?? '')}
          onChange={(e) => put(e.target.value)}
        />
      ) : kind === 'amount' ? (
        <MoneyInput
          aria-label={label}
          value={typeof draft === 'number' ? draft : null}
          onChange={(v) => put(v ?? null)}
        />
      ) : (
        <input
          type="text"
          aria-label={label}
          value={String(draft ?? '')}
          onChange={(e) => put(e.target.value)}
        />
      )}
      <button
        type="button"
        title="Save (Enter)"
        aria-label="Save"
        disabled={saving}
        onClick={() => void save()}
      >
        <Check size={15} />
      </button>
      <button
        type="button"
        title="Leave as it was (Esc)"
        aria-label="Cancel"
        disabled={saving}
        onClick={() => setEditing(false)}
      >
        <X size={15} />
      </button>
    </span>
  )
}
