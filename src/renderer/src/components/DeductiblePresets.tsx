import { useCallback, useEffect, useState } from 'react'
import { Plus, Trash2, Pencil, Save, X } from 'lucide-react'
import type { PIDeductible, PIDeductibleSet, PIDeductibleSetItem } from '../../../shared/types'
import { MoneyInput } from './ui'
import { confirmDialog } from './DialogHost'
import { asArray } from '../utils/ipc'

/** One deductible ticked in the preset, with its default amounts */
interface Pick {
  amount: number
  secondaryAmount?: number
}

/**
 * Quotation Settings > P&I > Deductibles: named presets (a chosen list of amount deductibles
 * with default amounts). In a P&I quotation "Apply preset" adds them in one click
 * (`pi_deductible_sets` / `pi_deductible_set_items`).
 */
export default function DeductiblePresets({
  deductibles,
  showSuccess,
  showError
}: {
  deductibles: PIDeductible[]
  showSuccess: (m: string) => void
  showError?: (m: string) => void
}): React.JSX.Element {
  const [presets, setPresets] = useState<(PIDeductibleSet & { items: PIDeductibleSetItem[] })[]>([])
  /** The preset being edited ('new' = not saved yet) */
  const [editId, setEditId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [picks, setPicks] = useState<Record<string, Pick>>({})
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    const sets = asArray<PIDeductibleSet>(await window.api.piGetDeductibleSets())
    const withItems = await Promise.all(
      sets.map(async (s) => ({
        ...s,
        items: asArray<PIDeductibleSetItem>(await window.api.piGetDeductibleSetItems(s.id))
      }))
    )
    setPresets(withItems)
  }, [])
  useEffect(() => {
    const run = async (): Promise<void> => {
      await load()
    }
    void run()
  }, [load])

  const titleOf = (id: string): string => {
    const d = deductibles.find((x) => x.id === id)
    return d ? d.title || d.description.slice(0, 60) || 'Untitled' : ''
  }

  const startEdit = (p?: PIDeductibleSet & { items: PIDeductibleSetItem[] }): void => {
    setEditId(p ? p.id : 'new')
    setName(p?.name || '')
    setPicks(
      Object.fromEntries(
        (p?.items || []).map((i) => [
          i.deductibleId,
          { amount: i.amount, secondaryAmount: i.secondaryAmount }
        ])
      )
    )
  }

  const save = async (): Promise<void> => {
    if (!name.trim()) {
      showError?.('Give the preset a name')
      return
    }
    // In the order of the deductibles list
    const items = deductibles
      .filter((d) => picks[d.id])
      .map((d) => ({
        deductibleId: d.id,
        amount: picks[d.id].amount || 0,
        currency: 'USD',
        secondaryAmount: d.hasSecondary ? picks[d.id].secondaryAmount : undefined
      }))
    if (!items.length) {
      showError?.('Tick at least one deductible')
      return
    }
    setSaving(true)
    try {
      if (editId === 'new') await window.api.piAddDeductibleSet(name.trim(), items)
      else if (editId) await window.api.piUpdateDeductibleSet(editId, name.trim(), items)
      showSuccess('Preset saved')
      setEditId(null)
      await load()
    } finally {
      setSaving(false)
    }
  }

  const remove = async (p: PIDeductibleSet): Promise<void> => {
    if (!(await confirmDialog(`Delete the preset "${p.name}"? Quotations keep their deductibles.`)))
      return
    await window.api.piDeleteDeductibleSet(p.id)
    showSuccess('Preset deleted')
    await load()
  }

  const toggle = (d: PIDeductible, on: boolean): void =>
    setPicks((prev) => {
      const next = { ...prev }
      if (on) next[d.id] = { amount: d.defaultAmount || 0 }
      else delete next[d.id]
      return next
    })

  const amountOf = (n: number): string =>
    n ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '-'

  return (
    <section className="glass-card" style={{ padding: '20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '4px' }}>
        <h3 style={{ fontSize: '1rem', margin: 0, flex: 1 }}>Deductible presets</h3>
        {!editId && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => startEdit()}
            disabled={!deductibles.length}
            title={!deductibles.length ? 'Add deductibles in the settings first' : undefined}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Plus size={16} /> New preset
          </button>
        )}
      </div>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        A chosen list of deductibles with default amounts. In a P&I quotation, Deductibles tab,
        &quot;Apply preset&quot; adds them in one click (in the quotation&apos;s currency); the
        amounts can then be changed.
      </p>

      {editId && (
        <div
          style={{
            border: '1px solid var(--accent-border)',
            borderRadius: '8px',
            padding: '14px',
            marginBottom: '14px'
          }}
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Preset name (e.g. Standard dry cargo)"
            style={{ width: '100%', marginBottom: '12px' }}
            autoFocus
          />
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '36px' }} />
                  <th>Deductible</th>
                  <th style={{ width: '150px' }}>Amount</th>
                  <th style={{ width: '150px' }}>Second amount</th>
                </tr>
              </thead>
              <tbody>
                {deductibles.map((d) => {
                  const pick = picks[d.id]
                  return (
                    <tr key={d.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Include ${titleOf(d.id)}`}
                          checked={!!pick}
                          onChange={(e) => toggle(d, e.target.checked)}
                        />
                      </td>
                      <td style={{ fontSize: '0.85rem' }}>{titleOf(d.id)}</td>
                      <td>
                        {pick && (
                          <MoneyInput
                            value={pick.amount || undefined}
                            onChange={(v) =>
                              setPicks((p) => ({ ...p, [d.id]: { ...p[d.id], amount: v || 0 } }))
                            }
                            style={{ width: '130px' }}
                          />
                        )}
                      </td>
                      <td>
                        {pick && !!d.hasSecondary && (
                          <MoneyInput
                            value={pick.secondaryAmount || undefined}
                            onChange={(v) =>
                              setPicks((p) => ({
                                ...p,
                                [d.id]: { ...p[d.id], secondaryAmount: v || undefined }
                              }))
                            }
                            style={{ width: '130px' }}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div
            style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '12px' }}
          >
            <button type="button" className="btn-secondary" onClick={() => setEditId(null)}>
              <X size={14} /> Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void save()}
              disabled={saving}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Save size={14} /> {saving ? 'Saving...' : 'Save preset'}
            </button>
          </div>
        </div>
      )}

      {presets.map((p) => (
        <div
          key={p.id}
          style={{
            display: 'flex',
            gap: '10px',
            alignItems: 'flex-start',
            padding: '10px 12px',
            border: '1px solid var(--table-border)',
            borderRadius: '8px',
            marginBottom: '8px'
          }}
        >
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{p.name}</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {deductibles
                .map((d) => p.items.find((i) => i.deductibleId === d.id))
                .filter((i): i is PIDeductibleSetItem => !!i)
                .map(
                  (i) =>
                    `${titleOf(i.deductibleId)} ${amountOf(i.amount)}` +
                    (i.secondaryAmount ? ` / ${amountOf(i.secondaryAmount)}` : '')
                )
                .join(' · ') || 'No deductibles'}
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            title={editId ? 'Save or cancel the preset you are editing first' : 'Edit preset'}
            aria-label={`Edit preset ${p.name}`}
            onClick={() => startEdit(p)}
            disabled={!!editId}
            style={{ padding: '4px 8px' }}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="btn-secondary"
            title="Delete preset"
            aria-label={`Delete preset ${p.name}`}
            onClick={() => void remove(p)}
            style={{ padding: '4px 8px', color: 'var(--danger)' }}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      {!presets.length && !editId && (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
          No presets yet.
        </p>
      )}
    </section>
  )
}
