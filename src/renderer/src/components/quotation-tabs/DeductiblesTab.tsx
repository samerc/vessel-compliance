import { useState, useEffect, useRef } from 'react'
import { Plus, Trash2, ChevronDown, ChevronRight, X, Pencil, Save } from 'lucide-react'
import {
  Quotation,
  PIDeductible,
  PIDeductibleSet,
  PITextDeductible,
  QuotationDeductible,
  QuotationTextDeductible,
  QuotationPIAlternative,
  QuotationVessel,
  PISectionTexts
} from '../../../../shared/types'
import RichTextEditor from '../RichTextEditor'
import VesselScopeChips from '../VesselScopeChips'
import { AlternativeScopeChips, PickerDropdown, MoneyInput } from './shared'
import { useDragSort, DragHandle, moveInArray } from '../ui'
import { ALT_COLORS, confirmDelete } from './sharedUtils'
import DeductibleValueInputs from './DeductibleValueInputs'
import { fillDeductibleText, withCurrency } from '../../../../shared/deductibleValues'
import { ok } from '../../utils/ipc'
import { inTypeScope } from '../../../../shared/quotationTypes'
import { masterData } from './masterDataCache'

export default function DeductiblesTab({
  quotation,
  showSuccess,
  updateField,
  setQ,
  getEffectiveText,
  piAlternatives = [],
  selectedPIAltId = null
}: {
  quotation: Quotation
  showSuccess: (m: string) => void
  showError?: (m: string) => void
  isLight?: boolean
  updateField: (f: string, v: unknown) => void
  setQ: (fn: (p: Quotation) => Quotation) => void
  getEffectiveText: (key: keyof PISectionTexts) => string
  piAlternatives?: QuotationPIAlternative[]
  selectedPIAltId?: string | null
}): React.JSX.Element {
  const altStyle = (altId: string | null | undefined): React.CSSProperties => {
    if (piAlternatives.length < 2 || !selectedPIAltId) return {}
    const matches = !altId || altId === selectedPIAltId
    if (matches)
      return {
        borderLeft: `3px solid ${ALT_COLORS[piAlternatives.findIndex((a) => a.id === selectedPIAltId) % ALT_COLORS.length]}`
      }
    const otherIdx = piAlternatives.findIndex((a) => a.id === altId)
    return {
      borderLeft: `3px dashed ${ALT_COLORS[otherIdx >= 0 ? otherIdx % ALT_COLORS.length : 0]}40`
    }
  }
  const [deductibles, setDeductibles] = useState<QuotationDeductible[]>([])
  // Per-vessel amounts opened / folded by the user (default: open only when a vessel differs)
  const [perVesselOpen, setPerVesselOpen] = useState<Record<string, boolean>>({})
  const [masterDeductibles, setMasterDeductibles] = useState<PIDeductible[]>([])
  const [presets, setPresets] = useState<PIDeductibleSet[]>([])
  const [textDeds, setTextDeds] = useState<QuotationTextDeductible[]>([])
  const [masterTextDeds, setMasterTextDeds] = useState<PITextDeductible[]>([])
  const [newCustomDesc, setNewCustomDesc] = useState('')
  const [newTextTitle, setNewTextTitle] = useState('')
  const [newTextDed, setNewTextDed] = useState('')
  const [editingDescId, setEditingDescId] = useState<string | null>(null)
  const [editDescText, setEditDescText] = useState('')
  const [editingTextId, setEditingTextId] = useState<string | null>(null)
  const [editTextTitle, setEditTextTitle] = useState('')
  const [editTextContent, setEditTextContent] = useState('')
  const [showAdditionalText, setShowAdditionalText] = useState(false)
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  // The cover of a policy is what it is: nothing is filled in by itself when it is opened
  const defaultsApplied = useRef(!!quotation.policyCover)

  useEffect(() => {
    const loadData = async (): Promise<void> => {
      const [qd, md, td, mtd, qv] = await Promise.all([
        window.api.getQuotationDeductibles(quotation.id),
        masterData('piGetDeductibles'),
        window.api.getQuotationTextDeductibles(quotation.id),
        masterData('piGetTextDeductibles'),
        window.api.getQuotationVessels(quotation.id)
      ])
      const safeQd = Array.isArray(qd) ? qd : []
      // Only the items offered for this quotation type (P&I or FD&D)
      const typeCode = quotation.quotationTypeCode
      const safeMd = (Array.isArray(md) ? md : []).filter((m) => inTypeScope(m.typeScope, typeCode))
      const safeTd = Array.isArray(td) ? td : []
      const safeMtd = (Array.isArray(mtd) ? mtd : []).filter((m) =>
        inTypeScope(m.typeScope, typeCode)
      )
      setDeductibles(safeQd)
      setMasterDeductibles(safeMd)
      setTextDeds(safeTd)
      setMasterTextDeds(safeMtd)
      setQVessels(Array.isArray(qv) ? qv : [])
      // Presets are P&I lists of amount deductibles (Quotation Settings > P&I > Deductibles)
      if (typeCode === 'P') {
        const sets = await window.api.piGetDeductibleSets()
        setPresets(Array.isArray(sets) ? sets : [])
      }

      // Auto-include default text deductibles on first load — only when the quotation's list
      // really loaded empty (a failed load must not re-seed duplicates over existing rows)
      if (
        !defaultsApplied.current &&
        Array.isArray(td) &&
        safeTd.length === 0 &&
        safeMtd.length > 0
      ) {
        defaultsApplied.current = true
        const defaults = safeMtd.filter((t) => t.defaultIncluded)
        for (let i = 0; i < defaults.length; i++) {
          await window.api.addQuotationTextDeductible({
            quotationId: quotation.id,
            piTextDeductibleId: defaults[i].id,
            title: defaults[i].title,
            text: defaults[i].text,
            fieldValues: defaults[i].defaultValues || null,
            order: i
          })
        }
        if (defaults.length > 0) {
          const freshTd = await window.api.getQuotationTextDeductibles(quotation.id)
          setTextDeds(Array.isArray(freshTd) ? freshTd : [])
        }
      } else {
        defaultsApplied.current = true
      }
    }
    loadData()
  }, [quotation.id, quotation.quotationTypeCode])
  // After an edit: re-read only this quotation's deductibles (the settings lists do not change)
  const reload = async (): Promise<void> => {
    const [qd, td] = await Promise.all([
      window.api.getQuotationDeductibles(quotation.id),
      window.api.getQuotationTextDeductibles(quotation.id)
    ])
    setDeductibles(Array.isArray(qd) ? qd : [])
    setTextDeds(Array.isArray(td) ? td : [])
  }

  const handleAddFromMaster = async (masterId: string): Promise<void> => {
    const master = masterDeductibles.find((m) => m.id === masterId)
    if (!master) return
    await window.api.addQuotationDeductible({
      quotationId: quotation.id,
      piDeductibleId: masterId,
      title: master.title,
      description: master.description,
      amount: 0,
      currency: quotation.premiumCurrency || 'USD',
      secondaryDescription: master.hasSecondary ? master.secondaryDescription : undefined,
      order: deductibles.length
    })
    showSuccess('Deductible added')
    await reload()
  }

  // One click: the preset's deductibles with its amounts, in the quotation's currency. One already
  // on the quotation keeps what it has (nothing is replaced or removed)
  const applyPreset = async (setId: string): Promise<void> => {
    const preset = presets.find((p) => p.id === setId)
    const items = await window.api.piGetDeductibleSetItems(setId)
    if (!preset || !Array.isArray(items)) return
    const have = new Set(deductibles.map((d) => d.piDeductibleId).filter(Boolean))
    const byId = new Map(items.map((i) => [i.deductibleId, i]))
    const toAdd = masterDeductibles.filter((m) => byId.has(m.id) && !have.has(m.id))
    const kept = masterDeductibles.filter((m) => byId.has(m.id) && have.has(m.id)).length
    for (let i = 0; i < toAdd.length; i++) {
      const m = toAdd[i]
      const item = byId.get(m.id)!
      await window.api.addQuotationDeductible({
        quotationId: quotation.id,
        piDeductibleId: m.id,
        title: m.title,
        description: m.description,
        amount: item.amount || 0,
        currency: quotation.premiumCurrency || 'USD',
        secondaryAmount: m.hasSecondary ? item.secondaryAmount || undefined : undefined,
        secondaryDescription: m.hasSecondary ? m.secondaryDescription : undefined,
        order: deductibles.length + i
      })
    }
    showSuccess(
      `${preset.name}: ${toAdd.length} deductible${toAdd.length === 1 ? '' : 's'} added` +
        (kept ? `, ${kept} already on the quotation kept as they are` : '')
    )
    await reload()
  }

  const addCustomDeductible = async (): Promise<void> => {
    if (!newCustomDesc.trim()) return
    await window.api.addQuotationDeductible({
      quotationId: quotation.id,
      description: newCustomDesc.trim(),
      amount: 0,
      currency: quotation.premiumCurrency || 'USD',
      order: deductibles.length
    })
    setNewCustomDesc('')
    showSuccess('Custom deductible added')
    await reload()
  }

  const handleUpdate = async (
    id: string,
    updates: {
      title?: string
      amount?: number
      currency?: string
      secondaryAmount?: number
      description?: string
      vesselAmounts?: Record<string, number> | null
      vesselSecondaryAmounts?: Record<string, number> | null
      previousAmount?: number | null
      previousSecondaryAmount?: number | null
    }
  ): Promise<void> => {
    await window.api.updateQuotationDeductible(id, updates)
  }

  const updateDeductibleVesselAmount = (
    dedId: string,
    vesselId: string,
    amount: number | undefined
  ): void => {
    setDeductibles((prev) =>
      prev.map((d) => {
        if (d.id !== dedId) return d
        const va = { ...(d.vesselAmounts || {}) }
        if (amount == null) {
          delete va[vesselId]
        } else {
          va[vesselId] = amount
        }
        // If all vessel amounts are the same, collapse to single amount
        const vals = Object.values(va)
        if (
          vals.length === qVessels.length &&
          vals.length > 0 &&
          vals.every((v) => v === vals[0])
        ) {
          return { ...d, amount: vals[0], vesselAmounts: null }
        }
        return { ...d, vesselAmounts: Object.keys(va).length > 0 ? va : null }
      })
    )
  }

  const saveDeductibleVesselAmounts = async (dedId: string): Promise<void> => {
    const ded = deductibles.find((d) => d.id === dedId)
    if (!ded) return
    await handleUpdate(dedId, { amount: ded.amount, vesselAmounts: ded.vesselAmounts || null })
  }

  const updateDeductibleVesselSecondaryAmount = (
    dedId: string,
    vesselId: string,
    amount: number | undefined
  ): void => {
    setDeductibles((prev) =>
      prev.map((d) => {
        if (d.id !== dedId) return d
        const va = { ...(d.vesselSecondaryAmounts || {}) }
        if (amount == null) {
          delete va[vesselId]
        } else {
          va[vesselId] = amount
        }
        // If all vessel amounts are the same, collapse to the single secondary amount
        const vals = Object.values(va)
        if (
          vals.length === qVessels.length &&
          vals.length > 0 &&
          vals.every((v) => v === vals[0])
        ) {
          return { ...d, secondaryAmount: vals[0], vesselSecondaryAmounts: null }
        }
        return { ...d, vesselSecondaryAmounts: Object.keys(va).length > 0 ? va : null }
      })
    )
  }

  const saveDeductibleVesselSecondaryAmounts = async (dedId: string): Promise<void> => {
    const ded = deductibles.find((d) => d.id === dedId)
    if (!ded) return
    await handleUpdate(dedId, {
      secondaryAmount: ded.secondaryAmount,
      vesselSecondaryAmounts: ded.vesselSecondaryAmounts || null
    })
  }

  // Deductibles move by their handle (drag, or Up / Down on it)
  const deductibleSort = useDragSort(deductibles.length, (from, to) => {
    const newOrder = moveInArray(deductibles, from, to)
    setDeductibles(newOrder)
    void window.api.reorderQuotationDeductibles(newOrder.map((d) => d.id))
  })

  const handleAddTextDed = async (): Promise<void> => {
    if (!newTextTitle.trim() && !newTextDed.trim()) return
    await window.api.addQuotationTextDeductible({
      quotationId: quotation.id,
      title: newTextTitle,
      text: newTextDed,
      order: textDeds.length
    })
    setNewTextTitle('')
    setNewTextDed('')
    showSuccess('Text deductible added')
    await reload()
  }

  const addTextFromMaster = async (masterId: string): Promise<void> => {
    const master = masterTextDeds.find((m) => m.id === masterId)
    if (!master) return
    await window.api.addQuotationTextDeductible({
      quotationId: quotation.id,
      piTextDeductibleId: master.id,
      title: master.title,
      text: master.text,
      fieldValues: master.defaultValues || null,
      order: textDeds.length
    })
    showSuccess('Text deductible added')
    await reload()
  }

  const textDedSort = useDragSort(
    textDeds.length,
    (from, to) => {
      const newOrder = moveInArray(textDeds, from, to)
      setTextDeds(newOrder)
      void window.api.reorderQuotationTextDeductibles(newOrder.map((d) => d.id))
    },
    { disabled: (i) => textDeds[i]?.id === editingTextId }
  )

  const updateDeductibleScope = async (id: string, scope: string[] | null): Promise<void> => {
    setDeductibles((prev) => prev.map((d) => (d.id === id ? { ...d, vesselScope: scope } : d)))
    await window.api.updateQuotationDeductible(id, { vesselScope: scope })
  }

  const updateDeductibleAltId = async (id: string, altId: string | null): Promise<void> => {
    ok(await window.api.updateQuotationItemAlternativeId('quotation_deductibles', id, altId))
    setDeductibles((prev) => prev.map((d) => (d.id === id ? { ...d, alternativeId: altId } : d)))
  }

  const updateTextDeductibleAltId = async (id: string, altId: string | null): Promise<void> => {
    ok(await window.api.updateQuotationItemAlternativeId('quotation_text_deductibles', id, altId))
    setTextDeds((prev) => prev.map((d) => (d.id === id ? { ...d, alternativeId: altId } : d)))
  }

  const updateTextDeductibleScope = async (id: string, scope: string[] | null): Promise<void> => {
    setTextDeds((prev) => prev.map((d) => (d.id === id ? { ...d, vesselScope: scope } : d)))
    await window.api.updateQuotationTextDeductible(id, { vesselScope: scope })
  }

  // FD&D has no amount deductibles: one list of deductible wordings (amount ones already on an
  // older quotation still show, they are exported)
  const isFdd = quotation.quotationTypeCode === 'F'
  const showAmountSection = !isFdd || deductibles.length > 0

  return (
    <div>
      <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>Deductibles</h3>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0 0 12px' }}>
        {isFdd
          ? 'The deductibles of this quotation: change the values below each one, edit its wording or add your own.'
          : 'Amount deductibles (with per-vessel and previous amounts, used in the QuickBooks export) and other deductible wordings. Each deductible can be scoped to a specific alternative.'}
      </p>

      {showAmountSection && (
        <>
          {!isFdd && (
            <h4 style={{ fontSize: '0.9rem', margin: '0 0 10px' }}>Deductibles (amount)</h4>
          )}
          {/* Add from settings dropdown (none for a type without amount deductibles, e.g. FD&D) */}
          {masterDeductibles.length > 0 && (
            <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
              <PickerDropdown
                placeholder="Add deductible from settings..."
                options={masterDeductibles.map((d) => ({
                  value: d.id,
                  label: d.title || d.description.slice(0, 80) || 'Untitled deductible'
                }))}
                onSelect={handleAddFromMaster}
              />
              {presets.length > 0 && (
                <select
                  aria-label="Apply preset"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) void applyPreset(e.target.value)
                  }}
                  style={{ fontSize: '0.85rem', minWidth: '200px' }}
                >
                  <option value="">Apply preset...</option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Deductibles list */}
          {deductibles.map((d, i) => (
            <div
              key={d.id}
              {...deductibleSort.rowProps(i)}
              style={{
                padding: '10px 14px',
                borderRadius: '8px',
                border: '1px solid var(--table-border)',
                marginBottom: '8px',
                ...altStyle(d.alternativeId)
              }}
            >
              {/* Row 1: reorder + title + amounts + actions */}
              <div
                style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px' }}
              >
                <DragHandle {...deductibleSort.handleProps(i, `Move deductible ${i + 1}`)} />
                {d.title && (
                  <span
                    style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}
                  >
                    {d.title}
                  </span>
                )}
                <input
                  type="text"
                  defaultValue={d.currency}
                  onBlur={(e) => handleUpdate(d.id, { currency: e.target.value })}
                  style={{
                    width: '60px',
                    padding: '4px 6px',
                    fontSize: '0.82rem',
                    borderRadius: '4px'
                  }}
                />
                <MoneyInput
                  value={d.amount || undefined}
                  onChange={(val) =>
                    setDeductibles((prev) =>
                      prev.map((dd) => (dd.id === d.id ? { ...dd, amount: val || 0 } : dd))
                    )
                  }
                  onBlur={(val) => handleUpdate(d.id, { amount: val || 0 })}
                  style={{
                    width: '120px',
                    padding: '4px 6px',
                    fontSize: '0.82rem',
                    borderRadius: '4px'
                  }}
                />
                {(d.secondaryDescription || /\{currency\}|\{amount\}/.test(d.description)) && (
                  <>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      2nd:
                    </span>
                    <MoneyInput
                      value={d.secondaryAmount || undefined}
                      onChange={(val) =>
                        setDeductibles((prev) =>
                          prev.map((dd) =>
                            dd.id === d.id ? { ...dd, secondaryAmount: val || 0 } : dd
                          )
                        )
                      }
                      onBlur={(val) => handleUpdate(d.id, { secondaryAmount: val || 0 })}
                      style={{
                        width: '120px',
                        padding: '4px 6px',
                        fontSize: '0.82rem',
                        borderRadius: '4px'
                      }}
                    />
                  </>
                )}
                {!d.piDeductibleId && (
                  <span
                    style={{
                      fontSize: '0.7rem',
                      padding: '1px 4px',
                      borderRadius: '3px',
                      background: 'rgba(var(--accent-primary-rgb), 0.1)',
                      color: 'var(--accent-primary)'
                    }}
                  >
                    custom
                  </span>
                )}
                <div style={{ flex: 1 }} />
                <button
                  title="Edit"
                  aria-label="Edit"
                  onClick={() => {
                    setEditingDescId(editingDescId === d.id ? null : d.id)
                    setEditDescText(d.description)
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: '2px'
                  }}
                >
                  <Pencil size={12} />
                </button>
                <button
                  title="Delete"
                  aria-label="Delete"
                  onClick={async () => {
                    await window.api.deleteQuotationDeductible(d.id)
                    await reload()
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--danger)',
                    padding: '2px'
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {/* Row 2: previous amounts (compact, secondary) */}
              <div
                style={{
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'center',
                  paddingLeft: '24px',
                  marginBottom: '4px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span
                    style={{ fontSize: '0.7rem', color: 'var(--danger)', whiteSpace: 'nowrap' }}
                  >
                    Previous:
                  </span>
                  <MoneyInput
                    value={d.previousAmount}
                    onChange={(val) =>
                      setDeductibles((prev) =>
                        prev.map((dd) =>
                          dd.id === d.id ? { ...dd, previousAmount: val ?? null } : dd
                        )
                      )
                    }
                    onBlur={(val) => handleUpdate(d.id, { previousAmount: val || null })}
                    placeholder="—"
                    style={{
                      width: '90px',
                      padding: '3px 6px',
                      fontSize: '0.75rem',
                      color: 'var(--danger)',
                      borderRadius: '4px'
                    }}
                  />
                </div>
                {(d.secondaryDescription || /\{currency\}|\{amount\}/.test(d.description)) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span
                      style={{ fontSize: '0.7rem', color: 'var(--danger)', whiteSpace: 'nowrap' }}
                    >
                      Previous 2nd:
                    </span>
                    <MoneyInput
                      value={d.previousSecondaryAmount}
                      onChange={(val) =>
                        setDeductibles((prev) =>
                          prev.map((dd) =>
                            dd.id === d.id ? { ...dd, previousSecondaryAmount: val ?? null } : dd
                          )
                        )
                      }
                      onBlur={(val) => handleUpdate(d.id, { previousSecondaryAmount: val || null })}
                      placeholder="—"
                      style={{
                        width: '90px',
                        padding: '3px 6px',
                        fontSize: '0.75rem',
                        color: 'var(--danger)',
                        borderRadius: '4px'
                      }}
                    />
                  </div>
                )}
              </div>
              {/* Per-vessel amount inputs (only the vessels this deductible is scoped to) */}
              {(() => {
                const scopedVessels = d.vesselScope
                  ? qVessels.filter((v) => d.vesselScope!.includes(v.id))
                  : qVessels
                if (scopedVessels.length < 2 || !(d.amount > 0 || d.vesselAmounts)) return null
                const hasSecondary = !!(
                  d.secondaryDescription || /\{currency\}|\{amount\}/.test(d.description)
                )
                // Folded while every vessel has the deductible's own amount; a vessel with its
                // own amount keeps it open, so a difference is never hidden
                const num = (x: unknown): number | null =>
                  x === null || x === undefined || x === '' ? null : Number(x)
                const differs = scopedVessels.some((v) => {
                  const a = num(d.vesselAmounts?.[v.id])
                  const s = num(d.vesselSecondaryAmounts?.[v.id])
                  return (
                    (a !== null && a !== num(d.amount)) ||
                    (s !== null && s !== num(d.secondaryAmount))
                  )
                })
                const open = perVesselOpen[d.id] ?? differs
                const toggle = (): void => setPerVesselOpen((p) => ({ ...p, [d.id]: !open }))
                if (!open)
                  return (
                    <div style={{ paddingLeft: '24px', marginBottom: '6px' }}>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={toggle}
                        title="Open to give a vessel its own amount"
                        style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}
                      >
                        <ChevronRight size={13} /> Amount per vessel: the same for all{' '}
                        {scopedVessels.length} vessels
                      </button>
                    </div>
                  )
                return (
                  <div style={{ paddingLeft: '24px', marginBottom: '6px' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '4px'
                      }}
                    >
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={toggle}
                        title="Fold the per-vessel amounts"
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                          width: '140px',
                          justifyContent: 'flex-start',
                          padding: '2px 0'
                        }}
                      >
                        <ChevronDown size={13} /> Amount (per vessel):
                      </button>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--text-secondary)',
                          width: '150px'
                        }}
                      >
                        Primary
                      </span>
                      {hasSecondary && (
                        <span
                          style={{
                            fontSize: '0.72rem',
                            color: 'var(--text-secondary)',
                            width: '150px'
                          }}
                        >
                          2nd
                        </span>
                      )}
                    </div>
                    {scopedVessels.map((v) => {
                      const perVesselVal = d.vesselAmounts ? d.vesselAmounts[v.id] : undefined
                      const displayVal = perVesselVal ?? d.amount ?? ''
                      const perVesselSec = d.vesselSecondaryAmounts
                        ? d.vesselSecondaryAmounts[v.id]
                        : undefined
                      const displaySec = perVesselSec ?? d.secondaryAmount ?? undefined
                      return (
                        <div
                          key={v.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            marginBottom: '3px'
                          }}
                        >
                          <span
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--text-secondary)',
                              width: '140px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap'
                            }}
                            title={(v.name || v.vesselLabel).toUpperCase()}
                          >
                            {(v.name || v.vesselLabel).toUpperCase()}
                          </span>
                          <MoneyInput
                            value={
                              typeof displayVal === 'number'
                                ? displayVal
                                : parseFloat(String(displayVal)) || undefined
                            }
                            onChange={(val) => updateDeductibleVesselAmount(d.id, v.id, val)}
                            onBlur={() => saveDeductibleVesselAmounts(d.id)}
                            placeholder="0"
                            showZero
                            style={{
                              width: '150px',
                              padding: '4px 8px',
                              borderRadius: '6px',
                              fontSize: '0.82rem'
                            }}
                          />
                          {hasSecondary && (
                            <MoneyInput
                              value={displaySec}
                              onChange={(val) =>
                                updateDeductibleVesselSecondaryAmount(d.id, v.id, val)
                              }
                              onBlur={() => saveDeductibleVesselSecondaryAmounts(d.id)}
                              placeholder="0"
                              showZero
                              style={{
                                width: '150px',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                fontSize: '0.82rem'
                              }}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
              {/* Description (editable) */}
              {editingDescId === d.id ? (
                <div style={{ display: 'flex', gap: '6px', marginBottom: '4px' }}>
                  <textarea
                    value={editDescText}
                    onChange={(e) => setEditDescText(e.target.value)}
                    style={{
                      flex: 1,
                      minHeight: '40px',
                      resize: 'vertical',
                      fontSize: '0.82rem',
                      padding: '4px 8px',
                      borderRadius: '4px'
                    }}
                  />
                  <button
                    onClick={async () => {
                      await handleUpdate(d.id, { description: editDescText })
                      setEditingDescId(null)
                      setDeductibles((prev) =>
                        prev.map((dd) =>
                          dd.id === d.id ? { ...dd, description: editDescText } : dd
                        )
                      )
                    }}
                    className="btn-primary"
                    style={{ padding: '4px 8px', fontSize: '0.75rem', alignSelf: 'flex-end' }}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: '0.83rem',
                    paddingLeft: '24px',
                    whiteSpace: 'pre-wrap',
                    color: 'var(--text-primary)'
                  }}
                >
                  {d.description
                    .replace(
                      /\{currency\}\s*\{amount\}/g,
                      d.secondaryAmount != null
                        ? `${d.currency} ${d.secondaryAmount.toLocaleString()}`
                        : '___'
                    )
                    .replace(/\{currency\}/g, d.currency)
                    .replace(
                      /\{amount\}/g,
                      d.secondaryAmount != null
                        ? `${d.currency} ${d.secondaryAmount.toLocaleString()}`
                        : '___'
                    )}
                </div>
              )}
              {d.secondaryDescription && (
                <div
                  style={{
                    fontSize: '0.78rem',
                    paddingLeft: '24px',
                    whiteSpace: 'pre-wrap',
                    color: 'var(--text-secondary)',
                    marginTop: '2px'
                  }}
                >
                  {d.secondaryDescription
                    .replace(
                      /\{currency\}\s*\{amount\}/g,
                      d.secondaryAmount != null
                        ? `${d.currency} ${d.secondaryAmount.toLocaleString()}`
                        : '___'
                    )
                    .replace(/\{currency\}/g, d.currency)
                    .replace(
                      /\{amount\}/g,
                      d.secondaryAmount != null
                        ? `${d.currency} ${d.secondaryAmount.toLocaleString()}`
                        : '___'
                    )}
                </div>
              )}
              <div style={{ paddingLeft: '30px' }}>
                <VesselScopeChips
                  vessels={qVessels}
                  vesselScope={d.vesselScope}
                  onChange={(scope) => updateDeductibleScope(d.id, scope)}
                />
                <AlternativeScopeChips
                  alternatives={piAlternatives}
                  currentAltId={d.alternativeId || null}
                  onChangeAltId={(altId) => updateDeductibleAltId(d.id, altId)}
                />
              </div>
            </div>
          ))}

          {/* Add custom amount deductible (not for FD&D) */}
          {!isFdd && (
            <div
              style={{ display: 'flex', gap: '6px', marginBottom: '14px', alignItems: 'flex-end' }}
            >
              <textarea
                value={newCustomDesc}
                onChange={(e) => {
                  setNewCustomDesc(e.target.value)
                  e.target.style.height = 'auto'
                  e.target.style.height = e.target.scrollHeight + 'px'
                }}
                placeholder="Add an amount deductible (wording; the amount is entered after adding)..."
                rows={1}
                style={{
                  flex: 1,
                  minHeight: '32px',
                  maxHeight: '200px',
                  resize: 'none',
                  fontSize: '0.8rem',
                  padding: '5px 8px',
                  borderRadius: '6px',
                  overflow: 'auto'
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    addCustomDeductible()
                  }
                }}
              />
              <button
                onClick={addCustomDeductible}
                className="btn-primary"
                style={{ padding: '5px 10px', fontSize: '0.75rem' }}
                title="Add custom deductible"
              >
                <Plus size={12} />
              </button>
            </div>
          )}

          {/* ═══ Divider ═══ */}
          <div style={{ borderTop: '2px solid var(--table-border)', margin: '18px 0 14px' }} />
        </>
      )}

      {/* Text-Based Deductibles */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '10px'
        }}
      >
        <h4 style={{ fontSize: '0.9rem' }}>{isFdd ? '' : 'Other deductibles (wording)'}</h4>
        {masterTextDeds.length > 0 && (
          <PickerDropdown
            placeholder="Add from settings..."
            fontSize="0.8rem"
            options={masterTextDeds.map((t) => ({
              value: t.id,
              label: t.title || t.text.slice(0, 60) + (t.text.length > 60 ? '...' : '')
            }))}
            onSelect={addTextFromMaster}
          />
        )}
      </div>
      {textDeds.map((td, i) => (
        <div
          key={td.id}
          {...textDedSort.rowProps(i)}
          style={{
            padding: '8px 12px',
            borderRadius: '6px',
            border: '1px solid var(--table-border)',
            marginBottom: '6px',
            ...altStyle(td.alternativeId)
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
            <span style={{ marginTop: '2px' }}>
              <DragHandle {...textDedSort.handleProps(i, `Move deductible wording ${i + 1}`)} />
            </span>
            {editingTextId === td.id ? (
              <>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <input
                    type="text"
                    value={editTextTitle}
                    onChange={(e) => setEditTextTitle(e.target.value)}
                    placeholder="Title"
                    style={{
                      fontSize: '0.82rem',
                      padding: '4px 8px',
                      borderRadius: '4px'
                    }}
                  />
                  <textarea
                    value={editTextContent}
                    onChange={(e) => setEditTextContent(e.target.value)}
                    placeholder="Text content"
                    style={{
                      minHeight: '50px',
                      resize: 'vertical',
                      fontSize: '0.82rem',
                      padding: '4px 8px',
                      borderRadius: '4px'
                    }}
                  />
                </div>
                <button
                  title="Save"
                  aria-label="Save"
                  onClick={async () => {
                    await window.api.updateQuotationTextDeductible(td.id, {
                      title: editTextTitle,
                      text: editTextContent
                    })
                    setEditingTextId(null)
                    await reload()
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--accent-primary)',
                    padding: '2px'
                  }}
                >
                  <Save size={12} />
                </button>
                <button
                  title="Cancel"
                  aria-label="Cancel"
                  onClick={() => setEditingTextId(null)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: '2px'
                  }}
                >
                  <X size={12} />
                </button>
              </>
            ) : (
              <>
                <div style={{ flex: 1 }}>
                  {td.title && (
                    <div style={{ fontSize: '0.83rem', fontWeight: 600 }}>{td.title}</div>
                  )}
                  {td.text && (
                    <div
                      style={{
                        fontSize: '0.8rem',
                        color: 'var(--text-secondary)',
                        whiteSpace: 'pre-wrap'
                      }}
                    >
                      {fillDeductibleText(
                        td.text,
                        withCurrency(td.fieldValues, quotation.premiumCurrency)
                      )}
                    </div>
                  )}
                  <DeductibleValueInputs
                    key={td.id + '|' + td.text}
                    text={td.text}
                    values={td.fieldValues}
                    onCommit={async (vals) => {
                      setTextDeds((prev) =>
                        prev.map((x) => (x.id === td.id ? { ...x, fieldValues: vals } : x))
                      )
                      await window.api.updateQuotationTextDeductible(td.id, { fieldValues: vals })
                    }}
                  />
                </div>
                <button
                  title="Edit the wording"
                  aria-label="Edit"
                  onClick={() => {
                    setEditingTextId(td.id)
                    setEditTextTitle(td.title || '')
                    setEditTextContent(td.text)
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: '2px'
                  }}
                >
                  <Pencil size={12} />
                </button>
                <button
                  title="Delete"
                  aria-label="Delete"
                  onClick={async () => {
                    if (!(await confirmDelete('deductible', td.title || td.text))) return
                    await window.api.deleteQuotationTextDeductible(td.id)
                    await reload()
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--danger)',
                    padding: '2px'
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </>
            )}
          </div>
          <div style={{ paddingLeft: '30px' }}>
            <VesselScopeChips
              vessels={qVessels}
              vesselScope={td.vesselScope}
              onChange={(scope) => updateTextDeductibleScope(td.id, scope)}
            />
            <AlternativeScopeChips
              alternatives={piAlternatives}
              currentAltId={td.alternativeId || null}
              onChangeAltId={(altId) => updateTextDeductibleAltId(td.id, altId)}
            />
          </div>
        </div>
      ))}
      <div className="field-label" style={{ margin: '10px 0 4px' }}>
        {isFdd ? 'Add a deductible' : 'Add other deductible wording'}
      </div>
      <div style={{ display: 'flex', gap: '6px', marginBottom: '14px', alignItems: 'flex-end' }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <input
            type="text"
            value={newTextTitle}
            onChange={(e) => setNewTextTitle(e.target.value)}
            placeholder="Title (optional, not printed)..."
            style={{
              fontSize: '0.8rem',
              padding: '5px 8px',
              borderRadius: '6px'
            }}
          />
          <textarea
            value={newTextDed}
            onChange={(e) => {
              setNewTextDed(e.target.value)
              e.target.style.height = 'auto'
              e.target.style.height = e.target.scrollHeight + 'px'
            }}
            placeholder="Wording of the deductible..."
            rows={1}
            style={{
              minHeight: '32px',
              maxHeight: '200px',
              resize: 'none',
              fontSize: '0.8rem',
              padding: '5px 8px',
              borderRadius: '6px',
              overflow: 'auto'
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleAddTextDed()
              }
            }}
          />
        </div>
        <button
          onClick={handleAddTextDed}
          className="btn-primary"
          style={{ padding: '5px 10px', fontSize: '0.75rem', alignSelf: 'flex-end' }}
          title="Add text deductible"
        >
          <Plus size={12} />
        </button>
      </div>
      <p style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', margin: '-8px 0 14px' }}>
        Values: write {'{percent}'}, {'{minimum}'}, {'{maximum}'} (or any {'{name}'}) in the text
        and fill them in below the deductible; {'{currency}'} is the quotation&apos;s currency.
      </p>

      {/* ═══ Additional Text (collapsible) ═══ */}
      <div style={{ marginBottom: '10px' }}>
        <button
          onClick={() => setShowAdditionalText(!showAdditionalText)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            padding: '4px 0',
            width: '100%',
            textAlign: 'left'
          }}
        >
          <ChevronDown
            size={14}
            style={{
              color: 'var(--text-secondary)',
              transform: showAdditionalText ? 'rotate(0deg)' : 'rotate(-90deg)',
              transition: 'transform 0.15s'
            }}
          />
          <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Additional Text & Standard Clauses
          </span>
        </button>
        {showAdditionalText && (
          <div style={{ paddingLeft: '20px', marginTop: '8px' }}>
            <label className="field-label" style={{ display: 'block', marginBottom: '4px' }}>
              Additional text (after deductibles)
            </label>
            <RichTextEditor
              value={
                quotation.sectionTextsOverride?.deductiblesAdditionalText ??
                getEffectiveText('deductiblesAdditionalText')
              }
              onChange={(val) => {
                setQ((p) => {
                  const override = {
                    ...(p.sectionTextsOverride || {}),
                    deductiblesAdditionalText: val
                  }
                  updateField('sectionTextsOverride', override)
                  return { ...p, sectionTextsOverride: override }
                })
              }}
              minHeight={60}
              showFontSize
              showAlignment
              showLineSpacing
            />

            <div
              style={{
                marginTop: '16px',
                padding: '14px 18px',
                borderRadius: '8px',
                border: '1px solid var(--table-border)'
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={quotation.deductibleAggregateEnabled}
                  onChange={(e) => {
                    setQ((p) => ({ ...p, deductibleAggregateEnabled: e.target.checked }))
                    updateField('deductibleAggregateEnabled', e.target.checked)
                  }}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                />
                <span style={{ fontWeight: 600 }}>Aggregate Clause</span>
              </label>
              {quotation.deductibleAggregateEnabled && (
                <textarea
                  defaultValue={
                    quotation.deductibleAggregateText ?? getEffectiveText('deductiblesAggregate')
                  }
                  onBlur={(e) => {
                    setQ((p) => ({ ...p, deductibleAggregateText: e.target.value }))
                    updateField('deductibleAggregateText', e.target.value)
                  }}
                  style={{
                    width: '100%',
                    marginTop: '8px',
                    marginLeft: '24px',
                    minHeight: '50px',
                    resize: 'vertical',
                    fontSize: '0.82rem',
                    padding: '6px 8px',
                    borderRadius: '4px'
                  }}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
