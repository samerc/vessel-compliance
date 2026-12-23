import React, { useState, useEffect } from 'react'
import {
  Trash2,
  Users,
  UserPlus,
  Check,
  Building2,
  User,
  Loader2,
  Pencil,
  X,
  Save,
  Plus
} from 'lucide-react'
import {
  Vessel,
  Entity,
  AssuredRole,
  VesselAssured,
  EntityUBO,
  EntityAddress,
  EntityDocumentType,
  EntityDocument,
  VesselAssuredHistory,
  VesselDynamicPolicy
} from '../../../shared/types'
import { OfacService } from '../services/OfacService'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import { Badge, Field, EmptyState, Combobox, Modal, SegmentedControl } from './ui'
import { RemoveAssuredModal, AddAssuredToPoliciesModal } from './AssuredPolicyDialogs'
import { isCareOfRole } from '../utils/policyAssureds'
import { formatDate } from '../utils/dateUtils'
import EntityEditPanel from './EntityEditPanel'
import { ok, isIpcError } from '../utils/ipc'

// Role suggestions for what is typed, the exact match first
function matchRoles(roles: AssuredRole[], typed: string): AssuredRole[] {
  const t = typed.trim().toLowerCase()
  if (!t) return roles
  const hits = roles.filter((r) => r.name.toLowerCase().includes(t))
  return [
    ...hits.filter((r) => r.name.toLowerCase() === t),
    ...hits.filter((r) => r.name.toLowerCase() !== t)
  ]
}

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
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const canManageAssureds = hasPermission('assureds:manage')

  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<'company' | 'person'>('company')
  const [newRole, setNewRole] = useState('')
  const [newIdentifier, setNewIdentifier] = useState('')
  const [selectedAssuredId, setSelectedAssuredId] = useState<string | null>(null)
  // Only assureds still missing required documents
  const [onlyMissingDocs, setOnlyMissingDocs] = useState(false)
  useEffect(() => {
    onPanelOpenChange?.(!!selectedAssuredId)
  }, [selectedAssuredId, onPanelOpenChange])
  useEffect(() => () => onPanelOpenChange?.(false), [onPanelOpenChange])
  const [newEmail, setNewEmail] = useState('')
  const [newPhone, setNewPhone] = useState('')

  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null)

  // Address state (vessel-specific: assigning an entity address to the vessel_assured link)
  const [allAddresses, setAllAddresses] = useState<EntityAddress[]>([])
  const [showAddAddressFor, setShowAddAddressFor] = useState<string | null>(null) // vesselAssured id
  const [addrForm, setAddrForm] = useState({
    label: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    country: '',
    postalCode: ''
  })

  // Editing state for assured roles
  const [editingVesselAssuredId, setEditingVesselAssuredId] = useState<string | null>(null)
  const [editRoleValue, setEditRoleValue] = useState('')
  const [isUpdatingRole, setIsUpdatingRole] = useState(false)
  // Controls the shared EntityEditPanel's core-field edit mode (triggered from the header)
  const [editingEntityCore, setEditingEntityCore] = useState(false)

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
        const [e, r, va, eu, addrs, edTypes, allDocs, hist, pols] = await Promise.all([
          window.api.getEntities(),
          window.api.getAssuredRoles(),
          window.api.getVesselAssureds(vessel.id),
          window.api.getEntityUBOs(),
          window.api.getAllEntityAddresses(),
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
        setAllAddresses(Array.isArray(addrs) ? addrs : [])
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

  const matchingEntities = entities.filter(
    (ent) => newName && ent.name.toLowerCase().includes(newName.toLowerCase())
  )

  const handleAddAssured = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newName.trim() || !newRole.trim()) {
      showError(!newName.trim() ? 'Enter the entity name' : 'Enter the role on the vessel')
      return
    }

    setIsAddingAssured(true)
    try {
      let entityId = selectedEntityId

      if (!entityId) {
        // Check OFAC list
        const scan = await OfacService.checkNewRecord(newName)
        if (scan.warning) showError(scan.warning)

        const entity = await window.api.addEntity({
          name: newName,
          type: newType,
          identifier: newIdentifier,
          email: newEmail,
          phone: newPhone,
          ...scan.fields
        })
        entityId = entity.id
      }

      // Auto-register role if it doesn't exist
      const roleExists = roles.some((r) => r.name.toLowerCase() === newRole.trim().toLowerCase())
      if (!roleExists) {
        ok(await window.api.addAssuredRole({ name: newRole.trim() }))
      }

      await window.api.addVesselAssured({
        vesselId: vessel.id,
        entityId: entityId,
        role: newRole
      })

      if (!isCareOfRole(newRole) && policies.some((p) => p.status === 'active'))
        setAddedPrompt({ entityId, entityName: newName, role: newRole })

      setNewName('')
      setNewRole('')
      setNewIdentifier('')
      setNewEmail('')
      setNewPhone('')
      setNewType('company')
      setSelectedEntityId(null)
      setShowAddForm(false)
      showSuccess('Assured added successfully')
      loadData()
    } catch (error) {
      showError(
        (error instanceof Error && error.message) || 'Failed to add assured. Please try again.'
      )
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
    addressId: string | null
  ): Promise<void> => {
    try {
      await window.api.updateVesselAssuredAddress(vesselAssuredId, addressId)
      setVesselAssureds((prev) =>
        prev.map((va) => (va.id === vesselAssuredId ? { ...va, addressId } : va))
      )
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to update address')
    }
  }

  const handleAddNewAddress = async (vesselAssuredId: string, entityId: string): Promise<void> => {
    if (!addrForm.label.trim() || !addrForm.addressLine1.trim()) return
    try {
      const newAddr = await window.api.addEntityAddress({
        entityId,
        label: addrForm.label.trim(),
        addressLine1: addrForm.addressLine1.trim(),
        addressLine2: addrForm.addressLine2.trim() || undefined,
        city: addrForm.city.trim() || undefined,
        country: addrForm.country.trim() || undefined,
        postalCode: addrForm.postalCode.trim() || undefined
      })
      if (isIpcError(newAddr)) {
        showError(newAddr.message || 'Failed to add address')
        return
      }
      if (newAddr && newAddr.id) {
        setAllAddresses((prev) => [...prev, newAddr])
        await handleChangeAddress(vesselAssuredId, newAddr.id)
        showSuccess('Address added and assigned')
      }
      setShowAddAddressFor(null)
      setAddrForm({
        label: '',
        addressLine1: '',
        addressLine2: '',
        city: '',
        country: '',
        postalCode: ''
      })
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to add address')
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
      (t) => t.isRequired && (t.entityScope === 'both' || t.entityScope === entityType)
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
        {canManageAssureds && (
          <button
            onClick={() => {
              setShowAddForm(!showAddForm)
              setSelectedEntityId(null)
              setIsAddingAssured(false)
            }}
            className="btn-primary"
            style={{ padding: '8px 16px', fontSize: '0.85rem' }}
          >
            {showAddForm ? (
              'Cancel'
            ) : (
              <>
                <UserPlus size={16} /> Add Assured
              </>
            )}
          </button>
        )}
      </header>

      {showAddForm && (
        <div
          className="glass-card"
          style={{
            padding: '24px',
            marginBottom: '24px',
            border: '1px solid var(--accent-border)'
          }}
        >
          <form onSubmit={handleAddAssured}>
            <div className="form-grid cols-2">
              <Field label="Entity name" required>
                <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value)
                      setSelectedEntityId(null)
                    }}
                    style={{ width: '100%', boxSizing: 'border-box' }}
                    placeholder="Type name to find or create..."
                    required
                    aria-label="Entity name"
                  />
                  {newName && !selectedEntityId && matchingEntities.length > 0 && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        zIndex: 100,
                        marginTop: '4px',
                        padding: '8px',
                        maxHeight: '200px',
                        overflowY: 'auto',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--accent-border)',
                        borderRadius: '8px',
                        boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
                        backdropFilter: 'none'
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.7rem',
                          color: 'var(--text-secondary)',
                          marginBottom: '8px',
                          padding: '4px'
                        }}
                      >
                        Existing matches:
                      </div>
                      {matchingEntities.map((ent) => (
                        <div
                          key={ent.id}
                          onClick={() => {
                            setSelectedEntityId(ent.id)
                            setNewName(ent.name)
                          }}
                          style={{
                            padding: '8px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center'
                          }}
                          className="hover-effect"
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {ent.type === 'company' ? (
                              <Building2 size={14} opacity={0.5} />
                            ) : (
                              <User size={14} opacity={0.5} />
                            )}
                            <span>{ent.name}</span>
                          </div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--accent-primary)' }}>
                            {ent.identifier
                              ? `[${ent.identifier}]`
                              : '(ID: ' + ent.id.slice(0, 4) + ')'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {selectedEntityId && (
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: 'var(--success)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <Check size={14} /> Linked to existing entity
                  </div>
                )}
              </Field>
              <Field label="Role on vessel" required>
                <Combobox
                  aria-label="Role on vessel"
                  value={newRole}
                  onInputChange={setNewRole}
                  options={roles}
                  filter={matchRoles}
                  getKey={(r) => r.id}
                  getLabel={(r) => r.name}
                  onSelect={(r) => setNewRole(r.name)}
                  autoHighlight={false}
                  emptyText="A new role: it is added to the list"
                  placeholder="Select or type role..."
                  required
                />
              </Field>
              {!selectedEntityId && (
                <>
                  <Field label="Identifier" hint="Optional">
                    <input
                      type="text"
                      value={newIdentifier}
                      onChange={(e) => setNewIdentifier(e.target.value)}
                      placeholder="e.g. Greek Branch..."
                    />
                  </Field>
                  <Field label="Type">
                    <select
                      value={newType}
                      onChange={(e) => setNewType(e.target.value as 'company' | 'person')}
                    >
                      <option value="company">Company</option>
                      <option value="person">Person</option>
                    </select>
                  </Field>
                  <Field label="Email">
                    <input
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="contact@entity.com"
                    />
                  </Field>
                  <Field label="Phone">
                    <input
                      type="text"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="+123..."
                    />
                  </Field>
                </>
              )}
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-primary" disabled={isAddingAssured}>
                {isAddingAssured && <Loader2 size={16} className="spinner" />}
                {isAddingAssured
                  ? 'Adding...'
                  : selectedEntityId
                    ? 'Link Existing'
                    : 'Register & Add'}
              </button>
            </div>
          </form>
        </div>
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
                          {entity?.type === 'company' ? (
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
                          {score.have}/{score.total}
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
                  {selectedEntity.type === 'company' ? (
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
                      fontSize: '0.68rem',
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

              {/* Address */}
              <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--table-border)' }}>
                <div
                  style={{
                    fontSize: '0.68rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.7px',
                    color: 'var(--text-secondary)',
                    fontWeight: 600,
                    marginBottom: '6px'
                  }}
                >
                  Address
                </div>
                {(() => {
                  const entityAddrs = allAddresses.filter((a) => a.entityId === selectedVA.entityId)
                  return (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <select
                          value={selectedVA.addressId || ''}
                          onChange={(e) =>
                            handleChangeAddress(selectedVA.id, e.target.value || null)
                          }
                          style={{ flex: 1 }}
                        >
                          <option value="">— No address —</option>
                          {entityAddrs.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => {
                            setShowAddAddressFor(
                              showAddAddressFor === selectedVA.id ? null : selectedVA.id
                            )
                            setAddrForm({
                              label: '',
                              addressLine1: '',
                              addressLine2: '',
                              city: '',
                              country: '',
                              postalCode: ''
                            })
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--accent-primary)',
                            padding: '2px'
                          }}
                          title="Add new address"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      {showAddAddressFor === selectedVA.id && (
                        <div
                          style={{
                            marginTop: '8px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px'
                          }}
                        >
                          <input
                            placeholder="Label *"
                            value={addrForm.label}
                            onChange={(e) => setAddrForm((p) => ({ ...p, label: e.target.value }))}
                            aria-label="Address label"
                          />
                          <textarea
                            placeholder="Full address *"
                            value={addrForm.addressLine1}
                            onChange={(e) =>
                              setAddrForm((p) => ({ ...p, addressLine1: e.target.value }))
                            }
                            rows={2}
                            aria-label="Full address"
                            style={{ resize: 'vertical' }}
                          />
                          <div style={{ display: 'flex', gap: '5px' }}>
                            <button
                              onClick={() =>
                                handleAddNewAddress(selectedVA.id, selectedVA.entityId)
                              }
                              disabled={!addrForm.label.trim() || !addrForm.addressLine1.trim()}
                              className="btn-primary btn-sm"
                            >
                              Save & Assign
                            </button>
                            <button
                              onClick={() => setShowAddAddressFor(null)}
                              className="btn-secondary btn-sm"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>

              {/* Entity-level editing — shared with the Entity Directory */}
              <EntityEditPanel
                entityId={selectedVA.entityId}
                canManage={canManageAssureds}
                onChanged={loadData}
                editing={editingEntityCore}
                onEditingChange={setEditingEntityCore}
              />
            </div>
          )}
        </div>
      </div>

      {formerOpen?.entityId && (
        <Modal
          title={formerOpen.entityName}
          onClose={() => setFormerOpen(null)}
          width={720}
          closeOnOverlay={false}
        >
          <EntityEditPanel
            entityId={formerOpen.entityId}
            canManage={canManageAssureds}
            onChanged={loadData}
          />
        </Modal>
      )}
      {removing && (
        <RemoveAssuredModal
          assured={removing}
          vesselName={vessel.name}
          policies={policies}
          entities={entities}
          onClose={() => setRemoving(null)}
          onDone={(message) => {
            showSuccess(message)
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
          onDone={(message) => {
            showSuccess(message)
            setAddedPrompt(null)
            loadData()
          }}
          onError={showError}
        />
      )}
    </section>
  )
}
