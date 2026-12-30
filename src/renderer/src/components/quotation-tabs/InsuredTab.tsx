import { useState, useEffect, useEffectEvent } from 'react'
import { Plus, Trash2, X, RefreshCw } from 'lucide-react'
import {
  Quotation,
  AssuredRole,
  Entity,
  EntityAddress,
  VesselAssured,
  QuotationAssured,
  QuotationAssuredGroup,
  QuotationVessel,
  Vessel
} from '../../../../shared/types'
import { quotedAddress } from '../../../../shared/assuredAddress'
import { isTba } from '../../../../shared/tba'
import { formatAddressLines, formatEntityAddress } from '../../utils/addressText'
import { asArray } from '../../utils/ipc'
import { confirmDialog } from '../DialogHost'
import { AssuredAddress } from './AssuredAddress'
import { CaseToggleBtn } from '../CaseToggle'
import { Combobox, useDragSort, DragHandle, moveInArray } from '../ui'

// Entities matching what is typed
const matchEntities = (list: Entity[], typed: string, skipExact = false): Entity[] => {
  const q = typed.toLowerCase()
  return list
    .filter((e) => e.name.toLowerCase().includes(q) && !(skipExact && e.name.toLowerCase() === q))
    .slice(0, 8)
}

export default function InsuredTab({
  quotation,
  vessels: _vessels = [],
  showSuccess,
  showError,
  updateField
}: {
  quotation: Quotation
  vessels?: Vessel[]
  showSuccess: (m: string) => void
  showError: (m: string) => void
  updateField: (f: string, v: unknown) => void
}): React.JSX.Element {
  void _vessels
  const [assureds, setAssureds] = useState<QuotationAssured[]>([])
  const [roles, setRoles] = useState<AssuredRole[]>([])
  const [entities, setEntities] = useState<Entity[]>([])
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [groups, setGroups] = useState<QuotationAssuredGroup[]>([])
  const [addresses, setAddresses] = useState<EntityAddress[]>([])
  // The assureds of each vessel (by vessel id), with the address of their role
  const [vesselLinks, setVesselLinks] = useState<Record<string, VesselAssured[]>>({})
  const [newName, setNewName] = useState('')
  const [newRole, setNewRole] = useState('')
  const [newEntityId, setNewEntityId] = useState('')
  const [newVesselLabel, setNewVesselLabel] = useState('')
  const [newGroupId, setNewGroupId] = useState('')
  const [showNewRoleInput, setShowNewRoleInput] = useState(false)
  const [newRoleName, setNewRoleName] = useState('')
  const [newGroupName, setNewGroupName] = useState('')
  const [coInputValue, setCoInputValue] = useState(quotation.coName || '')
  const [customerType, setCustomerType] = useState<'broker' | 'direct' | ''>(
    quotation.customerType || ''
  )

  const loadData = async (): Promise<void> => {
    const [a, r, e, qv, g, addr] = await Promise.all([
      window.api.getQuotationAssureds(quotation.id),
      window.api.getAssuredRoles(),
      window.api.getEntities(),
      window.api.getQuotationVessels(quotation.id),
      window.api.getQuotationAssuredGroups(quotation.id),
      window.api.getEntityAddresses()
    ])
    const vesselIds = [...new Set(asArray(qv).flatMap((v) => (v.vesselId ? [v.vesselId] : [])))]
    const links = await Promise.all(
      vesselIds.map(async (id) => [id, asArray(await window.api.getVesselAssureds(id))] as const)
    )
    setAddresses(asArray(addr))
    setVesselLinks(Object.fromEntries(links))
    setAssureds(Array.isArray(a) ? a : [])
    setRoles(Array.isArray(r) ? r : [])
    setEntities(Array.isArray(e) ? e : [])
    setQVessels(Array.isArray(qv) ? qv : [])
    setGroups(Array.isArray(g) ? g : [])
  }

  // Initial load, once on mount (loadData reads the latest props).
  const loadOnMount = useEffectEvent(loadData)
  useEffect(() => {
    void (async () => {
      await loadOnMount()
    })()
  }, [])

  const handleAddAssured = async (): Promise<void> => {
    const name = newName.trim()
    if (!name) return
    // The full name typed instead of picked is the same company
    const entityId =
      newEntityId || entities.find((e) => e.name.trim().toLowerCase() === name.toLowerCase())?.id
    try {
      await window.api.addQuotationAssured({
        quotationId: quotation.id,
        entityId: entityId || undefined,
        name,
        role: newRole || undefined,
        vesselLabel: newVesselLabel || undefined,
        groupId: newGroupId || undefined,
        order: assureds.length
      })
      setNewName('')
      setNewRole('')
      setNewEntityId('')
      setNewVesselLabel('')
      setNewGroupId('')
      showSuccess('Assured added')
      loadData()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add assured')
    }
  }

  // Not known yet: "TBA" with the role chosen beside it (without one, the owner)
  const handleAddTba = async (): Promise<void> => {
    const role = newRole || roles.find((r) => /^registered owner/i.test(r.name))?.name
    try {
      await window.api.addQuotationAssured({
        quotationId: quotation.id,
        name: 'TBA',
        role,
        vesselLabel: newVesselLabel || undefined,
        groupId: newGroupId || undefined,
        order: assureds.length
      })
      setNewRole('')
      showSuccess(role ? `TBA added as ${role}` : 'TBA added')
      loadData()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add TBA')
    }
  }

  const handleCreateRole = async (): Promise<void> => {
    if (!newRoleName.trim()) return
    try {
      const created = await window.api.addAssuredRole({ name: newRoleName.trim() })
      await loadData()
      setNewRole(created.name)
      setNewRoleName('')
      setShowNewRoleInput(false)
      showSuccess('Role created')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to create role')
    }
  }

  const handleDeleteAssured = async (id: string): Promise<void> => {
    if (!(await confirmDialog('Remove this assured from the quotation?'))) return
    await window.api.deleteQuotationAssured(id)
    showSuccess('Assured removed')
    loadData()
  }

  // The address each assured prints: the export's rule
  const directoryAddress = (a: QuotationAssured): EntityAddress | undefined => {
    const qv =
      qVessels.find((v) => v.vesselLabel === a.vesselLabel) ||
      (qVessels.length === 1 ? qVessels[0] : undefined)
    return quotedAddress(a, (qv?.vesselId && vesselLinks[qv.vesselId]) || [], addresses)
  }
  const addressText = (a: QuotationAssured): string =>
    a.entityId ? formatEntityAddress(directoryAddress(a)) : formatAddressLines(a.addressText || '')

  const saveAddress = async (
    a: QuotationAssured,
    value: { addressId?: string; text?: string }
  ): Promise<boolean> => {
    try {
      let update: { addressId?: string; addressText?: string } = { addressId: value.addressId }
      if (value.text !== undefined) {
        if (a.entityId) {
          const added = await window.api.addEntityAddress({
            entityId: a.entityId,
            label: a.role || 'Address',
            addressLine1: value.text
          })
          update = { addressId: added.id }
        } else update = { addressText: value.text }
      }
      await window.api.updateQuotationAssured(a.id, update)
      await loadData()
      showSuccess(
        value.text === ''
          ? 'Address removed'
          : quotation.showAddresses
            ? 'Address saved'
            : 'Address saved. Tick "Print addresses" to print it on the quotation'
      )
      return true
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save the address')
      return false
    }
  }

  // "Print addresses" is on: who prints without one
  const withoutAddress = quotation.showAddresses
    ? [...new Set(assureds.filter((a) => !addressText(a) && !isTba(a.name)).map((a) => a.name))]
    : []
  const brokerWithoutAddress =
    !!quotation.showAddresses &&
    !!quotation.coName &&
    !addresses.some((x) => x.entityId === quotation.customerEntityId)

  const handleUpdateVesselLabel = async (id: string, label: string): Promise<void> => {
    await window.api.updateQuotationAssured(id, { vesselLabel: label || undefined })
    loadData()
  }

  // Drag an assured by its handle (or Up / Down on it). One order for all of them: in the group
  // and vessel views a row moves next to the row it is dropped on
  const handleMove = async (from: number, to: number): Promise<void> => {
    const newOrder = moveInArray(assureds, from, to)
    setAssureds(newOrder)
    await window.api.reorderQuotationAssureds(newOrder.map((a) => a.id))
  }
  const sort = useDragSort(assureds.length, (from, to) => void handleMove(from, to))

  const handleAddGroup = async (defaultName?: string): Promise<void> => {
    const name = defaultName || newGroupName.trim()
    if (!name) return
    try {
      const result = await window.api.addQuotationAssuredGroup(quotation.id, name)
      if (result && !('error' in result && result.error)) {
        setGroups((prev) => [...prev, result])
        setNewGroupName('')
        showSuccess('Group added')
      } else {
        showError('Failed to add group')
      }
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add group')
    }
  }

  const handleChangeGroup = async (assuredId: string, groupId: string | null): Promise<void> => {
    await window.api.updateQuotationAssured(assuredId, { groupId: groupId || undefined })
    loadData()
  }

  const saveCoName = (val: string): void => {
    updateField('coName', val || null)
    // Try to match to an entity for customerEntityId
    const matched = entities.find((e) => e.name.toLowerCase().trim() === val.toLowerCase().trim())
    if (matched) {
      updateField('customerEntityId', matched.id)
      if (!customerType) {
        setCustomerType('broker')
        updateField('customerType', 'broker')
      }
    } else {
      updateField('customerEntityId', null)
    }
  }

  const renderAssuredRow = (a: QuotationAssured): React.JSX.Element => {
    const i = assureds.indexOf(a)
    return (
      <div
        key={a.id}
        {...sort.rowProps(i)}
        style={{
          padding: '8px 12px',
          borderRadius: '8px',
          border: '1px solid var(--table-border)',
          marginBottom: '6px',
          display: 'flex',
          gap: '8px',
          alignItems: 'center'
        }}
      >
        <DragHandle {...sort.handleProps(i, `Move ${a.name}`)} />
        {groups.length > 0 && (
          <select
            value={a.groupId || ''}
            onChange={(e) => handleChangeGroup(a.id, e.target.value || null)}
            style={{
              padding: '3px 6px',
              borderRadius: '5px',
              fontSize: '0.72rem',
              background: 'rgba(var(--accent-primary-rgb), 0.08)',
              color: 'var(--accent-primary)',
              border: '1px solid rgba(var(--accent-primary-rgb), 0.2)',
              maxWidth: '100px'
            }}
          >
            <option value="">—</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
        {qVessels.length > 1 && quotation.quotationTypeCode !== 'C' && (
          <select
            value={a.vesselLabel || ''}
            onChange={(e) => handleUpdateVesselLabel(a.id, e.target.value)}
            style={{
              padding: '3px 6px',
              borderRadius: '5px',
              fontSize: '0.75rem',
              fontWeight: 700,
              background: 'rgba(var(--accent-primary-rgb), 0.1)',
              color: 'var(--accent-primary)',
              border: '1px solid rgba(var(--accent-primary-rgb), 0.3)',
              minWidth: '52px'
            }}
          >
            <option value="">—</option>
            {qVessels.map((v) => (
              <option key={v.id} value={v.vesselLabel}>
                {v.vesselLabel}
              </option>
            ))}
          </select>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{a.name}</div>
          {!isTba(a.name) && (
            <AssuredAddress
              assured={a}
              text={addressText(a)}
              currentId={directoryAddress(a)?.id}
              addresses={addresses.filter((x) => x.entityId === a.entityId)}
              missing={!!quotation.showAddresses}
              onPick={(addressId) => saveAddress(a, { addressId })}
              onType={(text) => saveAddress(a, { text })}
            />
          )}
        </div>
        {a.role && (
          <span
            style={{
              fontSize: '0.8rem',
              padding: '2px 8px',
              borderRadius: '8px',
              background: 'rgba(var(--accent-primary-rgb), 0.1)',
              color: 'var(--accent-primary)'
            }}
          >
            {a.role}
          </span>
        )}
        <div style={{ display: 'flex', gap: '2px' }}>
          <button
            title="Delete"
            aria-label="Delete"
            onClick={() => handleDeleteAssured(a.id)}
            className="btn-secondary"
            style={{ padding: '4px', color: 'var(--danger)' }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        Define the insured parties. Set the C/O Broker if applicable, then add assureds in the order
        they should appear in the quotation.
      </p>
      {/* Customer / Broker */}
      <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>Customer / Broker</h3>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
        {(['broker', 'direct'] as const).map((ct) => (
          <button
            key={ct}
            type="button"
            onClick={() => {
              setCustomerType(ct)
              updateField('customerType', ct)
            }}
            style={{
              padding: '5px 14px',
              borderRadius: '6px',
              fontSize: '0.82rem',
              fontWeight: customerType === ct ? 600 : 400,
              border:
                customerType === ct
                  ? '1.5px solid var(--accent-primary)'
                  : '1px solid var(--input-border)',
              background:
                customerType === ct ? 'rgba(var(--accent-primary-rgb), 0.1)' : 'transparent',
              color: customerType === ct ? 'var(--accent-primary)' : 'var(--text-secondary)',
              cursor: 'pointer',
              textTransform: 'capitalize'
            }}
          >
            {ct}
          </button>
        ))}
      </div>
      <div style={{ position: 'relative', maxWidth: '420px', marginBottom: '28px' }}>
        <Combobox
          aria-label={customerType === 'direct' ? 'Customer' : 'Broker'}
          value={coInputValue}
          onInputChange={setCoInputValue}
          options={entities}
          filter={(list, typed) => matchEntities(list, typed)}
          getKey={(e) => e.id}
          getLabel={(e) => e.name}
          getDetail={(e) => `(${e.type})`}
          onSelect={(e) => {
            setCoInputValue(e.name)
            updateField('coName', e.name)
            updateField('customerEntityId', e.id)
            if (!customerType) {
              setCustomerType('broker')
              updateField('customerType', 'broker')
            }
          }}
          onBlur={(text) => saveCoName(text)}
          // Free text: Enter keeps the typed name, Down / Up pick from the Directory
          autoHighlight={false}
          minChars={1}
          hideWhenEmpty
          placeholder={
            customerType === 'direct'
              ? 'Search customer or type a name...'
              : 'Search broker or type a name...'
          }
          inputStyle={{ paddingRight: '44px' }}
        />
        <CaseToggleBtn
          value={coInputValue}
          onChange={(v) => {
            setCoInputValue(v)
            saveCoName(v)
          }}
        />
      </div>

      {/* Assured Groups — collapsed by default, auto-expands when groups exist */}
      {groups.length > 0 ? (
        <div
          style={{
            marginBottom: '20px',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid var(--table-border)'
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '8px'
            }}
          >
            <span className="field-label">Groups</span>
          </div>
          {groups.map((g, i) => (
            <div
              key={g.id}
              style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '4px' }}
            >
              <span
                style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', minWidth: '18px' }}
              >
                {i + 1}.
              </span>
              <input
                value={g.name}
                onChange={(e) =>
                  setGroups((prev) =>
                    prev.map((gg) => (gg.id === g.id ? { ...gg, name: e.target.value } : gg))
                  )
                }
                onBlur={(e) =>
                  window.api.updateQuotationAssuredGroup(g.id, { name: e.target.value })
                }
                style={{
                  flex: 1,
                  padding: '5px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--input-border)',
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  textTransform: 'uppercase'
                }}
              />
              <button
                title="Delete"
                aria-label="Delete"
                onClick={async () => {
                  if (!(await confirmDialog('Delete this group?'))) return
                  await window.api.deleteQuotationAssuredGroup(g.id)
                  showSuccess('Group deleted')
                  loadData()
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--danger)',
                  padding: '4px'
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '6px' }}>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newGroupName.trim()) {
                  handleAddGroup()
                }
              }}
              placeholder="Add group..."
              style={{
                flex: 1,
                padding: '5px 8px',
                borderRadius: '6px',
                border: '1px dashed var(--input-border)',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.82rem'
              }}
            />
            <button
              title={!newGroupName.trim() ? 'Type a name first' : 'Add'}
              aria-label="Add"
              onClick={() => handleAddGroup()}
              disabled={!newGroupName.trim()}
              className="btn-secondary"
              style={{
                padding: '4px 10px',
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <Plus size={12} />
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={async () => {
            const result = await window.api.addQuotationAssuredGroup(quotation.id, 'ASSURED')
            if (result && !('error' in result && result.error)) {
              setGroups([result])
              showSuccess('Group added — assign assureds to groups using the dropdown')
            }
          }}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--text-secondary)',
            fontSize: '0.78rem',
            padding: '0 0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <Plus size={12} /> Organize into groups (e.g. Assured / Co-Assured)
        </button>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '14px'
        }}
      >
        <h3 style={{ fontSize: '1rem', margin: 0 }}>Assureds</h3>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.82rem',
            marginLeft: 'auto',
            marginRight: '12px',
            cursor: 'pointer'
          }}
          title="Prints the address shown under each assured, and the broker's address from the Directory"
        >
          <input
            type="checkbox"
            checked={!!quotation.showAddresses}
            onChange={(e) => updateField('showAddresses', e.target.checked)}
          />
          Print addresses
        </label>
        <button
          onClick={() => {
            loadData()
            showSuccess('Assured details refreshed')
          }}
          className="btn-secondary"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '0.78rem',
            padding: '5px 10px'
          }}
          title="Refresh assured details"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>
      {(withoutAddress.length > 0 || brokerWithoutAddress) && (
        <p style={{ fontSize: '0.8rem', color: 'var(--warning)', margin: '0 0 12px' }}>
          {[
            withoutAddress.length > 0 && `No address to print: ${withoutAddress.join(', ')}`,
            brokerWithoutAddress && `${quotation.coName} has no address in the Directory`
          ]
            .filter(Boolean)
            .join('; ')}
        </p>
      )}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          marginBottom: '8px',
          flexWrap: 'wrap',
          alignItems: 'flex-end'
        }}
      >
        <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
          <Combobox
            aria-label="Assured name"
            value={newName}
            onInputChange={(t) => {
              setNewName(t)
              setNewEntityId('')
            }}
            options={entities}
            filter={(list, typed) => matchEntities(list, typed, true)}
            getKey={(e) => e.id}
            getLabel={(e) => e.name}
            getDetail={(e) => `(${e.type})`}
            onSelect={(e) => {
              setNewName(e.name)
              setNewEntityId(e.id)
            }}
            // Free text: Enter adds the typed name (or the picked entity), Down / Up pick
            autoHighlight={false}
            minChars={1}
            hideWhenEmpty
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAddAssured()
            }}
            placeholder="Search entity or type a new assured name..."
            inputStyle={{ paddingRight: '44px' }}
          />
          <CaseToggleBtn value={newName} onChange={setNewName} />
        </div>
        {showNewRoleInput ? (
          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
            <input
              type="text"
              value={newRoleName}
              onChange={(e) => setNewRoleName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateRole()
              }}
              placeholder="New role name"
              style={{ width: '140px' }}
              autoFocus
            />
            <button
              onClick={handleCreateRole}
              className="btn-primary"
              style={{ padding: '6px 10px', fontSize: '0.8rem' }}
            >
              Save
            </button>
            <button
              title="Cancel"
              aria-label="Cancel"
              onClick={() => {
                setShowNewRoleInput(false)
                setNewRoleName('')
              }}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                padding: '4px'
              }}
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <select
            value={newRole}
            onChange={(e) => {
              if (e.target.value === '__new__') {
                setShowNewRoleInput(true)
                setNewRole('')
              } else setNewRole(e.target.value)
            }}
            style={{ minWidth: '140px' }}
          >
            <option value="">Role</option>
            {roles.map((r) => (
              <option key={r.id} value={r.name}>
                {r.name}
              </option>
            ))}
            <option value="__new__">+ Create new role…</option>
          </select>
        )}
        {qVessels.length > 0 && (
          <select value={newVesselLabel} onChange={(e) => setNewVesselLabel(e.target.value)}>
            <option value="">All vessels</option>
            {qVessels.map((v) => (
              <option key={v.id} value={v.vesselLabel}>
                {v.vesselLabel}
              </option>
            ))}
          </select>
        )}
        {groups.length > 0 && (
          <select value={newGroupId} onChange={(e) => setNewGroupId(e.target.value)}>
            <option value="">No group</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={handleAddAssured}
          className="btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <Plus size={16} /> Add
        </button>
        <button
          type="button"
          onClick={() => void handleAddTba()}
          className="btn-secondary"
          title="Adds TBA with the role chosen (Registered Owners when none is). It prints as TBA and is never added to the Directory"
        >
          TBA
        </button>
      </div>

      <div style={{ marginTop: '14px' }}>
        {groups.length > 0 ? (
          /* Group-based view */
          <>
            {groups.map((g) => {
              const groupAssureds = assureds.filter((a) => a.groupId === g.id)
              return (
                <div key={g.id} style={{ marginBottom: '16px' }}>
                  <div
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--accent-primary)',
                      letterSpacing: '0.05em',
                      marginBottom: '6px',
                      paddingBottom: '4px',
                      borderBottom: '1px solid var(--table-border)'
                    }}
                  >
                    {g.name}
                  </div>
                  {groupAssureds.map((a) => renderAssuredRow(a))}
                  {groupAssureds.length === 0 && (
                    <p
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-secondary)',
                        fontStyle: 'italic',
                        padding: '4px 0'
                      }}
                    >
                      No assureds in this group.
                    </p>
                  )}
                </div>
              )
            })}
            {assureds.filter((a) => !a.groupId).length > 0 && (
              <div style={{ marginBottom: '16px' }}>
                <div
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary)',
                    letterSpacing: '0.05em',
                    marginBottom: '6px',
                    paddingBottom: '4px',
                    borderBottom: '1px solid var(--table-border)'
                  }}
                >
                  Ungrouped
                </div>
                {assureds.filter((a) => !a.groupId).map((a) => renderAssuredRow(a))}
              </div>
            )}
          </>
        ) : qVessels.length > 1 ? (
          /* Vessel-based view (multi-vessel, no groups) */
          <>
            {qVessels.map((qv) => {
              const vesselAssureds = assureds.filter((a) => a.vesselLabel === qv.vesselLabel)
              if (vesselAssureds.length === 0) return null
              return (
                <div key={qv.id} style={{ marginBottom: '16px' }}>
                  <div
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--accent-primary)',
                      letterSpacing: '0.05em',
                      marginBottom: '6px',
                      paddingBottom: '4px',
                      borderBottom: '1px solid var(--table-border)'
                    }}
                  >
                    {qv.vesselLabel} — {(qv.name || qv.vesselLabel).toUpperCase()}
                  </div>
                  {vesselAssureds.map((a) => renderAssuredRow(a))}
                </div>
              )
            })}
            {assureds.filter((a) => !a.vesselLabel).length > 0 && (
              <div style={{ marginBottom: '16px' }}>
                <div
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    color: 'var(--text-secondary)',
                    letterSpacing: '0.05em',
                    marginBottom: '6px',
                    paddingBottom: '4px',
                    borderBottom: '1px solid var(--table-border)'
                  }}
                >
                  All Vessels
                </div>
                {assureds.filter((a) => !a.vesselLabel).map((a) => renderAssuredRow(a))}
              </div>
            )}
          </>
        ) : (
          /* Flat list (single vessel, no groups) */
          assureds.map((a) => renderAssuredRow(a))
        )}
        {assureds.length === 0 && (
          <p style={{ color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.85rem' }}>
            No assureds added yet. Add manually or go to the Vessel tab to import from a vessel.
          </p>
        )}
      </div>
    </div>
  )
}
