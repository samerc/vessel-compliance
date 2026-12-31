import { askedForVessel } from '../../../shared/entityTypes'
import React, { useState, useEffect } from 'react'
import { Trash2, Users, UserPlus, Building2, User, Loader2, Pencil, X, Save } from 'lucide-react'
import {
  Vessel,
  Entity,
  AssuredRole,
  VesselAssured,
  EntityUBO,
  EntityDocumentType,
  EntityDocument,
  VesselAssuredHistory,
  VesselDynamicPolicy
} from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import { forgetWork, keepWork, keptKey, readKept } from '../utils/keptWork'
import KeptNote from './KeptNote'
import { Badge, EmptyState, Combobox, Modal, SegmentedControl } from './ui'
import { confirmDialog } from './DialogHost'
import IssueEndorsement, { type EndorsementStart } from './IssueEndorsement'
import { RemoveAssuredModal, AddAssuredToPoliciesModal } from './AssuredPolicyDialogs'
import { isCareOfRole } from '../utils/policyAssureds'
import { formatDate } from '../utils/dateUtils'
import EntityEditPanel from './EntityEditPanel'
import AssuredFields from './AssuredFields'
import { askVesselFolder } from '../utils/vesselFolder'
import {
  assuredProblem,
  loadAssuredLists,
  matchRoles,
  newAssuredDraft,
  saveAssured,
  type AssuredDraft,
  type AssuredLists,
  draftStarted,
  reopenDraft
} from '../utils/assuredDraft'
import { ok } from '../utils/ipc'

interface AssuredManagerProps {
  vessel: Vessel
  /** Told when the assured panel opens / closes (the vessel page then makes room for it) */
  onPanelOpenChange?: (open: boolean) => void
}

