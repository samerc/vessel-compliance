import { docTypeApplies, type EntityType } from '../../../shared/entityTypes'
import React, { useState, useEffect, useEffectEvent, useRef } from 'react'
import MovedFiles from './MovedFiles'
import {
  Building2,
  User,
  Loader2,
  Pencil,
  Save,
  Trash2,
  Upload,
  FolderOpen,
  Plus,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  UserCheck,
  Mail,
  Phone,
  Hash,
  ChevronRight,
  ChevronDown,
  History
} from 'lucide-react'
import {
  Entity,
  EntityUBO,
  SanctionsMatch,
  EntityAddress,
  EntityDocumentType,
  EntityDocument,
  DocumentHistoryEntry
} from '../../../shared/types'
import { OfacService } from '../services/OfacService'
import { useToast } from '../contexts/ToastContext'
import { useTheme } from '../contexts/ThemeContext'
import { useAuth } from '../contexts/AuthContext'
import SanctionsModal from './SanctionsModal'
import EntityBusinessSection from './EntityBusinessSection'
import { CaseToggleBtn } from './CaseToggle'
import MissingFilePath from './MissingFilePath'
import DocumentHistoryModal from './DocumentHistoryModal'
import { confirmDialog } from './DialogHost'
import { Badge, SanctionsBadge, Field, InlineEdit } from './ui'
import { localTodayISO } from '../../../shared/renewal'
import { formatDate } from '../utils/dateUtils'
import { ok, isIpcError } from '../utils/ipc'
import { askVesselFolder } from '../utils/vesselFolder'
import { decideSanctionsSubject, recheckUpdate } from '../utils/sanctionsDecision'

interface EntityEditPanelProps {
  /** The entity being edited (entity-level fields only — vessel-specific bits stay in the parent). */
  entityId: string
  /** Whether the current user may modify this entity (parent supplies its own permission gate). */
  canManage: boolean
  /** Called after any mutation so the parent can refresh its own aggregate lists / counts / badges. */
  onChanged: () => void
  /** Show the per-policy-type commission override editor (default true). */
  showCommissions?: boolean
  /**
   * Controlled edit mode for the core fields. When provided, the parent owns the state and
   * supplies the Edit trigger (e.g. a button in its own header). When omitted, the panel
   * manages it internally.
   */
  editing?: boolean
  onEditingChange?: (v: boolean) => void
  /** Leave out the Business section (the Directory shows it in its own tab) */
  hideBusiness?: boolean
  /** Opened from this vessel: papers go to its folder, and the address used there is chosen */
  vessel?: { id: string; name: string }
  /** The address chosen for the assured's role on the vessel (null = none) */
  usedAddressId?: string | null
  onUseAddress?: (addressId: string) => Promise<void>
}

/**
 * Shared entity editor used by BOTH the Entity Directory slide-in panel and the vessel
 * Assured tab panel, so the two surfaces stay identical. Self-contained: it loads its own
 * data for the given entity and calls `onChanged` after every mutation.
 *
 * Covers every ENTITY-LEVEL capability: core fields, sanctions, documents, addresses CRUD,
 * commission overrides, and full UBO management. Vessel-specific pieces (assured role,
 * assigning an address to the vessel_assured link) remain in the parent.
 */
