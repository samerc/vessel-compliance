import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Trash2 } from 'lucide-react'
import {
  Quotation,
  PIClause,
  PIClauseSet,
  PIAdditionalClause,
  PIAdditionalClauseSet,
  PIWarranty,
  PIExclusion,
  QuotationPIAlternative,
  QuotationVessel
} from '../../../../shared/types'
import VesselScopeChips from '../VesselScopeChips'
import { AlternativeScopeChips, HiddenInSettingsBadge } from './shared'
import { ok } from '../../utils/ipc'
import { inTypeScope } from '../../../../shared/quotationTypes'
import { masterData } from './masterDataCache'
import { isHiddenItem, offeredItems, withoutHiddenIds } from '../../utils/settingsItems'

type QuotationAdditionalClauseRow = Awaited<
  ReturnType<typeof window.api.getQuotationAdditionalClauses>
>[number] & {
  // returned by the adapter but missing from the preload type
  alternativeId?: string | null
}

/** IPC results that may be a legacy { error: true, message } value. */
interface IpcResultLike {
  error?: unknown
}

export default function ConditionsTab({
  quotation,
  showSuccess,
  showError,
  piAlternatives = [],
  selectedPIAltId = null
}: {
  quotation: Quotation
  showSuccess: (m: string) => void
  showError: (m: string) => void
  piAlternatives?: QuotationPIAlternative[]
  selectedPIAltId?: string | null
}): React.JSX.Element {
  const [subTab, setSubTab] = useState<'clauses' | 'additional'>('clauses')
  const [allClauses, setAllClauses] = useState<PIClause[]>([])
  const [clauseSets, setClauseSets] = useState<PIClauseSet[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [clauseRows, setClauseRows] = useState<
    { id: string; piClauseId: string; alternativeId: string | null }[]
  >([])
  const [clauseVesselScopes, setClauseVesselScopes] = useState<Record<string, string[] | null>>({})
  const [clauseAltIds, setClauseAltIds] = useState<Record<string, string | null>>({})
  const [descOverrides, setDescOverrides] = useState<Record<string, string>>({})
  const [additionalClauses, setAdditionalClauses] = useState<QuotationAdditionalClauseRow[]>([])
  const [allAdditional, setAllAdditional] = useState<PIAdditionalClause[]>([])
  const [additionalClauseSets, setAdditionalClauseSets] = useState<PIAdditionalClauseSet[]>([])
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  // The cover of a policy is what it is: nothing is filled in by itself when it is opened
  const additionalDefaultsApplied = useRef(!!quotation.policyCover)
  const clauseDefaultsApplied = useRef(!!quotation.policyCover)
  // One preset at a time: two at once saved the clauses they share twice
  const applyingRef = useRef(false)
  const [applying, setApplying] = useState(false)

  type ClauseRow = Awaited<ReturnType<typeof window.api.getQuotationClauses>>[number]
  const applyClauseRows = (rows: ClauseRow[]): void => {
    setSelectedIds(new Set(rows.map((r) => r.piClauseId)))
    setClauseRows(
      rows.map((r) => ({
        id: r.id,
        piClauseId: r.piClauseId,
        alternativeId: r.alternativeId || null
      }))
    )
    setClauseVesselScopes(
      rows.reduce((m: Record<string, string[] | null>, r) => {
        if (r.vesselScope) m[r.piClauseId] = r.vesselScope
        return m
      }, {})
    )
    setClauseAltIds(
      rows.reduce((m: Record<string, string | null>, r) => {
        m[r.piClauseId] = r.alternativeId || null
        return m
      }, {})
    )
  }

  // After an edit: re-read only this quotation's rows (the settings lists do not change)
  const reloadClauses = async (): Promise<void> => {
    const [selected, overrides] = await Promise.all([
      window.api.getQuotationClauses(quotation.id),
      window.api.getQuotationClauseOverrides(quotation.id)
    ])
    applyClauseRows(Array.isArray(selected) ? selected : [])
    setDescOverrides(overrides && !(overrides as IpcResultLike).error ? overrides : {})
  }
  const reloadAdditional = async (): Promise<void> => {
    const addClauses = await window.api.getQuotationAdditionalClauses(quotation.id)
    setAdditionalClauses(Array.isArray(addClauses) ? addClauses : [])
  }

  const loadData = useCallback(async (): Promise<void> => {
    const [clauses, sets, selected, overrides, addClauses, allAdd, addSets, qv] = await Promise.all(
      [
        masterData('piGetClauses'),
        masterData('piGetClauseSets'),
        window.api.getQuotationClauses(quotation.id),
        window.api.getQuotationClauseOverrides(quotation.id),
        window.api.getQuotationAdditionalClauses(quotation.id),
        masterData('piGetAdditionalClauses'),
        masterData('piGetAdditionalClauseSets'),
        window.api.getQuotationVessels(quotation.id)
      ]
    )
    // Only the items offered for this quotation type (P&I or FD&D)
    const typeCode = quotation.quotationTypeCode
    const scopedClauses = (Array.isArray(clauses) ? clauses : []).filter((c) =>
      inTypeScope(c.typeScope, typeCode)
    )
    setAllClauses(scopedClauses)
    setClauseSets(Array.isArray(sets) ? sets : [])
    const safeSelected = Array.isArray(selected) ? selected : []
    setSelectedIds(new Set(safeSelected.map((r) => r.piClauseId)))
    setClauseRows(
      safeSelected.map((r) => ({
        id: r.id,
        piClauseId: r.piClauseId,
        alternativeId: r.alternativeId || null
      }))
    )
    setClauseVesselScopes(
      safeSelected.reduce((m: Record<string, string[] | null>, r) => {
        if (r.vesselScope) m[r.piClauseId] = r.vesselScope
        return m
      }, {})
    )
    setClauseAltIds(
      safeSelected.reduce((m: Record<string, string | null>, r) => {
        m[r.piClauseId] = r.alternativeId || null
        return m
      }, {})
    )
    setDescOverrides(overrides && !(overrides as IpcResultLike).error ? overrides : {})
    const safeAddCl = Array.isArray(addClauses) ? addClauses : []
    setAdditionalClauses(safeAddCl)
    const safeAllAdd = (Array.isArray(allAdd) ? allAdd : []).filter((c) =>
      inTypeScope(c.typeScope, typeCode)
    )
    setAllAdditional(safeAllAdd)
    setAdditionalClauseSets(Array.isArray(addSets) ? addSets : [])
    setQVessels(Array.isArray(qv) ? qv : [])

    // Auto-select all active clauses on first load if none are selected (never hidden ones)
    const safeClauses = scopedClauses.filter((c) => !isHiddenItem(c))
    // FD&D starts with no conditions selected (custom ones are picked by hand)
    if (
      !clauseDefaultsApplied.current &&
      typeCode !== 'F' &&
      safeSelected.length === 0 &&
      safeClauses.length > 0
    ) {
      clauseDefaultsApplied.current = true
      const allClauseIds = safeClauses.map((c: PIClause) => c.id)
      try {
        await window.api.setQuotationClauses(quotation.id, allClauseIds, {})
        const freshSelected = await window.api.getQuotationClauses(quotation.id)
        const safeFresh = Array.isArray(freshSelected) ? freshSelected : []
        setSelectedIds(new Set(safeFresh.map((r) => r.piClauseId)))
        setClauseRows(
          safeFresh.map((r) => ({
            id: r.id,
            piClauseId: r.piClauseId,
            alternativeId: r.alternativeId || null
          }))
        )
      } catch {
        // Silently fail — user can manually select
      }
    } else {
      clauseDefaultsApplied.current = true
    }

    // Auto-add default additional clauses on first load if none exist
    if (!additionalDefaultsApplied.current && safeAddCl.length === 0 && safeAllAdd.length > 0) {
      additionalDefaultsApplied.current = true
      // Collect clause IDs from default sets + individually default-selected clauses
      const defaultSetClauseIds = new Set<string>()
      const safeAddSets = Array.isArray(addSets) ? addSets : []
      // Hidden clauses are never auto-added
      const offeredAdd = safeAllAdd.filter((c) => !isHiddenItem(c))
      for (const s of safeAddSets) {
        if (s.defaultSelected && s.clauseIds) {
          for (const cid of s.clauseIds) defaultSetClauseIds.add(cid)
        }
      }
      const defaults = offeredAdd.filter((c) => c.defaultSelected || defaultSetClauseIds.has(c.id))
      // Deduplicate (set clauses first, then individually selected)
      const seen = new Set<string>()
      const ordered: typeof defaults = []
      // Add set clauses in set order first
      for (const s of safeAddSets) {
        if (s.defaultSelected && s.clauseIds) {
          for (const cid of s.clauseIds) {
            if (!seen.has(cid)) {
              seen.add(cid)
              const c = offeredAdd.find((x) => x.id === cid)
              if (c) ordered.push(c)
            }
          }
        }
      }
      // Then individually default-selected clauses not in any set
      for (const c of defaults) {
        if (!seen.has(c.id)) {
          seen.add(c.id)
          ordered.push(c)
        }
      }
      for (let i = 0; i < ordered.length; i++) {
        await window.api.addQuotationAdditionalClause({
          quotationId: quotation.id,
          piAdditionalClauseId: ordered[i].id,
          order: i
        })
      }
      if (ordered.length > 0) {
        const freshAdd = await window.api.getQuotationAdditionalClauses(quotation.id)
        setAdditionalClauses(Array.isArray(freshAdd) ? freshAdd : [])
      }
    } else {
      additionalDefaultsApplied.current = true
    }
  }, [quotation.id, quotation.quotationTypeCode])
  useEffect(() => {
    const run = async (): Promise<void> => {
      await loadData()
    }
    void run()
  }, [loadData])

  const toggleClause = async (clauseId: string): Promise<void> => {
    const hasPIAlts = piAlternatives.length >= 2
    const altId = hasPIAlts ? selectedPIAltId : null

    if (hasPIAlts && altId) {
      // Per-alternative toggle: add/remove clause row for this specific alternative
      const existingRow = clauseRows.find(
        (r) => r.piClauseId === clauseId && r.alternativeId === altId
      )
      try {
        if (existingRow) {
          await window.api.deleteQuotationClause(quotation.id, clauseId, altId)
          setClauseRows((prev) =>
            prev.filter((r) => !(r.piClauseId === clauseId && r.alternativeId === altId))
          )
        } else {
          const result = await window.api.addQuotationClause(quotation.id, clauseId, altId)
          if (result && !(result as IpcResultLike).error) {
            setClauseRows((prev) => [
              ...prev,
              { id: result.id, piClauseId: clauseId, alternativeId: altId }
            ])
          }
        }
        // Refresh selectedIds from all rows
        const fresh = await window.api.getQuotationClauses(quotation.id)
        const safeFresh = Array.isArray(fresh) ? fresh : []
        setSelectedIds(new Set(safeFresh.map((r) => r.piClauseId)))
        setClauseRows(
          safeFresh.map((r) => ({
            id: r.id,
            piClauseId: r.piClauseId,
            alternativeId: r.alternativeId || null
          }))
        )
        setClauseAltIds(
          safeFresh.reduce((m: Record<string, string | null>, r) => {
            m[r.piClauseId] = r.alternativeId || null
            return m
          }, {})
        )
      } catch (err) {
        showError((err instanceof Error && err.message) || 'Failed')
      }
    } else {
      // Original bulk toggle (no alternatives or viewing "All")
      const newSet = new Set(selectedIds)
      const isDeselecting = newSet.has(clauseId)
      if (isDeselecting) newSet.delete(clauseId)
      else newSet.add(clauseId)
      setSelectedIds(newSet)
      try {
        await window.api.setQuotationClauses(quotation.id, Array.from(newSet), descOverrides)
        // When deselecting a cargo-related clause, auto-deselect cargo warranties
        const clause = allClauses.find((c) => c.id === clauseId)
        if (isDeselecting && clause?.isCargoRelated) {
          const remainingCargoClauseSelected = allClauses.some(
            (c) => c.isCargoRelated && c.id !== clauseId && newSet.has(c.id)
          )
          if (!remainingCargoClauseSelected) {
            const [allWarranties, currentWarrantyRows, allExclusions, currentExclusionRows] =
              await Promise.all([
                masterData('piGetWarranties'),
                window.api.getQuotationWarranties(quotation.id),
                masterData('piGetExclusions'),
                window.api.getQuotationExclusions(quotation.id)
              ])
            const currentWarrantyIds = (
              Array.isArray(currentWarrantyRows) ? currentWarrantyRows : []
            ).map((r) => r.piWarrantyId)
            const cargoWarrantyIds = new Set(
              allWarranties.filter((w: PIWarranty) => w.isCargoRelated).map((w: PIWarranty) => w.id)
            )
            const filteredWarranties = currentWarrantyIds.filter(
              (id: string) => !cargoWarrantyIds.has(id)
            )
            if (filteredWarranties.length < currentWarrantyIds.length) {
              await window.api.setQuotationWarranties(quotation.id, filteredWarranties)
              showSuccess('Cargo warranties auto-removed (no cargo clauses selected)')
            }
            const safeExRows = Array.isArray(currentExclusionRows) ? currentExclusionRows : []
            const cargoExclusionIds = new Set(
              (Array.isArray(allExclusions) ? allExclusions : [])
                .filter((ex: PIExclusion) => ex.isCargoRelated)
                .map((ex: PIExclusion) => ex.id)
            )
            const filteredExclusions = safeExRows.filter(
              (r) => !r.piExclusionId || !cargoExclusionIds.has(r.piExclusionId)
            )
            if (filteredExclusions.length < safeExRows.length) {
              await window.api.setQuotationExclusions(
                quotation.id,
                filteredExclusions.map((r) => ({
                  piExclusionId: r.piExclusionId,
                  customText: r.customText
                }))
              )
              showSuccess('Cargo exclusions auto-removed (no cargo clauses selected)')
            }
          }
        }
      } catch (err) {
        showError((err instanceof Error && err.message) || 'Failed to save clause selection')
      }
    }
  }

  const applySet = async (setId: string): Promise<void> => {
    if (applyingRef.current) return
    applyingRef.current = true
    setApplying(true)
    try {
      await applyPreset(setId)
    } finally {
      applyingRef.current = false
      setApplying(false)
    }
  }

  const applyPreset = async (setId: string): Promise<void> => {
    const found = clauseSets.find((s) => s.id === setId)
    if (!found?.clauseIds) return
    // A preset never adds clauses hidden in settings
    const cs = { ...found, clauseIds: withoutHiddenIds(found.clauseIds, allClauses) }
    const hasPIAlts = piAlternatives.length >= 2
    const altId = hasPIAlts ? selectedPIAltId : null
    // The preset's own wording; else the text typed here by hand. A wording that came with
    // another preset goes when this one is applied
    const wording: Record<string, string> = {}
    for (const cid of cs.clauseIds) {
      const now = descOverrides[altId ? `${cid}::${altId}` : cid]
      const fromPreset = clauseSets.some((s) => s.descriptionOverrides?.[cid] === now)
      const text = cs.descriptionOverrides?.[cid] || (fromPreset ? '' : now)
      if (text) wording[cid] = text
    }

    if (hasPIAlts && altId) {
      // Per-alternative: remove existing clauses for this alt, then add new set
      const existingForAlt = clauseRows.filter((r) => r.alternativeId === altId)
      for (const row of existingForAlt) {
        ok(await window.api.deleteQuotationClause(quotation.id, row.piClauseId, altId))
      }
      for (const cid of cs.clauseIds) {
        ok(await window.api.addQuotationClause(quotation.id, cid, altId))
      }
      // Apply description overrides scoped to this alternative
      for (const [cid, desc] of Object.entries(wording))
        await window.api.updateQuotationClauseOverride(quotation.id, cid, desc, altId)
      showSuccess(
        `Applied "${cs.name}" to ${piAlternatives.find((a) => a.id === altId)?.label || 'alternative'}`
      )
    } else {
      // Bulk set (no alternatives or viewing "All")
      setDescOverrides(wording)
      await window.api.setQuotationClauses(quotation.id, cs.clauseIds, wording)
      showSuccess(`Applied "${cs.name}" clause set`)
    }
    await reloadClauses()
  }

  // Resolve override key: clauseId::altId for alt-specific, clauseId for shared
  const overrideKey = (clauseId: string): string => {
    if (piAlternatives.length < 2 || !selectedPIAltId) return clauseId
    return `${clauseId}::${selectedPIAltId}`
  }
  const getOverride = (clauseId: string): string => {
    if (piAlternatives.length >= 2 && selectedPIAltId)
      return descOverrides[`${clauseId}::${selectedPIAltId}`]
    return descOverrides[clauseId]
  }

  const updateDescOverride = async (clauseId: string, desc: string): Promise<void> => {
    const clause = allClauses.find((c) => c.id === clauseId)
    const override = desc === (clause?.description || '') ? null : desc
    const key = overrideKey(clauseId)
    if (override) {
      setDescOverrides((prev) => ({ ...prev, [key]: override }))
    } else {
      setDescOverrides((prev) => {
        const n = { ...prev }
        delete n[key]
        return n
      })
    }
    await window.api.updateQuotationClauseOverride(
      quotation.id,
      clauseId,
      override,
      piAlternatives.length >= 2 ? selectedPIAltId : undefined
    )
  }

  const updateClauseScope = async (piClauseId: string, scope: string[] | null): Promise<void> => {
    setClauseVesselScopes((prev) => ({ ...prev, [piClauseId]: scope }))
    await window.api.updateQuotationClauseVesselScope(quotation.id, piClauseId, scope)
  }

  const updateClauseAltId = async (clauseId: string, altId: string | null): Promise<void> => {
    // Find the row id for this clause
    const selected = await window.api.getQuotationClauses(quotation.id)
    const row = (Array.isArray(selected) ? selected : []).find((r) => r.piClauseId === clauseId)
    if (row) {
      ok(await window.api.updateQuotationItemAlternativeId('quotation_clauses', row.id, altId))
      setClauseAltIds((prev) => ({ ...prev, [clauseId]: altId }))
    }
  }

  // For per-alternative view: determine which clauses are checked for the viewed alternative
  const isClauseCheckedForAlt = (clauseId: string): boolean => {
    if (!selectedPIAltId || piAlternatives.length < 2) return selectedIds.has(clauseId)
    // Checked if there's a row for this alt specifically, OR a shared row (null)
    return clauseRows.some(
      (r) => r.piClauseId === clauseId && (r.alternativeId === selectedPIAltId || !r.alternativeId)
    )
  }

  const updateAdditionalClauseScope = async (id: string, scope: string[] | null): Promise<void> => {
    setAdditionalClauses((prev) =>
      prev.map((c) => (c.id === id ? { ...c, vesselScope: scope } : c))
    )
    await window.api.updateQuotationItemVesselScope('quotation_additional_clauses', id, scope)
  }

  const updateAdditionalClauseAltId = async (id: string, altId: string | null): Promise<void> => {
    try {
      ok(
        await window.api.updateQuotationItemAlternativeId('quotation_additional_clauses', id, altId)
      )
      setAdditionalClauses((prev) =>
        prev.map((c) => (c.id === id ? { ...c, alternativeId: altId } : c))
      )
    } catch {
      /* ignore */
    }
  }

  const addAdditionalClause = async (clauseId: string): Promise<void> => {
    const clause = allAdditional.find((c) => c.id === clauseId)
    if (!clause) return
    await window.api.addQuotationAdditionalClause({
      quotationId: quotation.id,
      piAdditionalClauseId: clauseId,
      order: additionalClauses.length
    })
    showSuccess('Additional clause added')
    await reloadAdditional()
  }

  const applyAdditionalSet = async (setId: string): Promise<void> => {
    const set = additionalClauseSets.find((s) => s.id === setId)
    if (!set?.clauseIds) return
    const alreadyIds = new Set(additionalClauses.map((ac) => ac.piAdditionalClauseId))
    const toAdd = withoutHiddenIds(set.clauseIds, allAdditional).filter((id) => !alreadyIds.has(id))
    for (let i = 0; i < toAdd.length; i++) {
      await window.api.addQuotationAdditionalClause({
        quotationId: quotation.id,
        piAdditionalClauseId: toAdd[i],
        order: additionalClauses.length + i
      })
    }
    showSuccess(`Applied "${set.name}"`)
    await reloadAdditional()
  }

  // FD&D: only the conditions tagged FD&D in settings (none by default), never P&I Section B
  const isFdd = quotation.quotationTypeCode === 'F'
  const activeSub = subTab
  // Presets made of P&I clauses do not apply to FD&D
  const visibleSets = isFdd
    ? clauseSets.filter((cs) =>
        (cs.clauseIds || []).every((id) => allClauses.some((c) => c.id === id))
      )
    : clauseSets

  return (
    <div>
      {/* Sub-tab bar */}
      <div
        style={{
          display: 'flex',
          gap: '4px',
          marginBottom: '16px',
          borderBottom: '2px solid var(--table-border)',
          paddingBottom: '0'
        }}
      >
        <button
          onClick={() => setSubTab('clauses')}
          style={{
            padding: '8px 18px',
            fontSize: '0.88rem',
            fontWeight: 600,
            border: 'none',
            borderBottom:
              activeSub === 'clauses' ? '2px solid var(--accent-primary)' : '2px solid transparent',
            background: 'transparent',
            color: activeSub === 'clauses' ? 'var(--accent-primary)' : 'var(--text-secondary)',
            cursor: 'pointer',
            marginBottom: '-2px',
            transition: 'color 0.15s'
          }}
        >
          Clauses{' '}
          <span
            style={{
              fontSize: '0.72rem',
              padding: '1px 6px',
              borderRadius: '10px',
              background: 'rgba(var(--accent-primary-rgb), 0.1)',
              color: 'var(--accent-primary)',
              marginLeft: '6px'
            }}
          >
            {selectedIds.size}
          </span>
        </button>
        <button
          onClick={() => setSubTab('additional')}
          style={{
            padding: '8px 18px',
            fontSize: '0.88rem',
            fontWeight: 600,
            border: 'none',
            borderBottom:
              activeSub === 'additional'
                ? '2px solid var(--accent-primary)'
                : '2px solid transparent',
            background: 'transparent',
            color: activeSub === 'additional' ? 'var(--accent-primary)' : 'var(--text-secondary)',
            cursor: 'pointer',
            marginBottom: '-2px',
            transition: 'color 0.15s'
          }}
        >
          Additional Clauses{' '}
          <span
            style={{
              fontSize: '0.72rem',
              padding: '1px 6px',
              borderRadius: '10px',
              background: 'rgba(var(--accent-primary-rgb), 0.1)',
              color: 'var(--accent-primary)',
              marginLeft: '6px'
            }}
          >
            {additionalClauses.length}
          </span>
        </button>
      </div>

      {/* Clauses sub-tab */}
      {activeSub === 'clauses' && (
        <div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
            {isFdd
              ? 'FD&D conditions tagged FD&D in Quotation Settings (P&I / FD&D, Conditions) appear here. None are selected by default.'
              : 'Select the P&I conditions and clauses. Use clause set presets for quick selection. Override descriptions as needed.'}
          </p>
          {visibleSets.length > 0 && (
            <div
              style={{
                marginBottom: '16px',
                display: 'flex',
                gap: '8px',
                flexWrap: 'wrap',
                alignItems: 'center'
              }}
            >
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Presets:</span>
              {visibleSets.map((cs) => (
                <button
                  key={cs.id}
                  onClick={() => applySet(cs.id)}
                  disabled={applying}
                  className="btn-secondary"
                  style={{ padding: '4px 12px', fontSize: '0.78rem' }}
                >
                  {cs.name}
                </button>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {offeredItems(allClauses, selectedIds).map((c) => {
              const checked = isClauseCheckedForAlt(c.id)
              return (
                <div
                  key={c.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--table-border)',
                    background: checked ? 'rgba(var(--accent-primary-rgb), 0.05)' : 'transparent'
                  }}
                >
                  <label
                    style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleClause(c.id)}
                      style={{
                        width: '16px',
                        height: '16px',
                        accentColor: 'var(--accent-primary)'
                      }}
                    />
                    <span style={{ fontWeight: 600, fontSize: '0.85rem', minWidth: '60px' }}>
                      Cl. {c.clauseNumber}
                    </span>
                    <span style={{ fontSize: '0.85rem' }}>{c.name}</span>
                    <HiddenInSettingsBadge item={c} />
                    {c.isCargoRelated && (
                      <span
                        style={{
                          fontSize: '0.7rem',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: 'rgba(255, 180, 0, 0.15)',
                          color: '#ffb400'
                        }}
                      >
                        Cargo
                      </span>
                    )}
                    {getOverride(c.id) && (
                      <span style={{ fontSize: '0.7rem', color: 'var(--accent-primary)' }}>
                        (edited)
                      </span>
                    )}
                  </label>
                  {checked && (c.description || getOverride(c.id)) && (
                    <div style={{ marginTop: '6px', marginLeft: '32px' }}>
                      <input
                        type="text"
                        value={getOverride(c.id) ?? c.description ?? ''}
                        onChange={(e) =>
                          setDescOverrides((prev) => ({
                            ...prev,
                            [overrideKey(c.id)]: e.target.value
                          }))
                        }
                        onBlur={(e) => updateDescOverride(c.id, e.target.value)}
                        placeholder="Clause description..."
                        style={{
                          width: '100%',
                          fontSize: '0.8rem',
                          padding: '4px 8px',
                          borderRadius: '4px'
                        }}
                      />
                    </div>
                  )}
                  {checked && !selectedPIAltId && (
                    <div style={{ paddingLeft: '30px' }}>
                      <VesselScopeChips
                        vessels={qVessels}
                        vesselScope={clauseVesselScopes[c.id]}
                        onChange={(scope) => updateClauseScope(c.id, scope)}
                      />
                      <AlternativeScopeChips
                        alternatives={piAlternatives}
                        currentAltId={clauseAltIds[c.id] || null}
                        onChangeAltId={(altId) => updateClauseAltId(c.id, altId)}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Additional Clauses sub-tab */}
      {activeSub === 'additional' && (
        <div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
            Additional clauses appended after the main conditions in exports. Use presets or add
            individually.
          </p>
          <div
            style={{
              display: 'flex',
              gap: '8px',
              marginBottom: '12px',
              flexWrap: 'wrap',
              alignItems: 'center'
            }}
          >
            {additionalClauseSets.length > 0 && (
              <>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Presets:</span>
                {additionalClauseSets.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => applyAdditionalSet(s.id)}
                    className="btn-secondary"
                    style={{ padding: '4px 12px', fontSize: '0.78rem' }}
                  >
                    {s.name}
                  </button>
                ))}
                <span style={{ color: 'var(--table-border)', fontSize: '0.7rem' }}>|</span>
              </>
            )}
            {allAdditional.length > 0 &&
              (() => {
                const alreadyIds = new Set(additionalClauses.map((ac) => ac.piAdditionalClauseId))
                return (
                  <select
                    onChange={(e) => {
                      if (e.target.value) {
                        addAdditionalClause(e.target.value)
                        e.target.value = ''
                      }
                    }}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      fontSize: '0.83rem'
                    }}
                    value=""
                  >
                    <option value="">Add individual clause…</option>
                    {offeredItems(allAdditional, alreadyIds).map((ac) => {
                      const added = alreadyIds.has(ac.id)
                      return (
                        <option
                          key={ac.id}
                          value={ac.id}
                          disabled={added}
                          style={added ? { color: 'var(--text-secondary)' } : undefined}
                        >
                          {added ? '\u2713 ' : ''}
                          {ac.title ? `${ac.title} — ` : ''}
                          {ac.code ? `[${ac.code}] ` : ''}
                          {ac.text.substring(0, 70)}
                          {ac.text.length > 70 ? '…' : ''}
                        </option>
                      )
                    })}
                  </select>
                )
              })()}
          </div>
          {additionalClauses.map((ac) => {
            const def = allAdditional.find((a) => a.id === ac.piAdditionalClauseId)
            const code = def?.code || ''
            const text = ac.customText || def?.text || ''
            return (
              <div
                key={ac.id}
                style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--table-border)',
                  marginBottom: '6px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                  <span
                    style={{
                      color: 'var(--accent-primary)',
                      fontFamily: 'monospace',
                      fontSize: '0.9rem',
                      flexShrink: 0,
                      marginTop: '1px'
                    }}
                  >
                    -
                  </span>
                  <span style={{ flex: 1, fontSize: '0.83rem', whiteSpace: 'pre-wrap' }}>
                    {def?.title && (
                      <span
                        style={{
                          fontWeight: 600,
                          marginRight: '8px',
                          color: 'var(--text-primary)',
                          fontSize: '0.85rem'
                        }}
                      >
                        {def.title}
                      </span>
                    )}
                    {code && (
                      <span
                        style={{
                          fontWeight: 700,
                          marginRight: '6px',
                          color: 'var(--text-primary)'
                        }}
                      >
                        {code}
                      </span>
                    )}
                    {text} <HiddenInSettingsBadge item={def} />
                  </span>
                  <button
                    title="Delete"
                    aria-label="Delete"
                    onClick={async () => {
                      await window.api.deleteQuotationAdditionalClause(ac.id)
                      setAdditionalClauses((prev) => prev.filter((x) => x.id !== ac.id))
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--danger)',
                      padding: '2px',
                      flexShrink: 0
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div
                  style={{
                    paddingLeft: '30px',
                    display: 'flex',
                    gap: '8px',
                    flexWrap: 'wrap',
                    alignItems: 'center'
                  }}
                >
                  <VesselScopeChips
                    vessels={qVessels}
                    vesselScope={ac.vesselScope}
                    onChange={(scope) => updateAdditionalClauseScope(ac.id, scope)}
                  />
                  {piAlternatives.length >= 2 && (
                    <AlternativeScopeChips
                      alternatives={piAlternatives}
                      currentAltId={ac.alternativeId || null}
                      onChangeAltId={(altId) => updateAdditionalClauseAltId(ac.id, altId)}
                    />
                  )}
                </div>
              </div>
            )
          })}
          {additionalClauses.length === 0 && (
            <p style={{ color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.85rem' }}>
              No additional clauses added yet. Default clauses are auto-selected on first load.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
