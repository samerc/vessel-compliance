import { useState, useEffect, useRef, useMemo } from 'react'
import { Plus, Trash2, Pencil, Upload, AlertTriangle } from 'lucide-react'
import { vesselTypeExclusions } from '../../../../shared/quotationDefaults'
import {
  Quotation,
  PIClause,
  PIExclusion,
  QuotationCustomExclusion,
  QuotationPIAlternative,
  QuotationVessel,
  Vessel
} from '../../../../shared/types'
import { useTheme } from '../../contexts/ThemeContext'
import VesselScopeChips from '../VesselScopeChips'
import { Modal, useDragSort, DragHandle, moveInArray } from '../ui'
import { AlternativeScopeChips, AlternativeMultiScopeChips, HiddenInSettingsBadge } from './shared'
import { confirmDelete, allLivestockCarriers } from './sharedUtils'
import { ok, isIpcError } from '../../utils/ipc'
import { inTypeScope } from '../../../../shared/quotationTypes'
import { masterData } from './masterDataCache'
import { isOffered } from '../../utils/settingsItems'

// A quotation_exclusions row (the IPC type omits alternativeId, which the adapter returns)
type ExclusionRow = Awaited<ReturnType<typeof window.api.getQuotationExclusions>>[number] & {
  alternativeId?: string | null
}