export default function EntityEditPanel({
  entityId,
  canManage,
  onChanged,
  showCommissions = true,
  editing,
  onEditingChange,
  hideBusiness = false,
  vessel,
  usedAddressId,
  onUseAddress
}: EntityEditPanelProps): React.JSX.Element | null {
  const { showError, showSuccess, showToast } = useToast()
  const { theme } = useTheme()
  const isLight = theme === 'light' || theme === 'aurora'
  const { hasPermission } = useAuth()
  const canUploadDocs = hasPermission('documents:upload')
  const accentBg = 'var(--accent-tint)'

  // ── Data ─────────────────────────────────────────────────────────────────────
  const [entities, setEntities] = useState<Entity[]>([])
  const [entity, setEntity] = useState<Entity | null>(null)
  const [docTypes, setDocTypes] = useState<EntityDocumentType[]>([])
  const [docs, setDocs] = useState<EntityDocument[]>([])
  // Physical file-existence per entity_document id (false = path stored but file missing on disk)
  const [fileStatus, setFileStatus] = useState<Record<string, boolean>>({})
  // Earlier files of this entity's and its UBOs' documents
  const [docHistory, setDocHistory] = useState<DocumentHistoryEntry[]>([])
  const [docHistoryFor, setDocHistoryFor] = useState<{
    entityId: string
    typeId: string
    name: string
  } | null>(null)
  const [addresses, setAddresses] = useState<EntityAddress[]>([])
  const [ubos, setUbos] = useState<EntityUBO[]>([])
  const [commissions, setCommissions] = useState<
    { policyTypeId: string; commissionPercent: number }[]
  >([])
  // Saved override per policy type when its input got focus, restored if the save fails
  const commSavedRef = useRef<Record<string, number | undefined>>({})
  const [policyTypes, setPolicyTypes] = useState<{ id: string; name: string; code: string }[]>([])
  const [commDefaults, setCommDefaults] = useState<Record<string, number>>({})

  // ── Core fields edit (controlled by parent when `editing` prop is supplied) ──────
  const [editingInternal, setEditingInternal] = useState(false)
  const editingCore = editing !== undefined ? editing : editingInternal
  const setEditingCore = (v: boolean): void => {
    if (onEditingChange) onEditingChange(v)
    else setEditingInternal(v)
  }
  const [commOpen, setCommOpen] = useState(false)
  const [form, setForm] = useState<{
    name: string
    type: EntityType
    identifier: string
    email: string
    phone: string
  }>({ name: '', type: 'company', identifier: '', email: '', phone: '' })
  const [savingCore, setSavingCore] = useState(false)
  // A UBO edited in its own card (UBOs are entities too: the change shows wherever it is used)
  const [uboEdit, setUboEdit] = useState<{
    id: string
    name: string
    type: EntityType
    identifier: string
    email: string
    phone: string
  } | null>(null)
  const [savingUbo, setSavingUbo] = useState(false)

  // ── Sanctions ───────────────────────────────────────────────────────────────────
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [sanctionsModal, setSanctionsModal] = useState<{
    show: boolean
    searchedName: string
    matches: SanctionsMatch[]
    entityId?: string
  }>({ show: false, searchedName: '', matches: [] })

  // ── Address ─────────────────────────────────────────────────────────────────────
  const [showAddAddress, setShowAddAddress] = useState(false)
  const [editingAddress, setEditingAddress] = useState<EntityAddress | null>(null)
  const [addrForm, setAddrForm] = useState({
    label: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    country: '',
    postalCode: ''
  })

  // ── UBO ───────────────────────────────────────────────────────────────────────
  const [newUBOName, setNewUBOName] = useState('')
  const [newUBOType, setNewUBOType] = useState<'company' | 'person'>('person')
  const [newUBOIdentifier, setNewUBOIdentifier] = useState('')
  const [newUBOEmail, setNewUBOEmail] = useState('')
  const [newUBOPhone, setNewUBOPhone] = useState('')
  const [selectedUBOId, setSelectedUBOId] = useState<string | null>(null)
  const [isAddingUBO, setIsAddingUBO] = useState(false)

  // ── Load ───────────────────────────────────────────────────────────────────────
  const loadEntityData = async (): Promise<void> => {
    try {
      const [ents, dts, allDocs, addrs, allUbos] = await Promise.all([
        window.api.getEntities(),
        window.api.getEntityDocumentTypes(),
        window.api.getEntityDocuments(),
        window.api.getEntityAddresses(entityId),
        window.api.getEntityUBOs()
      ])
      const entList = Array.isArray(ents) ? ents : []
      setEntities(entList)
      setEntity(entList.find((e) => e.id === entityId) || null)
      setDocTypes(Array.isArray(dts) ? dts.filter((t) => t.isActive) : [])
      const safeDocs = Array.isArray(allDocs) ? allDocs : []
      const safeUbos = Array.isArray(allUbos) ? allUbos : []
      setDocs(safeDocs)
      setAddresses(Array.isArray(addrs) ? addrs : [])
      setUbos(safeUbos)

      // Verify files physically exist on disk (a stored path may point to a deleted/moved file).
      // Only check this entity's docs + its UBOs' docs to bound the number of fs calls.
      const relevantEntityIds = new Set<string>([
        entityId,
        ...safeUbos.filter((u) => u.assuredEntityId === entityId).map((u) => u.uboEntityId)
      ])
      const fstatus: Record<string, boolean> = {}
      const withFile = safeDocs.filter((d) => d.filePath && relevantEntityIds.has(d.entityId))
      try {
        const exists = await window.api.fsExistsMany(withFile.map((d) => d.filePath!))
        if (Array.isArray(exists))
          withFile.forEach((d, i) => {
            fstatus[d.id] = exists[i]
          })
      } catch {
        /* unknown = shown as present */
      }
      setFileStatus(fstatus)
      try {
        const hist = await window.api.docHistoryList('entity', [...relevantEntityIds])
        setDocHistory(Array.isArray(hist) ? hist : [])
      } catch {
        setDocHistory([])
      }
    } catch {
      /* ignore */
    }
    if (showCommissions) {
      try {
        const [co, pt, cd] = await Promise.all([
          window.api.commissionGetOverrides(entityId),
          window.api.getQuotationTypes(),
          window.api.commissionGetDefaults()
        ])
        setCommissions(
          Array.isArray(co)
            ? co.map((o) => ({
                policyTypeId: o.policyTypeId,
                commissionPercent: o.commissionPercent
              }))
            : []
        )
        if (Array.isArray(pt))
          setPolicyTypes(pt.map((t) => ({ id: t.id, name: t.name, code: t.code })))
        if (Array.isArray(cd)) {
          const m: Record<string, number> = {}
          for (const d of cd) m[d.policyTypeId] = d.commissionPercent
          setCommDefaults(m)
        }
      } catch {
        /* ignore */
      }
    }
  }

  // On (re)selecting an entity: close any open editors, then load its data
  const resetForEntity = useEffectEvent((): void => {
    setEditingCore(false)
    setShowAddAddress(false)
    setEditingAddress(null)
    setNewUBOName('')
    setSelectedUBOId(null)
  })
  const loadForEntity = useEffectEvent(loadEntityData)
  useEffect(() => {
    const run = async (): Promise<void> => {
      resetForEntity()
      await loadForEntity()
    }
    void run()
  }, [entityId])

  // Reload the panel's own data AND notify the parent to refresh aggregate lists.
  const refresh = (): void => {
    loadEntityData()
    onChanged()
  }

  // Populate the edit form from the entity whenever edit mode is (re)entered — the Edit
  // trigger lives in the parent's header, so this seeds the form for controlled editing.
  const [prevEditingCore, setPrevEditingCore] = useState(editingCore)
  if (editingCore !== prevEditingCore) {
    setPrevEditingCore(editingCore)
    if (editingCore && entity) {
      setForm({
        name: entity.name,
        type: entity.type,
        identifier: entity.identifier || '',
        email: entity.email || '',
        phone: entity.phone || ''
      })
    }
  }

  // ── Core field handlers ─────────────────────────────────────────────────────────
  const handleSaveCore = async (): Promise<void> => {
    if (!entity || !form.name.trim()) return
    setSavingCore(true)
    try {
      await window.api.updateEntity(entity.id, {
        name: form.name.trim(),
        type: form.type,
        identifier: form.identifier.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined
      })
      showSuccess('Entity updated')
      setEditingCore(false)
      refresh()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to update entity')
    } finally {
      setSavingCore(false)
    }
  }

  const handleSaveUbo = async (): Promise<void> => {
    if (!uboEdit || !uboEdit.name.trim()) return
    setSavingUbo(true)
    try {
      await window.api.updateEntity(uboEdit.id, {
        name: uboEdit.name.trim(),
        type: uboEdit.type,
        identifier: uboEdit.identifier.trim() || undefined,
        email: uboEdit.email.trim() || undefined,
        phone: uboEdit.phone.trim() || undefined
      })
      showSuccess('UBO updated')
      setUboEdit(null)
      refresh()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to update the UBO')
    } finally {
      setSavingUbo(false)
    }
  }

  // ── Sanctions handlers ──────────────────────────────────────────────────────────
  const handleOfacRecheck = async (ent: Entity): Promise<void> => {
    setCheckingId(ent.id)
    try {
      const result = await OfacService.checkSanctions(ent.name)
      const autoMark = result.autoMarkCleanOnCheck ?? true
      if (result.status !== 'CLEARED' || autoMark) {
        await window.api.updateEntity(ent.id, recheckUpdate(ent.ofacStatus, result))
        refresh()
      } else {
        showSuccess('Sanctions check complete: no matches found above threshold')
      }
      if (result.matchFound && result.matches.length > 0) {
        setSanctionsModal({
          show: true,
          searchedName: ent.name,
          matches: result.matches,
          entityId: ent.id
        })
      }
    } catch (error) {
      showError(
        (error instanceof Error && error.message) || 'Sanctions check failed. Please try again.'
      )
    } finally {
      setCheckingId(null)
    }
  }

  const handleViewPotentialMatch = async (ent: Entity): Promise<void> => {
    setCheckingId(ent.id)
    try {
      const result = await OfacService.checkSanctions(ent.name)
      if (result.matches.length > 0) {
        setSanctionsModal({
          show: true,
          searchedName: ent.name,
          matches: result.matches,
          entityId: ent.id
        })
      }
    } catch (error) {
      showError(
        (error instanceof Error && error.message) ||
          'Failed to load sanctions data. Please try again.'
      )
    } finally {
      setCheckingId(null)
    }
  }

  // Clear / Confirm match from the sanctions modal: the same path as the Compliance Center
  // (reason kept, pending results decided, cleared entries remembered)
  const decideFromModal = async (
    decision: 'cleared' | 'sanctioned',
    note: string
  ): Promise<void> => {
    try {
      await decideSanctionsSubject(sanctionsModal, decision, note, sanctionsModal.matches)
      showSuccess(
        `${sanctionsModal.searchedName} marked ${decision === 'cleared' ? 'cleared' : 'sanctioned'}`
      )
      setSanctionsModal({ show: false, searchedName: '', matches: [] })
      refresh()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save the decision')
    }
  }
  const handleMarkClean = (note: string): Promise<void> => decideFromModal('cleared', note)
  const handleConfirmMatch = (note: string): Promise<void> => decideFromModal('sanctioned', note)

  // ── Document handlers ───────────────────────────────────────────────────────────
  // From a vessel the paper is moved to the vessel folder; from the Directory it stays in place
  const linkPaper = async (
    eId: string,
    documentTypeId: string,
    filePath: string,
    label: string
  ): Promise<void> => {
    const validation = await window.api.fileTypesValidateFile(filePath)
    if (!validation.valid) {
      showError(`File rejected: ${validation.reason}`)
      return
    }
    let renameError: string | undefined
    if (vessel) {
      const folder = await askVesselFolder(vessel)
      if (!folder) return
      const [result] = await window.api.fileEntityDocuments(vessel.id, folder, eId, [
        { path: filePath, documentTypeId, expiryDate: null }
      ])
      if (!result?.ok) {
        showError(result?.error || `Failed to upload ${label}`)
        return
      }
      renameError = result.renameError
    } else
      renameError = (
        await window.api.upsertEntityDocument({ entityId: eId, documentTypeId, filePath })
      )?.renameError
    if (renameError) showToast(renameError, 'warning')
    else showSuccess(`${label} uploaded successfully`)
    refresh()
  }

  const handleClickUploadDoc = async (
    eId: string,
    documentTypeId: string,
    label: string
  ): Promise<void> => {
    try {
      const filePath = await window.api.dialogOpenFileAny()
      if (!filePath) return
      await linkPaper(eId, documentTypeId, filePath, label)
    } catch (error) {
      showError((error instanceof Error && error.message) || `Failed to upload ${label}`)
    }
  }

  const handleDropEntityDoc = async (
    e: React.DragEvent,
    eId: string,
    documentTypeId: string
  ): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    const files = e.dataTransfer.files
    if (files.length === 0) return
    const label = docTypes.find((t) => t.id === documentTypeId)?.name || 'Document'
    try {
      // An Outlook attachment has no file on disk: on its way to the vessel folder it is saved first
      const filePath =
        window.api.getFilePath(files[0]) ||
        (vessel
          ? await window.api.docFilingStage(
              files[0].name,
              new Uint8Array(await files[0].arrayBuffer())
            )
          : '')
      if (!filePath) {
        showError('Save the attachment to a folder first, then drop it here')
        return
      }
      await linkPaper(eId, documentTypeId, filePath, label)
    } catch (error) {
      showError((error instanceof Error && error.message) || `Failed to upload ${label}`)
    }
  }

  const saveExpiry = async (
    eId: string,
    documentTypeId: string,
    date: string | null
  ): Promise<boolean> => {
    try {
      await window.api.updateEntityDocumentExpiry(eId, documentTypeId, date)
      refresh()
      return true
    } catch (error) {
      showError((error instanceof Error && error.message) || 'The expiry date was not saved')
      return false
    }
  }
  const expiryText = (date?: string | null): React.JSX.Element => {
    if (!date) return <span className="muted">Add expiry</span>
    const expired = date.slice(0, 10) < localTodayISO()
    return (
      <span style={{ color: expired ? 'var(--danger)' : 'var(--text-secondary)' }}>
        {expired ? 'Expired' : 'Expires'} {formatDate(date)}
      </span>
    )
  }

  const handleDeleteDoc = async (eId: string, documentTypeId: string): Promise<void> => {
    const name = docTypes.find((t) => t.id === documentTypeId)?.name || 'this document'
    const ok = await confirmDialog(`Unlink the file of ${name}? It stays in the earlier files.`, {
      title: 'Unlink File?',
      confirmLabel: 'Unlink'
    })
    if (!ok) return
    try {
      await window.api.deleteEntityDocument(eId, documentTypeId)
      showSuccess('Document removed')
      refresh()
    } catch (error) {
      showError((error instanceof Error && error.message) || 'Failed to remove document')
    }
  }

  // ── Address handlers ─────────────────────────────────────────────────────────────
  const resetAddrForm = (): void =>
    setAddrForm({
      label: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      country: '',
      postalCode: ''
    })

  const handleSaveAddress = async (): Promise<void> => {
    if (!entity || !addrForm.label.trim() || !addrForm.addressLine1.trim()) return
    try {
      if (editingAddress) {
        await window.api.updateEntityAddress(editingAddress.id, {
          label: addrForm.label.trim(),
          addressLine1: addrForm.addressLine1.trim(),
          addressLine2: addrForm.addressLine2.trim() || undefined,
          city: addrForm.city.trim() || undefined,
          country: addrForm.country.trim() || undefined,
          postalCode: addrForm.postalCode.trim() || undefined
        })
        showSuccess('Address updated')
      } else {
        const res = await window.api.addEntityAddress({
          entityId: entity.id,
          label: addrForm.label.trim(),
          addressLine1: addrForm.addressLine1.trim(),
          addressLine2: addrForm.addressLine2.trim() || undefined,
          city: addrForm.city.trim() || undefined,
          country: addrForm.country.trim() || undefined,
          postalCode: addrForm.postalCode.trim() || undefined
        })
        if (isIpcError(res)) {
          showError(res.message || 'Failed to add')
          return
        }
        // The first address chosen for this role on the vessel; another one is chosen with its button
        if (onUseAddress && !usedAddressId) await onUseAddress(res.id)
        else showSuccess('Address added')
      }
      setShowAddAddress(false)
      setEditingAddress(null)
      resetAddrForm()
      refresh()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to save address')
    }
  }

  const handleDeleteAddress = async (addrId: string): Promise<void> => {
    const sure = await confirmDialog(
      "Delete this address? Where it was chosen for a vessel, the company's first address is used instead.",
      { title: 'Delete address?', confirmLabel: 'Delete' }
    )
    if (!sure) return
    try {
      await window.api.deleteEntityAddress(addrId)
      showSuccess('Address deleted')
      refresh()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to delete address')
    }
  }

  const startEditAddress = (addr: EntityAddress): void => {
    setEditingAddress(addr)
    setAddrForm({
      label: addr.label,
      addressLine1: addr.addressLine1,
      addressLine2: addr.addressLine2 || '',
      city: addr.city || '',
      country: addr.country || '',
      postalCode: addr.postalCode || ''
    })
    setShowAddAddress(true)
  }

  // ── UBO handlers ────────────────────────────────────────────────────────────────
  const handleAddUBO = async (): Promise<void> => {
    if (!entity || !newUBOName.trim()) return
    setIsAddingUBO(true)
    try {
      let uboEntityId = selectedUBOId
      if (!uboEntityId) {
        const scan = await OfacService.checkNewRecord(newUBOName)
        if (scan.warning) showError(scan.warning)
        const created = await window.api.addEntity({
          name: newUBOName,
          type: newUBOType,
          identifier: newUBOIdentifier,
          email: newUBOEmail,
          phone: newUBOPhone,
          ...scan.fields
        })
        uboEntityId = created.id
      }
      ok(await window.api.addEntityUBO({ assuredEntityId: entity.id, uboEntityId }))
      setNewUBOName('')
      setNewUBOType('person')
      setNewUBOIdentifier('')
      setNewUBOEmail('')
      setNewUBOPhone('')
      setSelectedUBOId(null)
      showSuccess('UBO added successfully')
      refresh()
    } catch (error) {
      showError((error instanceof Error && error.message) || 'Failed to add UBO. Please try again.')
    } finally {
      setIsAddingUBO(false)
    }
  }

  const handleLinkExistingUBO = async (uboEntityId: string): Promise<void> => {
    if (!entity) return
    setIsAddingUBO(true)
    try {
      await window.api.addEntityUBO({ assuredEntityId: entity.id, uboEntityId })
      setNewUBOName('')
      setSelectedUBOId(null)
      showSuccess('UBO linked successfully')
      refresh()
    } catch (error) {
      showError((error instanceof Error && error.message) || 'Failed to link UBO.')
    } finally {
      setIsAddingUBO(false)
    }
  }

  const handleDeleteUBO = async (uboEntityId: string): Promise<void> => {
    if (!entity) return
    const ok = await confirmDialog('Are you sure you want to remove this UBO?', {
      title: 'Remove UBO?'
    })
    if (!ok) return
    try {
      await window.api.deleteEntityUBO({ assuredEntityId: entity.id, uboEntityId })
      showSuccess('UBO removed successfully')
      refresh()
    } catch (error) {
      showError((error instanceof Error && error.message) || 'Failed to remove UBO.')
    }
  }

  // ── Derived ─────────────────────────────────────────────────────────────────────
  const selectedUbos = entity
    ? (ubos
        .filter((u) => u.assuredEntityId === entity.id)
        .map((u) => entities.find((e) => e.id === u.uboEntityId))
        .filter(Boolean) as Entity[])
    : []
  const uboLinkedIds = new Set(selectedUbos.map((u) => u.id))
  const matchingUBOs = entities
    .filter(
      (ent) =>
        newUBOName &&
        ent.id !== entityId &&
        !uboLinkedIds.has(ent.id) &&
        ent.name.toLowerCase().includes(newUBOName.toLowerCase())
    )
    .slice(0, 8)

  const getDocScore = (eId: string, entityType: string): { have: number; total: number } => {
    const applicable = docTypes.filter(
      (t) => t.isRequired && docTypeApplies(t.entityScope, entityType)
    )
    const have = applicable.filter((t) =>
      docs.some(
        (d) =>
          d.entityId === eId &&
          d.documentTypeId === t.id &&
          d.filePath &&
          fileStatus[d.id] !== false
      )
    ).length
    return { have, total: applicable.length }
  }

  // ── Sub-components ──────────────────────────────────────────────────────────────
  const renderOfacBadge = (ent: Entity): React.JSX.Element => (
    <SanctionsBadge
      status={ent.ofacStatus}
      checking={checkingId === ent.id}
      checkedAt={ent.ofacCheckedAt}
      onReview={() => handleViewPotentialMatch(ent)}
      onRecheck={() => handleOfacRecheck(ent)}
    />
  )

  const renderDocRow = (ent: Entity): React.JSX.Element => {
    const docsForEnt = docs.filter((d) => d.entityId === ent.id)
    // A paper on file stays on the list when the type changed (a company made a broker)
    const applicable = docTypes.filter(
      (t) =>
        docTypeApplies(t.entityScope, ent.type) ||
        docsForEnt.some((d) => d.documentTypeId === t.id && d.filePath)
    )
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {applicable.map((dt) => {
          const doc = docsForEnt.find((d) => d.documentTypeId === dt.id)
          const hasFile = !!doc?.filePath
          // A stored path may point to a file that was since deleted/moved on disk.
          const fileExists = doc ? fileStatus[doc.id] !== false : true
          const onFile = hasFile && fileExists
          const fileMissing = hasFile && !fileExists
          const historyCount = docHistory.filter(
            (h) => h.ownerId === ent.id && h.documentTypeId === dt.id
          ).length
          const historyBtn =
            historyCount > 0 ? (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setDocHistoryFor({ entityId: ent.id, typeId: dt.id, name: dt.name })
                }}
                className="btn-secondary"
                style={{ padding: '3px 6px', fontSize: '0.7rem' }}
                title={`Earlier files (${historyCount})`}
              >
                <History size={10} />
              </button>
            ) : null
          return (
            <div
              key={dt.id}
              onDragOver={(ev) => ev.preventDefault()}
              onDrop={(ev) => handleDropEntityDoc(ev, ent.id, dt.id)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                background: onFile
                  ? isLight
                    ? 'rgba(0,140,70,0.06)'
                    : 'rgba(0,255,136,0.04)'
                  : isLight
                    ? 'rgba(200,0,0,0.04)'
                    : 'rgba(255,77,77,0.04)',
                border: onFile
                  ? isLight
                    ? '1px solid rgba(0,140,70,0.15)'
                    : '1px solid rgba(0,255,136,0.12)'
                  : isLight
                    ? '1px solid rgba(200,0,0,0.12)'
                    : '1px solid rgba(255,77,77,0.1)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              {onFile ? (
                <CheckCircle2 size={14} color="var(--success)" />
              ) : (
                <AlertTriangle size={14} color="var(--danger)" />
              )}
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: '0.82rem',
                  color: onFile ? 'var(--success)' : 'var(--danger)',
                  cursor: onFile ? 'pointer' : 'default'
                }}
                onClick={onFile ? () => window.api.fsOpen(doc!.filePath!) : undefined}
                title={fileMissing ? doc!.filePath! : undefined}
              >
                {dt.name}
                {fileMissing && (
                  <span style={{ fontSize: '0.7rem', fontWeight: 600, marginLeft: '6px' }}>
                    (file missing)
                  </span>
                )}
                {fileMissing && <MissingFilePath filePath={doc!.filePath!} />}
              </span>
              {hasFile && (canUploadDocs || doc!.expiryDate) && (
                <span style={{ fontSize: '0.76rem', whiteSpace: 'nowrap' }}>
                  {canUploadDocs ? (
                    <InlineEdit
                      kind="date"
                      label={`Expiry of ${dt.name}`}
                      value={doc!.expiryDate?.slice(0, 10) || ''}
                      onSave={(v) => saveExpiry(ent.id, dt.id, String(v || '') || null)}
                    >
                      {expiryText(doc!.expiryDate)}
                    </InlineEdit>
                  ) : (
                    expiryText(doc!.expiryDate)
                  )}
                </span>
              )}
              {hasFile ? (
                <div style={{ display: 'flex', gap: '4px' }}>
                  {historyBtn}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      window.api.shellShowItemInFolder(doc!.filePath!)
                    }}
                    className="btn-secondary"
                    style={{ padding: '3px 6px', fontSize: '0.7rem' }}
                    title="Open location"
                  >
                    <FolderOpen size={10} />
                  </button>
                  {canUploadDocs && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleClickUploadDoc(ent.id, dt.id, dt.name)
                      }}
                      className="btn-secondary"
                      style={{ padding: '3px 6px', fontSize: '0.7rem' }}
                      title="Replace"
                    >
                      <Upload size={10} />
                    </button>
                  )}
                  {canUploadDocs && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDeleteDoc(ent.id, dt.id)
                      }}
                      className="btn-secondary"
                      style={{ padding: '3px 6px', fontSize: '0.7rem', color: 'var(--danger)' }}
                      title="Remove"
                    >
                      <Trash2 size={10} />
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '4px' }}>
                  {historyBtn}
                  {canUploadDocs && (
                    <button
                      onClick={() => handleClickUploadDoc(ent.id, dt.id, dt.name)}
                      className="btn-secondary"
                      style={{
                        padding: '3px 8px',
                        fontSize: '0.7rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '3px'
                      }}
                    >
                      <Upload size={10} /> Upload
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {applicable.length === 0 && (
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
            No document types for this entity.
          </div>
        )}
      </div>
    )
  }

  if (!entity) return null

  const sectionLabel: React.CSSProperties = {
    fontSize: '0.7rem',
    textTransform: 'uppercase',
    letterSpacing: '0.7px',
    color: 'var(--text-secondary)',
    fontWeight: 600
  }

  const addressSection = (
    <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--table-border)' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '10px'
        }}
      >
        <div style={sectionLabel}>
          Addresses
          {addresses.length > 0 && (
            <span
              style={{
                marginLeft: '6px',
                padding: '1px 6px',
                borderRadius: '8px',
                background: accentBg,
                color: 'var(--accent-primary)',
                fontWeight: 700,
                fontSize: '0.7rem'
              }}
            >
              {addresses.length}
            </span>
          )}
        </div>
        {canManage && (
          <button
            onClick={() => {
              resetAddrForm()
              setEditingAddress(null)
              setShowAddAddress(!showAddAddress)
            }}
            className="btn-secondary"
            style={{
              padding: '3px 8px',
              fontSize: '0.72rem',
              display: 'flex',
              alignItems: 'center',
              gap: '3px'
            }}
          >
            <Plus size={12} /> Add
          </button>
        )}
      </div>

      {showAddAddress && (
        <div
          style={{
            background: isLight ? '#f0f4f8' : 'rgba(255,255,255,0.04)',
            borderRadius: '8px',
            padding: '12px',
            marginBottom: '10px',
            border: '1px solid var(--table-border)'
          }}
        >
          <div className="form-grid" style={{ gap: '10px' }}>
            <Field label="Label" required span="all">
              <input
                placeholder="e.g. Registered Office"
                value={addrForm.label}
                onChange={(e) => setAddrForm((p) => ({ ...p, label: e.target.value }))}
              />
            </Field>
            <Field label="Address" required span="all">
              <textarea
                placeholder="Paste or type full address"
                value={addrForm.addressLine1}
                onChange={(e) => setAddrForm((p) => ({ ...p, addressLine1: e.target.value }))}
                rows={3}
                style={{ resize: 'vertical', fontFamily: 'inherit' }}
              />
            </Field>
            <div style={{ display: 'flex', gap: '6px', gridColumn: '1 / -1' }}>
              <button
                onClick={handleSaveAddress}
                disabled={!addrForm.label.trim() || !addrForm.addressLine1.trim()}
                title={
                  !addrForm.label.trim() || !addrForm.addressLine1.trim()
                    ? 'Type the label and the first line of the address first'
                    : undefined
                }
                className="btn-primary"
                style={{
                  padding: '5px 14px',
                  fontSize: '0.78rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Save size={12} /> {editingAddress ? 'Update' : 'Save'}
              </button>
              <button
                onClick={() => {
                  setShowAddAddress(false)
                  setEditingAddress(null)
                  resetAddrForm()
                }}
                className="btn-secondary"
                style={{ padding: '5px 14px', fontSize: '0.78rem' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {addresses.length === 0 && !showAddAddress ? (
        <div
          style={{
            textAlign: 'center',
            padding: '12px 0',
            color: 'var(--text-secondary)',
            fontSize: '0.8rem',
            opacity: 0.6
          }}
        >
          <MapPin size={20} style={{ opacity: 0.3, display: 'block', margin: '0 auto 4px' }} />
          No addresses
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {addresses.map((addr) => (
            <div
              key={addr.id}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'var(--table-header-bg)',
                border: '1px solid var(--table-border)',
                fontSize: '0.8rem'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '3px'
                }}
              >
                <span
                  style={{ fontWeight: 600, color: 'var(--accent-primary)', fontSize: '0.75rem' }}
                >
                  {addr.label}
                </span>
                {canManage && (
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      title="Edit"
                      aria-label="Edit"
                      onClick={() => startEditAddress(addr)}
                      style={{
                        background: 'none',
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
                      onClick={() => handleDeleteAddress(addr.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--danger)',
                        padding: '2px'
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
              <div
                style={{ color: 'var(--text-primary)', lineHeight: 1.4, whiteSpace: 'pre-line' }}
              >
                {addr.addressLine1}
              </div>
              {onUseAddress &&
                (addr.id === usedAddressId || (!usedAddressId && addr.id === addresses[0].id) ? (
                  <div style={{ marginTop: '6px' }}>
                    <Badge tone={usedAddressId ? 'success' : 'neutral'}>
                      {usedAddressId
                        ? 'Used for this role on the vessel'
                        : 'Used: no address chosen, so the first one'}
                    </Badge>
                  </div>
                ) : (
                  canManage && (
                    <button
                      className="btn-secondary btn-sm"
                      style={{ marginTop: '6px' }}
                      onClick={() => void onUseAddress(addr.id)}
                    >
                      Use for this role
                    </button>
                  )
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div>
      <MovedFiles kind="entity" id={entity.id} name={entity.name} onChanged={refresh} />
      {/* Core fields — identity/name is shown by the parent header; the Edit trigger lives
          there too. When not editing, this section shows only the contacts (if any). */}
      {(editingCore || entity.email || entity.phone) && (
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--table-border)' }}>
          {editingCore ? (
            <div className="form-grid cols-2">
              <Field label="Name" required span="all">
                <div style={{ position: 'relative' }}>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    style={{ width: '100%', paddingRight: '44px' }}
                    placeholder="Entity name"
                  />
                  <CaseToggleBtn
                    value={form.name}
                    onChange={(v) => setForm((f) => ({ ...f, name: v }))}
                  />
                </div>
              </Field>
              <Field label="Type">
                <select
                  value={form.type}
                  onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as EntityType }))}
                >
                  <option value="company">Company</option>
                  <option value="person">Person</option>
                  <option value="broker">Broker</option>
                </select>
              </Field>
              <Field label="Identifier">
                <input
                  type="text"
                  value={form.identifier}
                  onChange={(e) => setForm((f) => ({ ...f, identifier: e.target.value }))}
                  placeholder="Optional"
                />
              </Field>
              <Field label="Email(s)" span="all">
                <input
                  type="text"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="Separate multiple with commas"
                />
              </Field>
              <Field label="Phone" span="all">
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="Phone number"
                />
              </Field>
              <div style={{ display: 'flex', gap: '8px', gridColumn: '1 / -1' }}>
                <button
                  onClick={handleSaveCore}
                  disabled={!form.name.trim() || savingCore}
                  title={!form.name.trim() ? 'Type a name first' : undefined}
                  className="btn-primary"
                  style={{
                    padding: '6px 16px',
                    fontSize: '0.8rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  {savingCore ? <Loader2 size={13} className="spinner" /> : <Save size={13} />} Save
                </button>
                <button
                  onClick={() => setEditingCore(false)}
                  className="btn-secondary"
                  style={{ padding: '6px 16px', fontSize: '0.8rem' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{
                fontSize: '0.8rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '3px'
              }}
            >
              {entity.email &&
                entity.email
                  .split(',')
                  .map((em) => em.trim())
                  .filter(Boolean)
                  .map((em, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Mail size={12} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                      <span style={{ color: 'var(--accent-primary)', wordBreak: 'break-all' }}>
                        {em}
                      </span>
                    </div>
                  ))}
              {entity.phone && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Phone size={12} color="var(--text-secondary)" />
                  <span>{entity.phone}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {onUseAddress && addressSection}

      {/* Sanctions */}
      <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--table-border)' }}>
        {renderOfacBadge(entity)}
      </div>

      {/* Documents */}
      <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--table-border)' }}>
        <div style={{ ...sectionLabel, marginBottom: '10px' }}>Documents</div>
        {renderDocRow(entity)}
      </div>

      {!onUseAddress && addressSection}

      {/* UBOs */}
      <div style={{ padding: '16px 20px' }}>
        <div
          style={{
            ...sectionLabel,
            marginBottom: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <UserCheck size={12} /> Ultimate Beneficial Owners ({selectedUbos.length})
        </div>

        {selectedUbos.map((ubo) => {
          const uboScore = getDocScore(ubo.id, ubo.type)
          return (
            <div
              key={ubo.id}
              style={{
                marginBottom: '12px',
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'color-mix(in srgb, var(--text-primary) 3%, transparent)',
                border: '1px solid var(--table-border)'
              }}
            >
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}
              >
                {ubo.type !== 'person' ? (
                  <Building2 size={14} opacity={0.5} />
                ) : (
                  <User size={14} opacity={0.5} />
                )}
                <span style={{ fontWeight: 600, fontSize: '0.85rem', flex: 1 }}>{ubo.name}</span>
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    color: uboScore.have === uboScore.total ? 'var(--success)' : 'var(--danger)'
                  }}
                >
                  <Hash size={9} style={{ opacity: 0.5 }} />
                  {uboScore.have}/{uboScore.total}
                </span>
                {canManage && (
                  <button
                    onClick={() =>
                      setUboEdit(
                        uboEdit?.id === ubo.id
                          ? null
                          : {
                              id: ubo.id,
                              name: ubo.name,
                              type: ubo.type,
                              identifier: ubo.identifier || '',
                              email: ubo.email || '',
                              phone: ubo.phone || ''
                            }
                      )
                    }
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-secondary)',
                      padding: '2px'
                    }}
                    title="Edit UBO"
                    aria-label="Edit UBO"
                  >
                    <Pencil size={12} />
                  </button>
                )}
                {canManage && (
                  <button
                    onClick={() => handleDeleteUBO(ubo.id)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-secondary)',
                      padding: '2px'
                    }}
                    className="hover-danger"
                    title="Remove UBO"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
              {uboEdit?.id === ubo.id ? (
                <div className="form-grid cols-2" style={{ marginBottom: '8px' }}>
                  <Field label="Name" required span="all">
                    <div style={{ position: 'relative' }}>
                      <input
                        type="text"
                        autoFocus
                        value={uboEdit.name}
                        onChange={(e) =>
                          setUboEdit((u) => (u ? { ...u, name: e.target.value } : u))
                        }
                        style={{ width: '100%', paddingRight: '44px' }}
                      />
                      <CaseToggleBtn
                        value={uboEdit.name}
                        onChange={(v) => setUboEdit((u) => (u ? { ...u, name: v } : u))}
                      />
                    </div>
                  </Field>
                  <Field label="Type">
                    <select
                      value={uboEdit.type}
                      onChange={(e) =>
                        setUboEdit((u) =>
                          u ? { ...u, type: e.target.value as 'company' | 'person' } : u
                        )
                      }
                    >
                      <option value="person">Person</option>
                      <option value="company">Company</option>
                    </select>
                  </Field>
                  <Field label="Identifier">
                    <input
                      type="text"
                      value={uboEdit.identifier}
                      onChange={(e) =>
                        setUboEdit((u) => (u ? { ...u, identifier: e.target.value } : u))
                      }
                      placeholder="Optional"
                    />
                  </Field>
                  <Field label="Email(s)" span="all">
                    <input
                      type="text"
                      value={uboEdit.email}
                      onChange={(e) => setUboEdit((u) => (u ? { ...u, email: e.target.value } : u))}
                      placeholder="Separate multiple with commas"
                    />
                  </Field>
                  <Field label="Phone" span="all">
                    <input
                      type="text"
                      value={uboEdit.phone}
                      onChange={(e) => setUboEdit((u) => (u ? { ...u, phone: e.target.value } : u))}
                    />
                  </Field>
                  <div style={{ display: 'flex', gap: '8px', gridColumn: '1 / -1' }}>
                    <button
                      onClick={() => void handleSaveUbo()}
                      disabled={!uboEdit.name.trim() || savingUbo}
                      title={!uboEdit.name.trim() ? 'Type a name first' : undefined}
                      className="btn-primary btn-sm"
                    >
                      {savingUbo ? <Loader2 size={13} className="spinner" /> : <Save size={13} />}{' '}
                      Save
                    </button>
                    <button onClick={() => setUboEdit(null)} className="btn-secondary btn-sm">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                (ubo.identifier || ubo.email || ubo.phone) && (
                  <div
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--text-secondary)',
                      marginBottom: '6px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '4px 12px'
                    }}
                  >
                    {ubo.identifier && <span>ID: {ubo.identifier}</span>}
                    {ubo.email && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Mail size={11} /> {ubo.email}
                      </span>
                    )}
                    {ubo.phone && <span>{ubo.phone}</span>}
                  </div>
                )
              )}
              {renderOfacBadge(ubo)}
              <div style={{ marginTop: '8px' }}>{renderDocRow(ubo)}</div>
            </div>
          )
        })}

        {selectedUbos.length === 0 && (
          <div
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.82rem',
              fontStyle: 'italic',
              marginBottom: '12px'
            }}
          >
            No UBOs listed.
          </div>
        )}

        {/* Add UBO form */}
        {canManage && (
          <div
            style={{
              marginTop: '8px',
              padding: '10px',
              borderRadius: '8px',
              border: '1px dashed var(--table-border)'
            }}
          >
            <div style={{ display: 'flex', gap: '8px', marginBottom: '6px' }}>
              <div style={{ flex: 1, position: 'relative' }}>
                <input
                  type="text"
                  value={newUBOName}
                  onChange={(e) => {
                    setNewUBOName(e.target.value)
                    setSelectedUBOId(null)
                  }}
                  placeholder="UBO Name..."
                  style={{ width: '100%', padding: '6px 10px', fontSize: '0.8rem' }}
                />
                {newUBOName && !selectedUBOId && matchingUBOs.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 100,
                      marginTop: '4px',
                      padding: '6px',
                      maxHeight: '150px',
                      overflowY: 'auto',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--accent-primary)',
                      borderRadius: '8px',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.5)'
                    }}
                  >
                    {matchingUBOs.map((ent) => (
                      <div
                        key={ent.id}
                        onClick={() => handleLinkExistingUBO(ent.id)}
                        style={{
                          padding: '5px',
                          borderRadius: '4px',
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          display: 'flex',
                          justifyContent: 'space-between'
                        }}
                        className="hover-effect"
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          {ent.type !== 'person' ? (
                            <Building2 size={11} opacity={0.5} />
                          ) : (
                            <User size={11} opacity={0.5} />
                          )}
                          <span>{ent.name}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {!selectedUBOId && (
                <select
                  value={newUBOType}
                  onChange={(e) => setNewUBOType(e.target.value as 'company' | 'person')}
                  style={{
                    width: '90px',
                    padding: '6px',
                    fontSize: '0.78rem',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="person">Person</option>
                  <option value="company">Company</option>
                </select>
              )}
            </div>
            {!selectedUBOId && (
              <div style={{ display: 'flex', gap: '8px', marginBottom: '6px' }}>
                <input
                  type="text"
                  value={newUBOIdentifier}
                  onChange={(e) => setNewUBOIdentifier(e.target.value)}
                  placeholder="Identifier..."
                  style={{ flex: 1, padding: '6px 10px', fontSize: '0.78rem' }}
                />
              </div>
            )}
            {!selectedUBOId && (
              <div style={{ display: 'flex', gap: '8px', marginBottom: '6px' }}>
                <input
                  type="email"
                  value={newUBOEmail}
                  onChange={(e) => setNewUBOEmail(e.target.value)}
                  placeholder="Email..."
                  style={{ flex: 1, padding: '6px 10px', fontSize: '0.78rem' }}
                />
                <input
                  type="text"
                  value={newUBOPhone}
                  onChange={(e) => setNewUBOPhone(e.target.value)}
                  placeholder="Phone..."
                  style={{ flex: 1, padding: '6px 10px', fontSize: '0.78rem' }}
                />
              </div>
            )}
            <button
              onClick={handleAddUBO}
              className="btn-primary"
              disabled={isAddingUBO || !newUBOName.trim()}
              title={!newUBOName.trim() ? 'Type a name first' : undefined}
              style={{
                width: '100%',
                padding: '6px',
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              {isAddingUBO ? <Loader2 size={14} className="spinner" /> : <Plus size={14} />}
              {isAddingUBO ? 'Adding...' : selectedUBOId ? 'Link UBO' : 'Add UBO'}
            </button>
          </div>
        )}
      </div>

      {/* Quotations, policies, vessels and receipts where this entity is the customer */}
      {!hideBusiness && <EntityBusinessSection entityId={entity.id} sectionLabel={sectionLabel} />}

      {/* Commission overrides — collapsed by default, at the bottom */}
      {showCommissions && policyTypes.length > 0 && (
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--table-border)' }}>
          <button
            onClick={() => setCommOpen((o) => !o)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: 0
            }}
          >
            {commOpen ? (
              <ChevronDown size={13} color="var(--text-secondary)" />
            ) : (
              <ChevronRight size={13} color="var(--text-secondary)" />
            )}
            <span style={sectionLabel}>Commission Rates</span>
            {commissions.length > 0 && (
              <span
                style={{
                  marginLeft: '4px',
                  padding: '1px 6px',
                  borderRadius: '8px',
                  background: accentBg,
                  color: 'var(--accent-primary)',
                  fontWeight: 700,
                  fontSize: '0.7rem'
                }}
              >
                {commissions.length} override{commissions.length !== 1 ? 's' : ''}
              </span>
            )}
          </button>
          {commOpen && (
            <div style={{ marginTop: '10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {policyTypes.map((pt) => {
                  const override = commissions.find((c) => c.policyTypeId === pt.id)
                  const defaultVal = commDefaults[pt.id]
                  return (
                    <div key={pt.id} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                          minWidth: '80px'
                        }}
                      >
                        {pt.code || pt.name}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        disabled={!canManage}
                        value={override?.commissionPercent ?? ''}
                        placeholder={defaultVal != null ? `${defaultVal}%` : '—'}
                        onFocus={() => {
                          commSavedRef.current[pt.id] = override?.commissionPercent
                        }}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value)
                          if (!isNaN(val)) {
                            setCommissions((prev) => {
                              const existing = prev.find((c) => c.policyTypeId === pt.id)
                              if (existing)
                                return prev.map((c) =>
                                  c.policyTypeId === pt.id ? { ...c, commissionPercent: val } : c
                                )
                              return [...prev, { policyTypeId: pt.id, commissionPercent: val }]
                            })
                          }
                        }}
                        onBlur={(e) => {
                          const val = parseFloat(e.target.value)
                          if (!isNaN(val)) {
                            window.api.commissionSetOverride(entity.id, pt.id, val).catch((err) => {
                              showError(
                                (err instanceof Error && err.message) ||
                                  'Failed to save commission override'
                              )
                              const previous = commSavedRef.current[pt.id]
                              setCommissions((prev) =>
                                previous === undefined
                                  ? prev.filter((c) => c.policyTypeId !== pt.id)
                                  : prev.map((c) =>
                                      c.policyTypeId === pt.id
                                        ? { ...c, commissionPercent: previous }
                                        : c
                                    )
                              )
                            })
                          } else if (e.target.value === '' && override) {
                            window.api
                              .commissionDeleteOverride(entity.id, pt.id)
                              .then(() => {
                                setCommissions((prev) =>
                                  prev.filter((c) => c.policyTypeId !== pt.id)
                                )
                              })
                              .catch((err) =>
                                showError(
                                  (err instanceof Error && err.message) ||
                                    'Failed to remove commission override'
                                )
                              )
                          }
                        }}
                        style={{
                          width: '70px',
                          padding: '4px 6px',
                          textAlign: 'right',
                          fontSize: '0.82rem'
                        }}
                      />
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>%</span>
                      {override && (
                        <span
                          style={{
                            fontSize: '0.7rem',
                            padding: '1px 4px',
                            borderRadius: '3px',
                            background: 'var(--accent-tint)',
                            color: 'var(--accent-primary)'
                          }}
                        >
                          override
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              <p
                style={{
                  fontSize: '0.7rem',
                  color: 'var(--text-secondary)',
                  marginTop: '6px',
                  marginBottom: 0
                }}
              >
                Clear a field to use the default rate. Set a value to override for this customer.
              </p>
            </div>
          )}
        </div>
      )}

      {docHistoryFor && (
        <DocumentHistoryModal
          documentName={docHistoryFor.name}
          entries={docHistory.filter(
            (h) => h.ownerId === docHistoryFor.entityId && h.documentTypeId === docHistoryFor.typeId
          )}
          canRestore={canUploadDocs}
          onClose={() => setDocHistoryFor(null)}
          onRestored={refresh}
        />
      )}
      {sanctionsModal.show && (
        <SanctionsModal
          searchedName={sanctionsModal.searchedName}
          matches={sanctionsModal.matches}
          onClose={() => setSanctionsModal({ show: false, searchedName: '', matches: [] })}
          onMarkClean={handleMarkClean}
          onConfirmMatch={handleConfirmMatch}
        />
      )}
    </div>
  )
}