export default function AssuredManager({
  vessel,
  onPanelOpenChange
}: AssuredManagerProps): React.JSX.Element {
  const [entities, setEntities] = useState<Entity[]>([])
  const [roles, setRoles] = useState<AssuredRole[]>([])
  const [vesselAssureds, setVesselAssureds] = useState<VesselAssured[]>([])
  const [entityUBOs, setEntityUBOs] = useState<EntityUBO[]>([])
  const [entityDocTypes, setEntityDocTypes] = useState<EntityDocumentType[]>([])
  const [entityDocs, setEntityDocs] = useState<EntityDocument[]>([])
  const { showError, showSuccess, showToast } = useToast()
  const [endorse, setEndorse] = useState<EndorsementStart | null>(null)
  /** What was done, then the endorsement of the policies it changed */
  const told = async (message: string, change?: EndorsementStart): Promise<void> => {
    showSuccess(message)
    if (
      change &&
      hasPermission('policies:manage') &&
      (await confirmDialog('The policies changed too. Issue an endorsement for it?', {
        title: 'Endorsement',
        confirmLabel: 'Issue an endorsement',
        isDangerous: false
      }))
    )
      setEndorse(change)
  }
  const { hasPermission, user } = useAuth()
  const canManageAssureds = hasPermission('assureds:manage')

  const [selectedAssuredId, setSelectedAssuredId] = useState<string | null>(null)
  // Only assureds still missing required documents
  const [onlyMissingDocs, setOnlyMissingDocs] = useState(false)
  useEffect(() => {
    onPanelOpenChange?.(!!selectedAssuredId)
  }, [selectedAssuredId, onPanelOpenChange])
  useEffect(() => () => onPanelOpenChange?.(false), [onPanelOpenChange])

  // Editing state for assured roles
  const [editingVesselAssuredId, setEditingVesselAssuredId] = useState<string | null>(null)
  const [editRoleValue, setEditRoleValue] = useState('')
  const [isUpdatingRole, setIsUpdatingRole] = useState(false)
  // Controls the shared EntityEditPanel's core-field edit mode (triggered from the header)
  const [editingEntityCore, setEditingEntityCore] = useState(false)

  // The assured being added, with the lists its form picks from
  const [draft, setDraft] = useState<AssuredDraft | null>(null)
  const [addLists, setAddLists] = useState<AssuredLists | null>(null)

  // Closed before it was saved: it comes back
  const workKey = keptKey('assured', user?.id, vessel.id)
  const [keptAt, setKeptAt] = useState<number | null>(null)
  useEffect(() => {
    if (draft && draftStarted(draft)) keepWork(workKey, draft)
  }, [draft, workKey])
  const startAgain = (): void => {
    forgetWork(workKey)
    setKeptAt(null)
    setDraft(newAssuredDraft())
  }

  // Loading states
  const [isAddingAssured, setIsAddingAssured] = useState(false)

  // Current assureds or the history; removing one; the policies question after adding one
  const [view, setView] = useState<'current' | 'history'>('current')
  const [history, setHistory] = useState<VesselAssuredHistory[]>([])
  const [policies, setPolicies] = useState<VesselDynamicPolicy[]>([])
  const [removing, setRemoving] = useState<VesselAssured | null>(null)
  // A former assured's papers
  const [formerOpen, setFormerOpen] = useState<VesselAssuredHistory | null>(null)
  const [addedPrompt, setAddedPrompt] = useState<{
    entityId: string
    entityName: string
    role: string
  } | null>(null)

  // Bumped after every change to reload the vessel's assureds and their entities
  const [reloadKey, setReloadKey] = useState(0)
  const loadData = (): void => setReloadKey((k) => k + 1)

  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const [e, r, va, eu, edTypes, allDocs, hist, pols] = await Promise.all([
          window.api.getEntities(),
          window.api.getAssuredRoles(),
          window.api.getVesselAssureds(vessel.id),
          window.api.getEntityUBOs(),
          window.api.getEntityDocumentTypes(),
          window.api.getEntityDocuments(),
          window.api.getVesselAssuredHistory(vessel.id),
          window.api.getVesselDynamicPolicies(vessel.id)
        ])
        if (!alive) return
        setHistory(Array.isArray(hist) ? hist : [])
        setPolicies(Array.isArray(pols) ? pols : [])
        setEntities(Array.isArray(e) ? e : [])
        setRoles(Array.isArray(r) ? r : [])
        setVesselAssureds(Array.isArray(va) ? va : [])
        setEntityUBOs(Array.isArray(eu) ? eu : [])
        setEntityDocTypes(
          Array.isArray(edTypes) ? (edTypes as EntityDocumentType[]).filter((t) => t.isActive) : []
        )
        setEntityDocs(Array.isArray(allDocs) ? allDocs : [])
      } catch (error) {
        console.error('Failed to load assured data:', error)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [vessel.id, reloadKey])

  const openAddForm = async (): Promise<void> => {
    try {
      const l = await loadAssuredLists()
      const kept = readKept<AssuredDraft>(workKey)
      setAddLists(l)
      setKeptAt(kept?.at ?? null)
      setDraft(kept ? reopenDraft(kept.value, l) : newAssuredDraft())
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The companies could not be loaded')
    }
  }

  const addProblem =
    draft && addLists
      ? assuredProblem(draft, addLists, [], vesselAssureds, {
          createCompany: hasPermission('entities:create'),
          addRole: hasPermission('admin:settings')
        })
      : ''

  const handleAddAssured = async (another: boolean): Promise<void> => {
    if (!draft || !addLists || isAddingAssured) return
    if (addProblem) {
      showError(addProblem)
      return
    }
    setIsAddingAssured(true)
    try {
      const papers = draft.papers.some((p) => !p.error)
      const folder = papers ? await askVesselFolder(vessel) : null
      if (papers && !folder) return
      const linkedBefore = !!draft.saved.linkId
      const saved = await saveAssured(draft, vessel.id, folder, addLists, undefined, (w) =>
        showToast(w, 'warning')
      )
      const entityId = saved.saved.entityId
      if (saved.saved.linkId) forgetWork(workKey)
      if (
        !linkedBefore &&
        saved.saved.linkId &&
        entityId &&
        !isCareOfRole(saved.role) &&
        policies.some((p) => p.status === 'active')
      )
        setAddedPrompt({ entityId, entityName: saved.name.trim(), role: saved.role.trim() })
      loadData()
      if (saved.error) {
        showError(saved.error)
        setDraft(saved)
        return
      }
      showSuccess(`${saved.name.trim()} added as ${saved.role.trim()}`)
      setDraft(null)
      if (another) await openAddForm()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The assured was not added')
    } finally {
      setIsAddingAssured(false)
    }
  }

  const handleUpdateRole = async (id: string): Promise<void> => {
    if (!editRoleValue.trim()) return
    setIsUpdatingRole(true)
    try {
      // Auto-register role if it doesn't exist
      const roleExists = roles.some(
        (r) => r.name.toLowerCase() === editRoleValue.trim().toLowerCase()
      )
      if (!roleExists) {
        ok(await window.api.addAssuredRole({ name: editRoleValue.trim() }))
      }

      await window.api.updateVesselAssuredRole(id, editRoleValue.trim())
      showSuccess('Role updated successfully')
      setEditingVesselAssuredId(null)
      loadData()
    } catch (error) {
      showError((error instanceof Error && error.message) || 'Failed to update role.')
    } finally {
      setIsUpdatingRole(false)
    }
  }

  const handleChangeAddress = async (
    vesselAssuredId: string,
    addressId: string | null,
    role: string
  ): Promise<void> => {
    try {
      await window.api.updateVesselAssuredAddress(vesselAssuredId, addressId)
      setVesselAssureds((prev) =>
        prev.map((va) => (va.id === vesselAssuredId ? { ...va, addressId } : va))
      )
      showSuccess(`Address used for ${role} of ${vessel.name}`)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to update address')
    }
  }

  const sortedAssureds = [...vesselAssureds].sort((a, b) => {
    const aOrder = roles.findIndex((r) => r.name === a.role)
    const bOrder = roles.findIndex((r) => r.name === b.role)
    return (aOrder === -1 ? 999 : aOrder) - (bOrder === -1 ? 999 : bOrder)
  })

  const selectedVA = sortedAssureds.find((va) => va.id === selectedAssuredId)
  const selectedEntity = selectedVA ? entities.find((e) => e.id === selectedVA.entityId) : null

  const getDocScore = (entityId: string, entityType: string): { have: number; total: number } => {
    const applicable = entityDocTypes.filter(
      (t) => t.isRequired && askedForVessel(t.entityScope, entityType)
    )
    const docs = entityDocs.filter((d) => d.entityId === entityId)
    const have = applicable.filter((t) =>
      docs.some((d) => d.documentTypeId === t.id && d.filePath)
    ).length
    return { have, total: applicable.length }
  }

  return (
    <section className="fade-in" style={{ marginTop: '32px' }}>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px'
        }}
      >
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Users size={20} color="var(--accent-primary)" /> Assureds & UBOs
        </h3>
        {canManageAssureds && !draft && (
          <button
            onClick={() => void openAddForm()}
            className="btn-primary"
            style={{ padding: '8px 16px', fontSize: '0.85rem' }}
          >
            <UserPlus size={16} /> Add Assured
          </button>
        )}
      </header>

      {draft && addLists && (
        <form
          className="glass-card"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void handleAddAssured(false)
          }}
          style={{
            padding: '24px',
            marginBottom: '24px',
            border: '1px solid var(--accent-border)'
          }}
        >
          {keptAt && <KeptNote at={keptAt} onAgain={startAgain} />}
          <AssuredFields
            key={draft.key}
            draft={draft}
            all={[draft]}
            lists={addLists}
            disabled={isAddingAssured}
            onChange={(update) => setDraft((d) => (d?.key === draft.key ? update(d) : d))}
          />
          <div className="form-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={isAddingAssured}
              onClick={() => setDraft(null)}
            >
              {draft.saved.linkId ? 'Close' : 'Cancel'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={isAddingAssured}
              onClick={() => void handleAddAssured(true)}
            >
              Save and add another
            </button>
            <button type="submit" className="btn-primary" disabled={isAddingAssured}>
              {isAddingAssured && <Loader2 size={16} className="spinner" />}
              {isAddingAssured
                ? 'Saving...'
                : draft.saved.linkId
                  ? 'File the papers again'
                  : 'Save'}
            </button>
          </div>
        </form>
      )}

      <div style={{ marginBottom: '12px' }}>
        <SegmentedControl
          items={[
            { key: 'current', label: `Current (${vesselAssureds.length})` },
            { key: 'history', label: `History (${history.length})` }
          ]}
          value={view}
          onChange={setView}
        />
      </div>

      {view === 'history' && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>From</th>
                <th>To</th>
                <th>Ended by</th>
              </tr>
            </thead>
            <tbody>
              {sortedAssureds.map((va) => (
                <tr
                  key={va.id}
                  className="clickable"
                  title="Open this assured and its papers"
                  onClick={() => {
                    setView('current')
                    setSelectedAssuredId(va.id)
                  }}
                >
                  <td style={{ fontWeight: 600 }}>{va.entityName}</td>
                  <td>
                    <Badge tone="neutral">{va.role}</Badge>
                  </td>
                  <td className="muted">{va.fromDate ? formatDate(va.fromDate) : '-'}</td>
                  <td>
                    <Badge tone="success">Current</Badge>
                  </td>
                  <td className="muted">-</td>
                </tr>
              ))}
              {history.map((h) => (
                <tr
                  key={h.id}
                  className={h.entityId ? 'clickable' : undefined}
                  title={h.entityId ? 'Open this company and its papers' : undefined}
                  onClick={() => h.entityId && setFormerOpen(h)}
                >
                  <td style={{ fontWeight: 600 }}>{h.entityName}</td>
                  <td>
                    <Badge tone="neutral">{h.role}</Badge>
                  </td>
                  <td className="muted">{h.fromDate ? formatDate(h.fromDate) : 'Not recorded'}</td>
                  <td>{h.toDate ? formatDate(h.toDate) : '-'}</td>
                  <td className="muted">{h.endedBy || '-'}</td>
                </tr>
              ))}
              {sortedAssureds.length === 0 && history.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <EmptyState compact title="No assureds recorded yet" />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: view === 'current' ? undefined : 'none' }}>
        {sortedAssureds.length > 0 && (
          <div style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
            <button
              className={!onlyMissingDocs ? 'chip active' : 'chip'}
              aria-pressed={!onlyMissingDocs}
              onClick={() => setOnlyMissingDocs(false)}
            >
              All <span className="chip-count">{sortedAssureds.length}</span>
            </button>
            <button
              className={onlyMissingDocs ? 'chip active' : 'chip'}
              aria-pressed={onlyMissingDocs}
              onClick={() => setOnlyMissingDocs(true)}
            >
              Missing documents{' '}
              <span className="chip-count">
                {
                  sortedAssureds.filter((va) => {
                    const e = entities.find((x) => x.id === va.entityId)
                    const sc = e ? getDocScore(e.id, e.type) : { have: 0, total: 0 }
                    return sc.have < sc.total
                  }).length
                }
              </span>
            </button>
          </div>
        )}
        <div style={{ display: 'flex', gap: '0' }}>
          {/* Left: Assured table */}
          <div
            className="table-wrap"
            style={{
              flex: 1,
              borderRadius: selectedAssuredId ? '12px 0 0 12px' : '12px'
            }}
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th>Assured Name</th>
                  <th>Role</th>
                  <th style={{ minWidth: '100px' }}>Documents</th>
                  <th>UBOs</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedAssureds.map((va) => {
                  const entity = entities.find((e) => e.id === va.entityId)
                  const ubos = entityUBOs.filter((u) => u.assuredEntityId === va.entityId)
                  const isSelected = selectedAssuredId === va.id
                  const score = entity ? getDocScore(entity.id, entity.type) : { have: 0, total: 0 }
                  if (onlyMissingDocs && score.have >= score.total) return null
                  const docColor =
                    score.total === 0
                      ? 'var(--text-secondary)'
                      : score.have === score.total
                        ? 'var(--success)'
                        : score.have === 0
                          ? 'var(--danger)'
                          : 'var(--warning)'

                  return (
                    <tr
                      key={va.id}
                      onClick={() => setSelectedAssuredId(isSelected ? null : va.id)}
                      className={isSelected ? 'clickable selected' : 'clickable'}
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {entity?.type !== 'person' ? (
                            <Building2 size={15} opacity={0.5} />
                          ) : (
                            <User size={15} opacity={0.5} />
                          )}
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                              {entity?.name}
                            </div>
                            {entity?.identifier && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                {entity.identifier}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <Badge tone="neutral">{va.role}</Badge>
                      </td>
                      <td>
                        <span style={{ fontWeight: 600, color: docColor }}>
                          {score.total ? `${score.have}/${score.total}` : '-'}
                        </span>
                      </td>
                      <td className="muted">{ubos.length}</td>
                      <td style={{ textAlign: 'right' }}>
                        <div
                          style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canManageAssureds && (
                            <button
                              onClick={() => {
                                setSelectedAssuredId(va.id)
                                setEditingVesselAssuredId(va.id)
                                setEditRoleValue(va.role)
                              }}
                              style={{
                                background: 'transparent',
                                color: 'var(--accent-primary)',
                                padding: '3px'
                              }}
                              title="Edit Role"
                            >
                              <Pencil size={15} />
                            </button>
                          )}
                          {canManageAssureds && (
                            <button
                              onClick={() => setRemoving(va)}
                              style={{
                                background: 'transparent',
                                color: 'var(--danger)',
                                padding: '3px'
                              }}
                              title="Remove"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {vesselAssureds.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState
                        compact
                        title="No assureds yet"
                        text="Add the owners, managers and other parties of this vessel."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Right: Slide-in panel */}
          {selectedAssuredId && selectedEntity && selectedVA && (
            <div
              style={{
                width: '440px',
                flexShrink: 0,
                background: 'var(--bg-card)',
                border: '1px solid var(--glass-border-color)',
                borderLeft: 'none',
                borderRadius: '0 12px 12px 0',
                maxHeight: 'calc(100vh - 280px)',
                overflowY: 'auto'
              }}
            >
              {/* Panel header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid var(--table-border)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px'
                }}
              >
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '10px',
                    background:
                      'linear-gradient(135deg, rgba(var(--accent-primary-rgb), 0.15), rgba(var(--accent-primary-rgb), 0.05))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {selectedEntity.type !== 'person' ? (
                    <Building2 size={20} color="var(--accent-primary)" />
                  ) : (
                    <User size={20} color="var(--accent-primary)" />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: '0.95rem',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {selectedEntity.name}
                  </div>
                  <div
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--text-secondary)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    {selectedVA.role} <span style={{ opacity: 0.4 }}>|</span> {selectedEntity.type}
                  </div>
                </div>
                {canManageAssureds && (
                  <button
                    onClick={() => setEditingEntityCore(true)}
                    className="btn-secondary"
                    style={{
                      padding: '4px 10px',
                      fontSize: '0.74rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <Pencil size={12} /> Edit
                  </button>
                )}
                <button
                  title="Close"
                  aria-label="Close"
                  onClick={() => setSelectedAssuredId(null)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: '4px'
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Role editing (vessel-specific) */}
              {editingVesselAssuredId === selectedVA.id && (
                <div
                  style={{ padding: '12px 20px', borderBottom: '1px solid var(--table-border)' }}
                >
                  <div
                    style={{
                      fontSize: '0.7rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.7px',
                      color: 'var(--text-secondary)',
                      fontWeight: 600,
                      marginBottom: '6px'
                    }}
                  >
                    Edit Role
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Combobox
                      aria-label="Role"
                      style={{ flex: 1 }}
                      value={editRoleValue}
                      onInputChange={setEditRoleValue}
                      options={roles}
                      filter={matchRoles}
                      getKey={(r) => r.id}
                      getLabel={(r) => r.name}
                      onSelect={(r) => setEditRoleValue(r.name)}
                      autoHighlight={false}
                      // Enter / Escape the list did not use: save / cancel
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleUpdateRole(selectedVA.id)
                        if (e.key === 'Escape') setEditingVesselAssuredId(null)
                      }}
                      emptyText="A new role: it is added to the list"
                      autoFocus
                    />
                    <button
                      onClick={() => handleUpdateRole(selectedVA.id)}
                      className="btn-primary"
                      style={{ padding: '6px 12px', fontSize: '0.78rem' }}
                      disabled={isUpdatingRole}
                    >
                      {isUpdatingRole ? (
                        <Loader2 size={14} className="spinner" />
                      ) : (
                        <Save size={14} />
                      )}
                    </button>
                    <button
                      title="Close"
                      aria-label="Close"
                      onClick={() => setEditingVesselAssuredId(null)}
                      className="btn-secondary"
                      style={{ padding: '6px 8px' }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )}

              {/* Entity-level editing — shared with the Entity Directory */}
              <EntityEditPanel
                entityId={selectedVA.entityId}
                canManage={canManageAssureds}
                onChanged={loadData}
                vessel={vessel}
                usedAddressId={selectedVA.addressId || null}
                onUseAddress={(id) => handleChangeAddress(selectedVA.id, id, selectedVA.role)}
                editing={editingEntityCore}
                onEditingChange={setEditingEntityCore}
              />
            </div>
          )}
        </div>
      </div>

      {formerOpen?.entityId && (
        <Modal title={formerOpen.entityName} onClose={() => setFormerOpen(null)} width={720} guard>
          <EntityEditPanel
            entityId={formerOpen.entityId}
            canManage={canManageAssureds}
            onChanged={loadData}
            vessel={vessel}
          />
        </Modal>
      )}
      {endorse && (
        <IssueEndorsement
          vesselId={vessel.id}
          start={endorse}
          onChanged={loadData}
          onClose={() => setEndorse(null)}
        />
      )}
      {removing && (
        <RemoveAssuredModal
          assured={removing}
          vesselName={vessel.name}
          policies={policies}
          entities={entities}
          onClose={() => setRemoving(null)}
          onDone={(message, change) => {
            void told(message, change)
            if (selectedAssuredId === removing.id) setSelectedAssuredId(null)
            setRemoving(null)
            loadData()
          }}
          onError={showError}
        />
      )}
      {addedPrompt && (
        <AddAssuredToPoliciesModal
          {...addedPrompt}
          policies={policies.filter((p) => p.status === 'active')}
          onClose={() => setAddedPrompt(null)}
          onDone={(message, change) => {
            void told(message, change)
            setAddedPrompt(null)
            loadData()
          }}
          onError={showError}
        />
      )}
    </section>
  )
}