export default function ExclusionsTab({
  quotation,
  showSuccess,
  piAlternatives = []
}: {
  quotation: Quotation
  showSuccess: (m: string) => void
  showError: (m: string) => void
  piAlternatives?: QuotationPIAlternative[]
  selectedPIAltId?: string | null
}): React.JSX.Element {
  const [allExclusions, setAllExclusions] = useState<PIExclusion[]>([])
  const [selectedRows, setSelectedRows] = useState<ExclusionRow[]>([])
  // An exclusion is "selected" if it has ANY row (regardless of alternative). Its alternative scope
  // (All, or a subset like Alt 2 + Alt 3 — one row per alternative) is set via the multi-scope chips.
  const selectedIds = useMemo(() => {
    return new Set(selectedRows.filter((r) => r.piExclusionId).map((r) => r.piExclusionId))
  }, [selectedRows])
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [customExclusions, setCustomExclusions] = useState<QuotationCustomExclusion[]>([])
  const [newCustomText, setNewCustomText] = useState('')
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null)
  const [editCustomText, setEditCustomText] = useState('')
  const [showImportModal, setShowImportModal] = useState(false)
  const [importText, setImportText] = useState('')
  const [allClauses, setAllClauses] = useState<PIClause[]>([])
  const [selectedClauseIds, setSelectedClauseIds] = useState<Set<string>>(new Set())
  const [vesselTypes, setVesselTypes] = useState<
    { id: string; name: string; description?: string }[]
  >([])
  // The cover of a policy is what it is: nothing is filled in by itself when it is opened
  const autoApplied = useRef(!!quotation.policyCover)
  const { theme } = useTheme()
  const isLight = theme === 'light' || theme === 'aurora'

  // Latest showSuccess for the one-time load (the prop may change identity every render)
  const showSuccessRef = useRef(showSuccess)
  useEffect(() => {
    showSuccessRef.current = showSuccess
  })

  // Load once per quotation; auto-applies vessel-type exclusions on the first load
  useEffect(() => {
    const loadData = async (): Promise<void> => {
      const [all, qe, qv, ce, clauses, qClauses, vesselList, vTypes] = await Promise.all([
        masterData('piGetExclusions'),
        window.api.getQuotationExclusions(quotation.id),
        window.api.getQuotationVessels(quotation.id),
        window.api.getQuotationCustomExclusions(quotation.id),
        masterData('piGetClauses'),
        window.api.getQuotationClauses(quotation.id),
        window.api.getVessels(),
        masterData('getVesselTypes')
      ])
      setVesselTypes(Array.isArray(vTypes) ? vTypes : [])
      // Only the exclusions offered for this quotation type (P&I or FD&D)
      const safeAll = (Array.isArray(all) ? all : []).filter((e) =>
        inTypeScope(e.typeScope, quotation.quotationTypeCode)
      )
      setAllExclusions(safeAll)
      const safeQe = Array.isArray(qe) ? qe : []
      setSelectedRows(safeQe)
      const currentIds = new Set(
        safeQe.filter((e) => e.piExclusionId).map((e) => e.piExclusionId as string)
      )
      const safeQv = Array.isArray(qv) ? qv : []
      setQVessels(safeQv)
      setCustomExclusions(Array.isArray(ce) ? ce : [])
      setAllClauses(Array.isArray(clauses) ? clauses : [])
      const safeQClauses = Array.isArray(qClauses) ? qClauses : []
      setSelectedClauseIds(
        new Set(
          safeQClauses.map(
            (c: (typeof safeQClauses)[number] & { pi_clause_id?: string }) =>
              c.piClauseId || c.pi_clause_id || c.id
          )
        )
      )
      const safeVesselList = Array.isArray(vesselList) ? vesselList : []

      // Auto-apply vessel-type-based exclusions on first load
      if (!autoApplied.current && safeQv.length > 0) {
        autoApplied.current = true
        const vesselTypeNames = new Set<string>()
        for (const qvItem of safeQv) {
          const reg = qvItem.vesselId
            ? safeVesselList.find((v: Vessel) => v.id === qvItem.vesselId)
            : null
          const vtype = reg?.vesselType || qvItem.vesselType
          if (vtype) vesselTypeNames.add(vtype.toLowerCase())
        }
        if (vesselTypeNames.size > 0) {
          const vesselTypes = await masterData('getVesselTypes')
          // Exclusions hidden in settings are never auto-selected
          const matching = vesselTypeExclusions(
            safeAll,
            [...vesselTypeNames],
            Array.isArray(vesselTypes) ? vesselTypes : []
          )
          // Each one is offered once per quotation: one the user removed stays removed. A
          // quotation from before this was recorded and already holding exclusions counts its
          // matching ones as offered (its exclusions were set already)
          const fresh = await window.api.getQuotation(quotation.id).catch(() => null)
          const stored = fresh && !('error' in fresh) ? fresh.autoExclusionsOffered : null
          let offered: string[]
          try {
            offered = stored ? (JSON.parse(stored) as string[]) : []
          } catch {
            offered = []
          }
          const legacy = stored == null && safeQe.length > 0
          const toAutoSelect = legacy
            ? []
            : matching.filter((ex) => !currentIds.has(ex.id) && !offered.includes(ex.id))
          const nowOffered = [...new Set([...offered, ...matching.map((ex) => ex.id)])]
          if (stored == null || nowOffered.length !== offered.length)
            await window.api
              .updateQuotation(quotation.id, { autoExclusionsOffered: JSON.stringify(nowOffered) })
              .catch(() => {})
          if (toAutoSelect.length > 0) {
            for (const ex of toAutoSelect) {
              await window.api.addQuotationExclusion(quotation.id, ex.id, null)
            }
            const freshQe = await window.api.getQuotationExclusions(quotation.id)
            setSelectedRows(Array.isArray(freshQe) ? freshQe : [])
            showSuccessRef.current(
              `Auto-selected ${toAutoSelect.length} vessel-type exclusion${toAutoSelect.length > 1 ? 's' : ''}`
            )
          }
        }
      }
    }
    void loadData()
  }, [quotation.id, quotation.quotationTypeCode])

  // Check if any cargo clause is selected (only relevant for cargo quotations)
  const isCargo = quotation.quotationTypeCode?.toLowerCase() === 'c'
  // FD&D has no cargo clause to select: its cargo exclusions (stowage, glass...) are offered
  // unless every vessel is a livestock carrier (as P&I, where the cargo clauses are unticked)
  const fddLivestock =
    quotation.quotationTypeCode === 'F' && allLivestockCarriers(qVessels, vesselTypes)
  const hasCargoClause =
    isCargo ||
    (quotation.quotationTypeCode === 'F' && !fddLivestock) ||
    allClauses.some((c) => c.isCargoRelated && selectedClauseIds.has(c.id))
  // Cargo exclusions already ticked on a livestock FD&D quotation are removed once
  const livestockCleaned = useRef(!!quotation.policyCover)
  useEffect(() => {
    if (!fddLivestock || livestockCleaned.current || allExclusions.length === 0) return
    livestockCleaned.current = true
    const cargoIds = new Set(allExclusions.filter((e) => e.isCargoRelated).map((e) => e.id))
    const cargoRows = selectedRows.filter((r) => r.piExclusionId && cargoIds.has(r.piExclusionId))
    if (cargoRows.length === 0) return
    void (async () => {
      for (const r of cargoRows) await window.api.deleteQuotationExclusion(r.id)
      setSelectedRows((prev) => prev.filter((r) => !cargoRows.some((c) => c.id === r.id)))
      showSuccessRef.current('Cargo exclusions removed (livestock carrier)')
    })()
  }, [fddLivestock, allExclusions, selectedRows])

  // Filter: hide cargo-related exclusions from non-cargo quotations
  // and those hidden in settings unless already selected here
  const visibleExclusions = allExclusions.filter((e) => {
    if (!isOffered(e, selectedIds.has(e.id))) return false
    if (e.isCargoRelated && !isCargo && !hasCargoClause) return false
    return true
  })

  const toggle = async (id: string): Promise<void> => {
    // Single-scope model: selecting adds ONE shared row (scope defaults to All — user scopes to a
    // specific alternative via the chip); deselecting removes every row for this exclusion.
    const existing = selectedRows.filter((r) => r.piExclusionId === id)
    if (existing.length > 0) {
      for (const r of existing) await window.api.deleteQuotationExclusion(r.id)
    } else {
      await window.api.addQuotationExclusion(quotation.id, id, null)
    }
    const qe = await window.api.getQuotationExclusions(quotation.id)
    setSelectedRows(Array.isArray(qe) ? qe : [])
  }

  // Rows move by their handle. Single-scope model: the full selected list is reordered (no
  // per-alternative filtering)
  const excSort = useDragSort(selectedRows.length, (from, to) => {
    const newOrder = moveInArray(selectedRows, from, to)
    setSelectedRows(newOrder)
    void window.api.reorderQuotationExclusions(newOrder.map((r) => r.id))
  })
  const customSort = useDragSort(
    customExclusions.length,
    (from, to) => {
      const newOrder = moveInArray(customExclusions, from, to)
      setCustomExclusions(newOrder)
      void window.api.reorderQuotationCustomExclusions(newOrder.map((ce) => ce.id))
    },
    { disabled: (i) => customExclusions[i]?.id === editingCustomId }
  )

  const updateExclusionScope = async (id: string, scope: string[] | null): Promise<void> => {
    setSelectedRows((prev) => prev.map((e) => (e.id === id ? { ...e, vesselScope: scope } : e)))
    await window.api.updateQuotationItemVesselScope('quotation_exclusions', id, scope)
  }

  // Current alternative scope of a master exclusion: null = All alternatives; else the subset of
  // alternative IDs it is scoped to (one quotation_exclusions row per alternative).
  const exclusionAltSet = (piExclusionId: string): string[] | null => {
    const rows = selectedRows.filter((r) => r.piExclusionId === piExclusionId)
    if (rows.some((r) => !r.alternativeId)) return null // any shared row → applies to All
    return rows.map((r) => r.alternativeId as string)
  }

  // Sync the exclusion's rows to the chosen scope: null = single shared row (All); array = one row
  // per alternative in the subset. Reuses existing rows where possible (preserves vessel scope/order).
  const setExclusionAltSet = async (
    piExclusionId: string,
    target: string[] | null
  ): Promise<void> => {
    const rows = selectedRows.filter((r) => r.piExclusionId === piExclusionId)
    const allIds = piAlternatives.map((a) => a.id)
    const wantAll = target === null || target.length === 0 || target.length === allIds.length
    if (wantAll) {
      const keep = rows.find((r) => !r.alternativeId) || rows[0]
      for (const r of rows) if (r.id !== keep?.id) await window.api.deleteQuotationExclusion(r.id)
      if (keep && keep.alternativeId)
        ok(await window.api.updateQuotationItemAlternativeId('quotation_exclusions', keep.id, null))
      if (!keep) await window.api.addQuotationExclusion(quotation.id, piExclusionId, null)
    } else {
      const want = new Set(target)
      for (const r of rows) {
        if (!r.alternativeId || !want.has(r.alternativeId))
          await window.api.deleteQuotationExclusion(r.id)
      }
      const have = new Set(
        rows.filter((r) => r.alternativeId && want.has(r.alternativeId)).map((r) => r.alternativeId)
      )
      for (const altId of target)
        if (!have.has(altId))
          await window.api.addQuotationExclusion(quotation.id, piExclusionId, altId)
    }
    const qe = await window.api.getQuotationExclusions(quotation.id)
    setSelectedRows(Array.isArray(qe) ? qe : [])
  }

  const updateCustomExclusionAltId = async (id: string, altId: string | null): Promise<void> => {
    ok(await window.api.updateQuotationItemAlternativeId('quotation_custom_exclusions', id, altId))
    setCustomExclusions((prev) =>
      prev.map((ce) => (ce.id === id ? { ...ce, alternativeId: altId } : ce))
    )
  }

  // Custom exclusion handlers
  const addCustom = async (): Promise<void> => {
    if (!newCustomText.trim()) return
    // Single-scope model: new custom exclusions default to All (shared); scope via the chip below.
    const result = await window.api.addQuotationCustomExclusion({
      quotationId: quotation.id,
      text: newCustomText.trim(),
      order: customExclusions.length
    })
    if (result && !isIpcError(result)) {
      setCustomExclusions((prev) => [...prev, result])
      setNewCustomText('')
      showSuccess('Custom exclusion added')
    }
  }

  const saveCustomEdit = async (id: string): Promise<void> => {
    await window.api.updateQuotationCustomExclusion(id, { text: editCustomText })
    setEditingCustomId(null)
    setCustomExclusions((prev) =>
      prev.map((ce) => (ce.id === id ? { ...ce, text: editCustomText } : ce))
    )
    showSuccess('Updated')
  }

  const deleteCustom = async (id: string): Promise<void> => {
    if (!(await confirmDelete('exclusion', customExclusions.find((x) => x.id === id)?.text))) return
    await window.api.deleteQuotationCustomExclusion(id)
    setCustomExclusions((prev) => prev.filter((ce) => ce.id !== id))
    showSuccess('Deleted')
  }

  const updateCustomScope = async (id: string, scope: string[] | null): Promise<void> => {
    setCustomExclusions((prev) =>
      prev.map((ce) => (ce.id === id ? { ...ce, vesselScope: scope } : ce))
    )
    await window.api.updateQuotationItemVesselScope('quotation_custom_exclusions', id, scope)
  }

  const handleImport = async (): Promise<void> => {
    const lines = importText
      .split('\n')
      .map((l) => l.replace(/^[\s•\-*\u2022\u2023\u25E6\u2043\u2219\d.)+]+/, '').trim())
      .filter((l) => l.length > 0)
    if (lines.length === 0) return
    for (let i = 0; i < lines.length; i++) {
      ok(
        await window.api.addQuotationCustomExclusion({
          quotationId: quotation.id,
          text: lines[i],
          order: customExclusions.length + i
        })
      )
    }
    showSuccess(`Imported ${lines.length} custom exclusions`)
    setImportText('')
    setShowImportModal(false)
    const ce = await window.api.getQuotationCustomExclusions(quotation.id)
    setCustomExclusions(Array.isArray(ce) ? ce : [])
  }

  const customTextareaRef = useRef<HTMLTextAreaElement>(null)
  const handleCustomTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    setNewCustomText(e.target.value)
    if (customTextareaRef.current) {
      customTextareaRef.current.style.height = 'auto'
      customTextareaRef.current.style.height =
        Math.min(customTextareaRef.current.scrollHeight, 200) + 'px'
    }
  }

  // Count hidden cargo exclusions
  const hiddenCargoCount = allExclusions.filter(
    (e) => e.isCargoRelated && !hasCargoClause && isOffered(e, selectedIds.has(e.id))
  ).length

  return (
    <div>
      <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>Exclusions</h3>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0 0 12px' }}>
        Select exclusions for this quotation.
        {piAlternatives.length >= 2
          ? ' Each exclusion applies to all alternatives by default — use the scope chips to apply one to a specific alternative only.'
          : ''}
      </p>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        <button
          className="btn-secondary"
          style={{ padding: '4px 12px', fontSize: '0.78rem' }}
          onClick={async () => {
            for (const e of visibleExclusions) {
              if (!selectedIds.has(e.id))
                await window.api.addQuotationExclusion(quotation.id, e.id, null)
            }
            const qe = await window.api.getQuotationExclusions(quotation.id)
            setSelectedRows(Array.isArray(qe) ? qe : [])
          }}
        >
          Select All
        </button>
        <button
          className="btn-secondary"
          style={{ padding: '4px 12px', fontSize: '0.78rem' }}
          onClick={async () => {
            for (const r of selectedRows) await window.api.deleteQuotationExclusion(r.id)
            const qe = await window.api.getQuotationExclusions(quotation.id)
            setSelectedRows(Array.isArray(qe) ? qe : [])
          }}
        >
          Deselect All
        </button>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', alignSelf: 'center' }}>
          {selectedIds.size} of {visibleExclusions.length} selected
        </span>
      </div>

      {hiddenCargoCount > 0 && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: '6px',
            background: 'rgba(255, 180, 0, 0.08)',
            border: '1px solid rgba(255, 180, 0, 0.3)',
            marginBottom: '12px',
            fontSize: '0.82rem',
            color: 'var(--warning)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <AlertTriangle size={14} />
          {hiddenCargoCount} cargo-related exclusion{hiddenCargoCount > 1 ? 's' : ''} hidden (no
          cargo clauses selected in Conditions)
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {visibleExclusions.map((e) => {
          const row = selectedRows.find((r) => r.piExclusionId === e.id)
          return (
            <div
              key={e.id}
              style={{
                padding: '8px 12px',
                borderRadius: '6px',
                border: '1px solid var(--table-border)',
                background: selectedIds.has(e.id)
                  ? 'rgba(var(--accent-primary-rgb), 0.05)'
                  : 'transparent'
              }}
            >
              <label
                style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(e.id)}
                  onChange={() => toggle(e.id)}
                  style={{
                    width: '16px',
                    height: '16px',
                    accentColor: 'var(--accent-primary)',
                    marginTop: '2px'
                  }}
                />
                <div style={{ flex: 1 }}>
                  <span style={{ fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>{e.text}</span>
                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '3px' }}>
                    <HiddenInSettingsBadge item={e} />
                    {e.isCargoRelated && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          background: 'rgba(255, 180, 0, 0.15)',
                          color: '#ffb400'
                        }}
                      >
                        Cargo
                      </span>
                    )}
                    {(e.vesselTypeIds || []).map((vtId) => {
                      const vt = vesselTypes.find((t) => t.id === vtId)
                      return vt ? (
                        <span
                          key={vtId}
                          style={{
                            fontSize: '0.7rem',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            background: 'rgba(160, 100, 255, 0.12)',
                            color: '#a064ff'
                          }}
                        >
                          {vt.name}
                        </span>
                      ) : null
                    })}
                  </div>
                </div>
              </label>
              {row && (
                <div style={{ paddingLeft: '30px' }}>
                  {qVessels.length > 1 && (
                    <VesselScopeChips
                      vessels={qVessels}
                      vesselScope={row.vesselScope}
                      onChange={(scope) => updateExclusionScope(row.id, scope)}
                    />
                  )}
                  <AlternativeMultiScopeChips
                    alternatives={piAlternatives}
                    selectedAltIds={exclusionAltSet(e.id)}
                    onChange={(altIds) => setExclusionAltSet(e.id, altIds)}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
      {visibleExclusions.length === 0 && allExclusions.length === 0 && (
        <p style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
          No exclusions defined. Add them in Settings.
        </p>
      )}

      {/* Selected Exclusion Order */}
      {(() => {
        const orderedSelected = selectedRows
        if (orderedSelected.length < 2) return null
        return (
          <div
            style={{
              marginTop: '16px',
              borderTop: '1px solid var(--table-border)',
              paddingTop: '12px'
            }}
          >
            <h4 style={{ fontSize: '0.9rem', margin: '0 0 8px', color: 'var(--text-secondary)' }}>
              Selected Exclusion Order
            </h4>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.78rem', margin: '0 0 8px' }}>
              Reorder exclusions as they will appear in the export.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {orderedSelected.map((row, i: number) => {
                const excl = row.piExclusionId
                  ? allExclusions.find((e) => e.id === row.piExclusionId)
                  : null
                const text = row.customText || excl?.text || '(unknown)'
                const shortText = text.length > 80 ? text.slice(0, 80) + '...' : text
                return (
                  <div
                    key={row.id}
                    {...excSort.rowProps(i)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 8px',
                      borderRadius: '5px',
                      background: isLight ? '#f0f2f8' : 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--table-border)',
                      fontSize: '0.8rem'
                    }}
                  >
                    <DragHandle {...excSort.handleProps(i, `Move exclusion ${i + 1}`)} />
                    <span
                      style={{
                        color: 'var(--text-secondary)',
                        fontSize: '0.7rem',
                        width: '20px',
                        textAlign: 'center',
                        flexShrink: 0
                      }}
                    >
                      {i + 1}
                    </span>
                    <span
                      style={{
                        flex: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {shortText}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* Custom Exclusions Section */}
      <div
        style={{
          marginTop: '24px',
          borderTop: '1px solid var(--table-border)',
          paddingTop: '16px'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px'
          }}
        >
          <h4 style={{ fontSize: '0.95rem', margin: 0 }}>Custom Exclusions</h4>
          <button
            onClick={() => setShowImportModal(true)}
            className="btn-secondary"
            style={{
              fontSize: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px'
            }}
          >
            <Upload size={13} /> Import
          </button>
        </div>

        {customExclusions.map((ce, i) => (
          <div
            key={ce.id}
            {...customSort.rowProps(i)}
            style={{
              padding: '8px 12px',
              borderRadius: '6px',
              border: '1px solid var(--table-border)',
              marginBottom: '6px',
              background: 'rgba(var(--accent-primary-rgb), 0.03)'
            }}
          >
            {editingCustomId === ce.id ? (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                <textarea
                  value={editCustomText}
                  onChange={(e) => setEditCustomText(e.target.value)}
                  style={{ flex: 1, minHeight: '40px', resize: 'none' }}
                />
                <button
                  onClick={() => saveCustomEdit(ce.id)}
                  className="btn-primary"
                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                >
                  Save
                </button>
                <button
                  onClick={() => setEditingCustomId(null)}
                  className="btn-secondary"
                  style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                <span style={{ marginTop: '2px' }}>
                  <DragHandle {...customSort.handleProps(i, `Move custom exclusion ${i + 1}`)} />
                </span>
                <span style={{ flex: 1, fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>
                  {ce.text}
                </span>
                <div style={{ display: 'flex', gap: '2px', alignItems: 'center', flexShrink: 0 }}>
                  <button
                    title="Edit"
                    aria-label="Edit"
                    onClick={() => {
                      setEditingCustomId(ce.id)
                      setEditCustomText(ce.text)
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '2px',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    title="Delete"
                    aria-label="Delete"
                    onClick={() => deleteCustom(ce.id)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '2px',
                      color: 'var(--danger)'
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            )}
            {editingCustomId !== ce.id && (
              <div style={{ marginTop: '4px' }}>
                {qVessels.length > 1 && (
                  <VesselScopeChips
                    vessels={qVessels}
                    vesselScope={ce.vesselScope}
                    onChange={(scope) => updateCustomScope(ce.id, scope)}
                  />
                )}
                <AlternativeScopeChips
                  alternatives={piAlternatives}
                  currentAltId={ce.alternativeId || null}
                  onChangeAltId={(altId) => updateCustomExclusionAltId(ce.id, altId)}
                />
              </div>
            )}
          </div>
        ))}

        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', marginTop: '8px' }}>
          <textarea
            ref={customTextareaRef}
            value={newCustomText}
            onChange={handleCustomTextChange}
            placeholder="Add custom exclusion..."
            style={{
              flex: 1,
              minHeight: '36px',
              maxHeight: '200px',
              resize: 'none',
              fontSize: '0.85rem'
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                addCustom()
              }
            }}
          />
          <button
            onClick={addCustom}
            disabled={!newCustomText.trim()}
            title={!newCustomText.trim() ? 'Type the text first' : undefined}
            className="btn-primary"
            style={{
              padding: '6px 12px',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </div>

      {/* Import Modal */}
      {showImportModal && (
        <Modal
          title="Import Custom Exclusions"
          icon={<Upload size={18} />}
          onClose={() => setShowImportModal(false)}
          width={500}
          closeOnOverlay={false}
          footer={
            <>
              <button onClick={() => setShowImportModal(false)} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={handleImport}
                className="btn-primary"
                disabled={!importText.trim()}
                title={!importText.trim() ? 'Paste the text first' : undefined}
              >
                Import
              </button>
            </>
          }
        >
          <div>
            <p
              style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '12px' }}
            >
              Paste exclusions (one per line). Bullets, dashes, and numbering will be stripped.
            </p>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste exclusions here..."
              style={{
                width: '100%',
                minHeight: '200px',
                resize: 'vertical',
                marginBottom: '12px'
              }}
            />
            {importText.trim() && (
              <p
                style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '8px' }}
              >
                {
                  importText
                    .split('\n')
                    .map((l) =>
                      l.replace(/^[\s•\-*\u2022\u2023\u25E6\u2043\u2219\d.)+]+/, '').trim()
                    )
                    .filter((l) => l.length > 0).length
                }{' '}
                exclusion(s) detected
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
