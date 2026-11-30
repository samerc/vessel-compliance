import { imoWarning } from '../../../../shared/vesselNumbers'
import { useState, useEffect, useCallback, Fragment } from 'react'
import { Plus, Trash2, Layers, RefreshCw, Pencil, Check, X, ClipboardPaste } from 'lucide-react'
import {
  Quotation,
  Vessel,
  QuotationVessel,
  FlagState,
  ClassificationSociety,
  VesselType,
  Entity,
  QuotationAssured,
  AssuredRole
} from '../../../../shared/types'
import { ok } from '../../utils/ipc'
import { addRegistryVessel } from '../../utils/addRegistryVessel'
import { confirmDialog } from '../DialogHost'
import { Combobox, Field, Modal, useDragSort, DragHandle, moveInArray } from '../ui'
import { parseVesselText, ParsedField } from '../../utils/parseVesselText'
import { masterData } from './masterDataCache'

const EMPTY_NEW_VESSEL = {
  name: '',
  imoNumber: '',
  registryNumber: '',
  builtYear: '',
  rebuiltYear: '',
  grossTonnage: '',
  flag: '',
  vesselType: '',
  classification: '',
  callSign: ''
}

/** Flags whose name or 3-letter code contains the typed text (all when nothing is typed) */
function filterFlags(flags: FlagState[], typed: string): FlagState[] {
  const q = typed.trim().toLowerCase()
  return flags
    .filter((f) => f.name?.toLowerCase().includes(q) || f.iso3Code?.toLowerCase().includes(q))
    .slice(0, 50)
}

/** Types whose short name or description ("BC" / "Bulk Carrier") contains the typed text */
function filterTypes(types: VesselType[], typed: string): VesselType[] {
  const q = typed.trim().toLowerCase()
  if (!q) return types
  return types.filter(
    (t) => t.name?.toLowerCase().includes(q) || t.description?.toLowerCase().includes(q)
  )
}

async function fetchLookupLists(): Promise<{
  flagStates: FlagState[]
  classSocieties: ClassificationSociety[]
  vesselTypes: VesselType[]
}> {
  const [fs, cs, vt] = await Promise.all([
    window.api.getFlagStates().catch(() => []),
    masterData('getClassificationSocieties').catch(() => []),
    masterData('getVesselTypes').catch(() => [])
  ])
  return {
    flagStates: Array.isArray(fs) ? fs : [],
    classSocieties: Array.isArray(cs) ? cs : [],
    vesselTypes: Array.isArray(vt) ? vt : []
  }
}

// Resolve classification names from junction table for all linked vessels
async function fetchClassificationNames(
  qVessels: QuotationVessel[],
  classSocieties: ClassificationSociety[]
): Promise<Record<string, string>> {
  const classMap: Record<string, string> = {}
  for (const v of qVessels) {
    if (!v.vesselId) continue
    try {
      const vcs = await window.api.getVesselClassifications(v.vesselId)
      const names = (Array.isArray(vcs) ? vcs : [])
        .map(
          (vc) =>
            vc.classificationSocietyName ||
            classSocieties.find((c) => c.id === vc.classificationSocietyId)?.name
        )
        .filter(Boolean)
      if (names.length > 0) classMap[v.vesselId] = names.join(', ')
    } catch {
      /* ignore */
    }
  }
  return classMap
}

// Classification society picker: finds a society by its name or abbreviation ("BV", "RINA");
// an abbreviation typed in full becomes the society's name when the field is left
function matchSocieties(q: string, societies: ClassificationSociety[]): ClassificationSociety[] {
  const t = q.trim().toLowerCase()
  if (!t) return societies
  const rank = (c: ClassificationSociety): number => {
    const abbr = (c.abbreviation || '').toLowerCase()
    const name = (c.name || '').toLowerCase()
    if (abbr === t) return 0
    if (abbr.startsWith(t)) return 1
    if (name.startsWith(t)) return 2
    if (name.includes(t) || abbr.includes(t)) return 3
    return -1
  }
  return societies
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.c)
}

const PASTE_FIELDS: [ParsedField, string][] = [
  ['name', 'Name'],
  ['imoNumber', 'IMO number'],
  ['registryNumber', 'Registry No.'],
  ['builtYear', 'Built year'],
  ['rebuiltYear', 'Rebuilt year'],
  ['grossTonnage', 'Gross tonnage'],
  ['callSign', 'Call sign'],
  ['flag', 'Flag'],
  ['vesselType', 'Vessel type'],
  ['classification', 'Classification']
]

/** Paste a broker's / owner's text; what is read from it is shown before the form is filled */
function PasteVesselModal({
  text,
  onTextChange,
  lists,
  onClose,
  onFill
}: {
  text: string
  onTextChange: (t: string) => void
  lists: Parameters<typeof parseVesselText>[1]
  onClose: () => void
  onFill: (found: Partial<typeof EMPTY_NEW_VESSEL>) => void
}): React.JSX.Element {
  const { values, inList } = parseVesselText(text, lists)
  const found = PASTE_FIELDS.filter(([f]) => values[f])
  return (
    <Modal
      title="Paste vessel details"
      icon={<ClipboardPaste size={18} />}
      onClose={onClose}
      closeOnOverlay={false}
      width={640}
      footer={
        <>
          <button onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button
            onClick={() => onFill(Object.fromEntries(found.map(([f]) => [f, values[f] || ''])))}
            className="btn-primary"
            disabled={found.length === 0}
          >
            Fill{' '}
            {found.length > 0
              ? `${found.length} field${found.length === 1 ? '' : 's'}`
              : 'the form'}
          </button>
        </>
      }
    >
      <textarea
        autoFocus
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        rows={9}
        placeholder={
          'Paste the email text here, e.g.\nVessel: MV OCEAN STAR\nIMO: 9123456\nFlag: Togo\nBuilt: 1998\nGT: 2,345\nClass: BV'
        }
        style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: '0.85rem' }}
      />
      <div style={{ marginTop: '12px', fontSize: '0.85rem' }}>
        <div style={{ fontWeight: 600, marginBottom: '6px' }}>Read from the text</div>
        <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '4px 12px' }}>
          {PASTE_FIELDS.map(([f, label]) => (
            <Fragment key={f}>
              <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
              <span>
                {values[f] ? (
                  <>
                    {values[f]}
                    {inList[f] === false && (
                      <span style={{ color: 'var(--text-secondary)', marginLeft: '6px' }}>
                        (not in the list, kept as written)
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: 'var(--text-secondary)' }}>-</span>
                )}
              </span>
            </Fragment>
          ))}
        </div>
        <div style={{ color: 'var(--text-secondary)', marginTop: '8px', fontSize: '0.8rem' }}>
          Only the fields found are filled; the others keep what you typed.
        </div>
      </div>
    </Modal>
  )
}

function ClassSocietyInput({
  value,
  onChange,
  societies,
  placeholder
}: {
  value: string
  onChange: (v: string) => void
  societies: ClassificationSociety[]
  placeholder?: string
}): React.JSX.Element {
  return (
    <Combobox
      aria-label="Classification society"
      value={value}
      onInputChange={onChange}
      options={societies}
      filter={(list, typed) => matchSocieties(typed, list)}
      maxResults={10}
      getKey={(c) => c.id}
      getLabel={(c) => c.name}
      renderOption={(c) => (
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span>{c.name}</span>
          {c.abbreviation && (
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              {c.abbreviation}
            </span>
          )}
        </span>
      )}
      onSelect={(c) => onChange(c.name)}
      // A typed abbreviation (e.g. BV) becomes the society's name
      onBlur={(text) => {
        const t = text.trim().toLowerCase()
        const exact = societies.find((c) => c.abbreviation && c.abbreviation.toLowerCase() === t)
        if (exact) onChange(exact.name)
      }}
      emptyText="No society matches: the text is kept as typed"
      placeholder={placeholder || 'Name or abbreviation (e.g. BV)'}
    />
  )
}

export default function VesselTab({
  quotation,
  vessels,
  showSuccess,
  showError,
  onVesselsChanged,
  setQ
}: {
  quotation: Quotation
  vessels: Vessel[]
  showSuccess: (m: string) => void
  showError: (m: string) => void
  isLight?: boolean
  onVesselsChanged?: () => void
  setQ?: (fn: (p: Quotation) => Quotation) => void
}): React.JSX.Element {
  const [qVessels, setQVessels] = useState<QuotationVessel[]>([])
  const [showAddForm, setShowAddForm] = useState(false)
  const [addMode, setAddMode] = useState<'existing' | 'new' | 'fleet'>('existing')
  const [selectedVesselId, setSelectedVesselId] = useState('')
  const [vesselSearch, setVesselSearch] = useState('')
  const [newData, setNewData] = useState(EMPTY_NEW_VESSEL)
  const [pasteText, setPasteText] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editData, setEditData] = useState(EMPTY_NEW_VESSEL)
  const [flagStatesLocal, setFlagStatesLocal] = useState<FlagState[]>([])
  const [classSocietiesLocal, setClassSocietiesLocal] = useState<ClassificationSociety[]>([])
  const [vesselTypesLocal, setVesselTypesLocal] = useState<VesselType[]>([])
  const [availableFleets, setAvailableFleets] = useState<
    { id: string; name: string; vesselCount: number }[]
  >([])
  const [fleetSearch, setFleetSearch] = useState('')
  const [addingFleet, setAddingFleet] = useState(false)
  const [vesselClassNames, setVesselClassNames] = useState<Record<string, string>>({})

  // Loads in three steps (vessels, lookup lists, classification names) so the list shows first.
  // isAlive lets the mount effect drop results after unmount.
  const loadData = useCallback(
    async (isAlive: () => boolean = () => true): Promise<void> => {
      const qv = await window.api.getQuotationVessels(quotation.id)
      if (!isAlive()) return
      const safeQV = Array.isArray(qv) ? qv : []
      setQVessels(safeQV)
      const { flagStates, classSocieties, vesselTypes } = await fetchLookupLists()
      if (!isAlive()) return
      setFlagStatesLocal(flagStates)
      setClassSocietiesLocal(classSocieties)
      setVesselTypesLocal(vesselTypes)
      const classMap = await fetchClassificationNames(safeQV, classSocieties)
      if (!isAlive()) return
      setVesselClassNames(classMap)
    },
    [quotation.id]
  )

  useEffect(() => {
    let alive = true
    const run = async (): Promise<void> => {
      await loadData(() => alive)
    }
    void run()
    return () => {
      alive = false
    }
  }, [loadData])

  const nextLabel = (list: QuotationVessel[]): string => `V${list.length + 1}`

  const resolveClassification = async (vesselId: string): Promise<string> => {
    try {
      const vcs = await window.api.getVesselClassifications(vesselId)
      const names = (Array.isArray(vcs) ? vcs : [])
        .map(
          (vc) =>
            vc.classificationSocietyName ||
            classSocietiesLocal.find((c) => c.id === vc.classificationSocietyId)?.name
        )
        .filter(Boolean)
      if (names.length > 0) return names.join(', ')
    } catch {
      /* fallback to text field */
    }
    return ''
  }

  const handleAddExisting = async (): Promise<void> => {
    if (!selectedVesselId) return
    const v = vessels.find((vv) => vv.id === selectedVesselId)
    if (!v) return
    await addFromRegistry(v)
  }

  const addFromRegistry = async (v: Vessel): Promise<void> => {
    try {
      const assuredsAdded = await addRegistryVessel(
        quotation,
        v,
        nextLabel(qVessels),
        qVessels.length,
        classSocietiesLocal
      )

      setSelectedVesselId('')
      setVesselSearch('')
      setNewData(EMPTY_NEW_VESSEL)
      setShowAddForm(false)
      showSuccess(`Vessel added${assuredsAdded > 0 ? ` — ${assuredsAdded} assured(s) loaded` : ''}`)
      loadData()
      if (onVesselsChanged) onVesselsChanged()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to add vessel')
    }
  }

  const handleAddNew = async (): Promise<void> => {
    if (!newData.name.trim()) return
    // A typed IMO that is already in the registry: offer to link that vessel instead
    const imo = newData.imoNumber.replace(/\D/g, '')
    if (imo) {
      try {
        const all = await window.api.getVessels()
        const match = (Array.isArray(all) ? all : []).find(
          (v) => (v.imoNumber || '').replace(/\D/g, '') === imo
        )
        if (
          match &&
          (await confirmDialog(
            `IMO ${newData.imoNumber.trim()} is ${match.name} in the vessel registry. Link to it instead?`,
            {
              title: 'Vessel in registry',
              confirmLabel: 'Link to registry vessel',
              cancelLabel: 'Add as typed',
              isDangerous: false
            }
          ))
        ) {
          await addFromRegistry(match)
          return
        }
      } catch {
        /* registry lookup failed: add as typed */
      }
    }
    try {
      await window.api.addQuotationVessel({
        quotationId: quotation.id,
        vesselLabel: nextLabel(qVessels),
        order: qVessels.length,
        name: newData.name,
        imoNumber: newData.imoNumber || undefined,
        registryNumber: newData.registryNumber || undefined,
        builtYear: newData.builtYear ? parseInt(newData.builtYear) : undefined,
        rebuiltYear: newData.rebuiltYear ? parseInt(newData.rebuiltYear) : undefined,
        grossTonnage: newData.grossTonnage ? parseFloat(newData.grossTonnage) : undefined,
        flag: newData.flag || undefined,
        vesselType: newData.vesselType || undefined,
        classification: newData.classification || undefined,
        callSign: newData.callSign || undefined
      })
      setNewData(EMPTY_NEW_VESSEL)
      setShowAddForm(false)
      showSuccess('Vessel added')
      loadData()
      if (onVesselsChanged) onVesselsChanged()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to add vessel')
    }
  }

  const handleDelete = async (id: string): Promise<void> => {
    if (
      !(await confirmDialog(
        'Remove this vessel from the quotation? Its premium and vessel-specific items are removed too.'
      ))
    )
      return
    await window.api.deleteQuotationVessel(id)
    showSuccess('Vessel removed')
    loadData()
    if (onVesselsChanged) onVesselsChanged()
  }

  const startEdit = (qv: QuotationVessel): void => {
    setShowAddForm(false)
    setEditingId(qv.id)
    setEditData({
      name: qv.name || '',
      imoNumber: qv.imoNumber || '',
      registryNumber: qv.registryNumber || '',
      builtYear: qv.builtYear != null ? String(qv.builtYear) : '',
      rebuiltYear: qv.rebuiltYear != null ? String(qv.rebuiltYear) : '',
      grossTonnage: qv.grossTonnage != null ? String(qv.grossTonnage) : '',
      flag: qv.flag || '',
      vesselType: qv.vesselType || '',
      classification: qv.classification || '',
      callSign: qv.callSign || ''
    })
  }

  const handleSaveEdit = async (): Promise<void> => {
    if (!editingId) return
    try {
      await window.api.updateQuotationVessel(editingId, {
        name: editData.name.toUpperCase(),
        imoNumber: editData.imoNumber || undefined,
        registryNumber: editData.registryNumber || '',
        builtYear: editData.builtYear ? parseInt(editData.builtYear) : undefined,
        rebuiltYear: editData.rebuiltYear ? parseInt(editData.rebuiltYear) : null,
        grossTonnage: editData.grossTonnage ? parseFloat(editData.grossTonnage) : undefined,
        flag: editData.flag || undefined,
        vesselType: editData.vesselType || undefined,
        classification: editData.classification || undefined,
        callSign: editData.callSign || undefined
      })
      setEditingId(null)
      showSuccess('Vessel details updated')
      loadData()
      if (onVesselsChanged) onVesselsChanged()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to update vessel')
    }
  }

  // Re-sync the stored snapshot from the linked registry vessel (the values shown/exported are the
  // per-quotation snapshot, not live registry data).
  const handleRefresh = async (): Promise<void> => {
    try {
      const flagStates: FlagState[] = await window.api.getFlagStates().catch(() => [])
      let synced = 0
      for (const qv of qVessels) {
        if (!qv.vesselId) continue
        const v = vessels.find((vv) => vv.id === qv.vesselId)
        if (!v) continue
        const flagName = v.flagStateId
          ? flagStates.find((f) => f.id === v.flagStateId)?.name || ''
          : ''
        const classifName =
          (await resolveClassification(qv.vesselId)) || v.classificationSociety || ''
        await window.api.updateQuotationVessel(qv.id, {
          name: v.name,
          imoNumber: v.imoNumber,
          registryNumber: v.registryNumber || undefined,
          builtYear: v.builtYear,
          rebuiltYear: v.rebuiltYear ?? null,
          grossTonnage: v.grossTonnage,
          flag: flagName,
          vesselType: v.vesselType,
          classification: classifName,
          callSign: v.callSign
        })
        synced++
      }
      await loadData()
      showSuccess(
        synced > 0
          ? `Refreshed ${synced} vessel${synced > 1 ? 's' : ''} from registry`
          : 'No registry-linked vessels to refresh'
      )
      if (onVesselsChanged) onVesselsChanged()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to refresh')
    }
  }

  const loadFleets = async (): Promise<void> => {
    const fleets = await window.api.getFleets().catch(() => [])
    const fleetsArr = Array.isArray(fleets) ? fleets : []
    const withCounts = fleetsArr
      .map((f) => ({
        id: f.id,
        name: f.name,
        vesselCount: vessels.filter((v) => v.fleetId === f.id && v.isActive).length
      }))
      .filter((f) => f.vesselCount > 0)
    setAvailableFleets(withCounts)
  }

  const handleAddFleet = async (fleetId: string): Promise<void> => {
    const fleet = availableFleets.find((f) => f.id === fleetId)
    if (!fleet) return
    setAddingFleet(true)
    try {
      const fleetVessels = vessels.filter((v) => v.fleetId === fleetId && v.isActive)
      const existingVesselIds = new Set(
        qVessels.map((qv) => qv.vesselId).filter(Boolean) as string[]
      )
      const newVessels = fleetVessels.filter((v) => !existingVesselIds.has(v.id))

      if (newVessels.length === 0) {
        showError('All vessels from this fleet are already added')
        setAddingFleet(false)
        return
      }

      const flagStates: FlagState[] = await window.api.getFlagStates().catch(() => [])
      const skipAssureds = quotation.quotationTypeCode === 'C'
      let allEntities: Entity[] = []
      let existingQAssureds: QuotationAssured[] = []
      let assuredRoles: AssuredRole[] = []
      let roleOrder = new Map<string, number>()
      if (!skipAssureds) {
        ;[allEntities, existingQAssureds, assuredRoles] = await Promise.all([
          window.api.getEntities(),
          window.api.getQuotationAssureds(quotation.id),
          window.api.getAssuredRoles()
        ])
        roleOrder = new Map(
          (Array.isArray(assuredRoles) ? assuredRoles : []).map((r, idx): [string, number] => [
            r.name?.toLowerCase(),
            r.order ?? idx
          ])
        )
      }

      let currentCount = qVessels.length
      let totalAssuredsAdded = 0
      let currentAssuredCount = existingQAssureds.length
      const existingEntityIds = new Set(
        existingQAssureds.map((a) => `${a.entityId}:${a.vesselLabel || ''}`).filter(Boolean)
      )

      for (const v of newVessels) {
        const vLabel = `V${currentCount + 1}`
        const flagName = v.flagStateId
          ? flagStates.find((f) => f.id === v.flagStateId)?.name || ''
          : ''
        await window.api.addQuotationVessel({
          quotationId: quotation.id,
          vesselId: v.id,
          vesselLabel: vLabel,
          order: currentCount,
          name: v.name,
          imoNumber: v.imoNumber,
          registryNumber: v.registryNumber || undefined,
          builtYear: v.builtYear,
          rebuiltYear: v.rebuiltYear,
          grossTonnage: v.grossTonnage,
          flag: flagName,
          vesselType: v.vesselType,
          classification: (await resolveClassification(v.id)) || v.classificationSociety,
          callSign: v.callSign
        })

        // Auto-load vessel assureds (skip for cargo quotations)
        if (!skipAssureds) {
          const vassureds = await window.api.getVesselAssureds(v.id).catch((err) => {
            console.error(`[Fleet] Failed to load assureds for ${v.name}:`, err)
            return []
          })
          const toAdd = (Array.isArray(vassureds) ? vassureds : [])
            .filter((va) => !existingEntityIds.has(`${va.entityId}:${vLabel}`))
            .sort(
              (a, b) =>
                (roleOrder.get(a.role?.toLowerCase()) ?? 999) -
                (roleOrder.get(b.role?.toLowerCase()) ?? 999)
            )
          let fleetAddIdx = 0
          for (let i = 0; i < toAdd.length; i++) {
            const va = toAdd[i]
            const entity = allEntities.find((e) => e.id === va.entityId)
            if (!entity) continue
            // c/o role → set as broker, not as an assured
            if (va.role && va.role.toLowerCase().replace(/[^a-z]/g, '') === 'co') {
              if (!quotation.coName) {
                ok(await window.api.updateQuotation(quotation.id, { coName: entity.name }))
              }
              continue
            }
            await window.api.addQuotationAssured({
              quotationId: quotation.id,
              entityId: va.entityId,
              name: entity.name,
              role: va.role || undefined,
              vesselLabel: vLabel,
              order: currentAssuredCount + fleetAddIdx
            })
            existingEntityIds.add(`${va.entityId}:${vLabel}`)
            totalAssuredsAdded++
            fleetAddIdx++
          }
          currentAssuredCount += fleetAddIdx
        }
        currentCount++
      }

      // Auto-copy customer from fleet's most common policy customer
      if (!quotation.customerEntityId) {
        try {
          const allDynPolicies = await window.api.getAllVesselDynamicPolicies()
          const fleetVesselIds = new Set(newVessels.map((v) => v.id))
          const customerCounts = new Map<
            string,
            { count: number; name: string; type: Quotation['customerType'] | null }
          >()
          for (const p of Array.isArray(allDynPolicies) ? allDynPolicies : []) {
            if (
              p.status === 'active' &&
              p.customerEntityId &&
              fleetVesselIds.has(p.vesselId) &&
              (!quotation.quotationTypeId || p.policyTypeId === quotation.quotationTypeId)
            ) {
              const existing = customerCounts.get(p.customerEntityId) || {
                count: 0,
                name: p.customerName || '',
                type: p.customerType || null
              }
              existing.count++
              customerCounts.set(p.customerEntityId, existing)
            }
          }
          if (customerCounts.size > 0) {
            const [topId, top] = [...customerCounts.entries()].sort(
              (a, b) => b[1].count - a[1].count
            )[0]
            // customerType may be null (clears it); Partial<Quotation> only allows undefined
            const updates: Omit<Partial<Quotation>, 'customerType'> & {
              customerType?: Quotation['customerType'] | null
            } = {
              customerEntityId: topId,
              customerType: top.type,
              coName: top.name
            }
            ok(await window.api.updateQuotation(quotation.id, updates as Partial<Quotation>))
          }
        } catch {
          /* non-critical */
        }
      }

      setShowAddForm(false)
      setFleetSearch('')
      console.log(
        `[Fleet] Added ${newVessels.length} vessels, ${totalAssuredsAdded} assureds total`
      )
      if (totalAssuredsAdded === 0 && newVessels.length > 0) {
        console.warn('[Fleet] No assureds were loaded for any vessel — check vessel_assureds table')
      }
      showSuccess(
        `Added ${newVessels.length} vessel${newVessels.length > 1 ? 's' : ''} from ${fleet.name}${totalAssuredsAdded > 0 ? ` — ${totalAssuredsAdded} assured(s) loaded` : ''}`
      )
      loadData()
      if (onVesselsChanged) onVesselsChanged()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to add fleet vessels')
    } finally {
      setAddingFleet(false)
    }
  }

  // Drag a vessel by its handle (or Up / Down on it): the vessels are relabelled V1, V2... in
  // their new order
  const handleMoveVessel = async (from: number, to: number): Promise<void> => {
    const newVessels = moveInArray(qVessels, from, to)
    setQVessels(newVessels)

    // Reorder and relabel
    const orderedIds = newVessels.map((v) => v.id)
    await window.api.reorderQuotationVessels(orderedIds)
    for (let i = 0; i < newVessels.length; i++) {
      const newLabel = `V${i + 1}`
      if (newVessels[i].vesselLabel !== newLabel) {
        await window.api.updateQuotationVessel(newVessels[i].id, { vesselLabel: newLabel })
      }
    }
    loadData()
    if (onVesselsChanged) onVesselsChanged()
  }
  const vesselSort = useDragSort(qVessels.length, (from, to) => void handleMoveVessel(from, to), {
    disabled: (i) => qVessels[i]?.id === editingId
  })

  const alreadyAdded = new Set(qVessels.map((v) => v.vesselId).filter(Boolean) as string[])
  const availableVessels = vessels.filter((v) => !alreadyAdded.has(v.id))

  return (
    <div>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        Add vessels from the database or enter details manually. Vessel information will appear in
        the quotation document.
      </p>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px'
        }}
      >
        <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>Vessels ({qVessels.length})</h3>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            onClick={handleRefresh}
            className="btn-secondary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '0.78rem',
              padding: '5px 10px'
            }}
            title="Refresh vessel details from registry"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          {!showAddForm && (
            <button
              onClick={() => setShowAddForm(true)}
              className="btn-primary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}
            >
              <Plus size={14} /> Add Vessel
            </button>
          )}
        </div>
      </div>

      {showAddForm && (
        <div
          style={{
            padding: '16px',
            borderRadius: '10px',
            border: '1px solid var(--glass-border-color)',
            marginBottom: '20px',
            background: 'rgba(var(--accent-primary-rgb), 0.03)'
          }}
        >
          <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
            <button
              onClick={() => setAddMode('existing')}
              className={addMode === 'existing' ? 'btn-primary' : 'btn-secondary'}
              style={{ fontSize: '0.8rem', padding: '6px 14px' }}
            >
              From Registry
            </button>
            <button
              onClick={() => {
                setAddMode('fleet')
                loadFleets()
              }}
              className={addMode === 'fleet' ? 'btn-primary' : 'btn-secondary'}
              style={{
                fontSize: '0.8rem',
                padding: '6px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <Layers size={13} /> Add Fleet
            </button>
            <button
              onClick={() => setAddMode('new')}
              className={addMode === 'new' ? 'btn-primary' : 'btn-secondary'}
              style={{ fontSize: '0.8rem', padding: '6px 14px' }}
            >
              New Vessel
            </button>
          </div>
          {addMode === 'fleet' ? (
            <div>
              <Combobox
                aria-label="Fleet"
                autoFocus
                value={fleetSearch}
                onInputChange={setFleetSearch}
                options={availableFleets}
                getKey={(f) => f.id}
                getLabel={(f) => f.name}
                renderOption={(f) => (
                  <span
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      opacity: addingFleet ? 0.6 : 1
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>{f.name}</span>
                    <span
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-secondary)',
                        background: 'rgba(var(--accent-primary-rgb), 0.1)',
                        padding: '2px 8px',
                        borderRadius: '10px'
                      }}
                    >
                      {f.vesselCount} vessel{f.vesselCount !== 1 ? 's' : ''}
                    </span>
                  </span>
                )}
                onSelect={(f) => {
                  if (!addingFleet) void handleAddFleet(f.id)
                }}
                emptyText={
                  availableFleets.length === 0
                    ? 'No fleets with active vessels found'
                    : 'No fleets match your search'
                }
                placeholder="Search fleets..."
                style={{ maxWidth: '400px' }}
              />
              <div style={{ marginTop: '10px' }}>
                <button
                  onClick={() => {
                    setShowAddForm(false)
                    setFleetSearch('')
                  }}
                  className="btn-secondary"
                  style={{ fontSize: '0.82rem' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : addMode === 'existing' ? (
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <Combobox
                aria-label="Vessel from the registry"
                value={vesselSearch}
                onInputChange={(t) => {
                  setVesselSearch(t)
                  setSelectedVesselId('')
                }}
                options={availableVessels}
                filter={(list, typed) => {
                  const q = typed.toLowerCase()
                  return q
                    ? list.filter(
                        (v) =>
                          v.name.toLowerCase().includes(q) || v.imoNumber.toLowerCase().includes(q)
                      )
                    : list
                }}
                maxResults={20}
                getKey={(v) => v.id}
                getLabel={(v) => v.name}
                renderOption={(v) => (
                  <>
                    <span style={{ fontWeight: 600 }}>{v.name}</span>
                    <span
                      style={{
                        color: 'var(--text-secondary)',
                        marginLeft: '8px',
                        fontSize: '0.8rem'
                      }}
                    >
                      {v.imoNumber
                        ? `IMO: ${v.imoNumber}`
                        : v.registryNumber
                          ? `Reg. No.: ${v.registryNumber}`
                          : ''}
                    </span>
                  </>
                )}
                onSelect={(v) => {
                  setSelectedVesselId(v.id)
                  setVesselSearch(`${v.name} (IMO: ${v.imoNumber})`)
                }}
                emptyText={selectedVesselId ? 'Vessel selected: click Add' : 'No vessel matches'}
                placeholder="Search vessel by name or IMO..."
                style={{ flex: 1, maxWidth: '400px' }}
              />
              <button
                onClick={handleAddExisting}
                disabled={!selectedVesselId}
                className="btn-primary"
                style={{ fontSize: '0.82rem' }}
              >
                Add
              </button>
              <button
                onClick={() => {
                  setShowAddForm(false)
                  setVesselSearch('')
                }}
                className="btn-secondary"
                style={{ fontSize: '0.82rem' }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  marginBottom: '12px'
                }}
              >
                <button
                  onClick={() => setPasteText('')}
                  className="btn-secondary"
                  style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <ClipboardPaste size={13} /> Paste from email
                </button>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                  Paste the vessel details a broker or owner sent and the fields below fill in
                </span>
              </div>
              {pasteText !== null && (
                <PasteVesselModal
                  text={pasteText}
                  onTextChange={setPasteText}
                  lists={{
                    flags: flagStatesLocal,
                    types: vesselTypesLocal,
                    societies: classSocietiesLocal
                  }}
                  onClose={() => setPasteText(null)}
                  onFill={(found) => {
                    setNewData((p) => ({ ...p, ...found }))
                    setPasteText(null)
                    const n = Object.keys(found).length
                    showSuccess(
                      `${n} field${n === 1 ? '' : 's'} filled: check them, then Add Vessel`
                    )
                  }}
                />
              )}
              <div className="form-grid cols-2" style={{ maxWidth: '600px', marginBottom: '12px' }}>
                {(
                  [
                    ['name', 'Name', 'text', true],
                    ['imoNumber', 'IMO number', 'text', false],
                    ['registryNumber', 'Registry No.', 'text', true],
                    ['builtYear', 'Built year', 'number', false],
                    ['rebuiltYear', 'Rebuilt year', 'number', false],
                    ['grossTonnage', 'Gross tonnage', 'number', false],
                    ['callSign', 'Call sign', 'text', false]
                  ] as [keyof typeof EMPTY_NEW_VESSEL, string, string, boolean][]
                ).map(([field, label, type, upper]) => (
                  <Field
                    key={field}
                    label={label}
                    required={field === 'name'}
                    hint={
                      field === 'imoNumber' ? imoWarning(newData.imoNumber) || undefined : undefined
                    }
                  >
                    <input
                      type={type}
                      value={newData[field]}
                      onChange={(e) =>
                        setNewData((p) => ({
                          ...p,
                          [field]: upper ? e.target.value.toUpperCase() : e.target.value
                        }))
                      }
                      style={upper ? { textTransform: 'uppercase' } : undefined}
                    />
                  </Field>
                ))}
                {/* Flag combobox */}
                <Field label="Flag">
                  <Combobox
                    aria-label="Flag"
                    value={newData.flag}
                    onInputChange={(t) => setNewData((p) => ({ ...p, flag: t }))}
                    options={flagStatesLocal}
                    filter={filterFlags}
                    getKey={(f) => f.id}
                    getLabel={(f) => f.name}
                    getDetail={(f) => (f.iso3Code ? `(${f.iso3Code})` : null)}
                    onSelect={(f) => setNewData((p) => ({ ...p, flag: f.name }))}
                    // A typed name or code that is a flag becomes that flag's name
                    onBlur={() =>
                      setNewData((p) => {
                        const typed = p.flag.trim().toLowerCase()
                        const hit = flagStatesLocal.find(
                          (f) =>
                            f.name?.toLowerCase() === typed || f.iso3Code?.toLowerCase() === typed
                        )
                        return hit && hit.name !== p.flag ? { ...p, flag: hit.name } : p
                      })
                    }
                    placeholder="Search flag states..."
                    emptyText="No flag matches. Check the spelling or type the 3-letter code."
                  />
                </Field>
                {/* Vessel Type combobox */}
                <Field label="Vessel type">
                  <Combobox
                    aria-label="Vessel type"
                    value={newData.vesselType}
                    onInputChange={(t) => setNewData((p) => ({ ...p, vesselType: t }))}
                    options={vesselTypesLocal}
                    filter={filterTypes}
                    getDetail={(t) => t.description || null}
                    maxResults={10}
                    getKey={(t) => t.id}
                    getLabel={(t) => t.name || ''}
                    onSelect={(t) => setNewData((p) => ({ ...p, vesselType: t.name }))}
                    autoHighlight={false}
                    emptyText="No type matches: the text is kept as typed"
                    placeholder="Search vessel types..."
                  />
                </Field>
                {/* Classification: by name or abbreviation */}
                <Field label="Classification">
                  <ClassSocietyInput
                    value={newData.classification}
                    onChange={(v) => setNewData((p) => ({ ...p, classification: v }))}
                    societies={classSocietiesLocal}
                  />
                </Field>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={handleAddNew}
                  className="btn-primary"
                  style={{ fontSize: '0.82rem' }}
                >
                  Add Vessel
                </button>
                <button
                  onClick={() => {
                    setShowAddForm(false)
                    setNewData(EMPTY_NEW_VESSEL)
                  }}
                  className="btn-secondary"
                  style={{ fontSize: '0.82rem' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {qVessels.length === 0 && !showAddForm && (
        <p style={{ color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.85rem' }}>
          No vessels added yet. Click &quot;Add Vessel&quot; to begin.
        </p>
      )}

      {qVessels.map((qv, qIdx) => {
        const reg = qv.vesselId ? vessels.find((v) => v.id === qv.vesselId) : null
        // Show the per-quotation snapshot (what is exported), falling back to the linked registry
        // record. Use the "Refresh" button to re-sync the snapshot from the registry.
        const name = qv.name || reg?.name || '(unnamed)'
        const imo = qv.imoNumber || reg?.imoNumber
        const registry = qv.registryNumber || reg?.registryNumber
        const built = qv.builtYear || reg?.builtYear
        const rebuilt = qv.rebuiltYear || reg?.rebuiltYear
        const gt = qv.grossTonnage || reg?.grossTonnage
        const flag = qv.flag
        const vtype = qv.vesselType || reg?.vesselType
        const classif = qv.classification || (qv.vesselId ? vesselClassNames[qv.vesselId] : '')
        const callSign = qv.callSign || reg?.callSign
        const isEditing = editingId === qv.id
        return (
          <div
            key={qv.id}
            {...vesselSort.rowProps(qIdx)}
            style={{
              padding: '14px 16px',
              borderRadius: '10px',
              border: '1px solid var(--table-border)',
              marginBottom: '10px',
              display: 'flex',
              gap: '12px',
              alignItems: 'flex-start'
            }}
          >
            {qVessels.length > 1 && !isEditing && (
              <div style={{ paddingTop: '11px' }}>
                <DragHandle {...vesselSort.handleProps(qIdx, `Move vessel ${name}`)} />
              </div>
            )}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: '38px',
                height: '38px',
                borderRadius: '8px',
                background: 'rgba(var(--accent-primary-rgb), 0.12)',
                color: 'var(--accent-primary)',
                fontWeight: 700,
                fontSize: '0.9rem',
                fontFamily: 'monospace',
                flexShrink: 0
              }}
            >
              {qv.vesselLabel}
            </div>
            {isEditing ? (
              <div style={{ flex: 1 }}>
                <div className="form-grid cols-2">
                  {(
                    [
                      ['name', 'Name', true],
                      ['imoNumber', 'IMO number', true],
                      ['registryNumber', 'Registry No.', true],
                      ['builtYear', 'Built year', false],
                      ['rebuiltYear', 'Rebuilt year', false],
                      ['grossTonnage', 'Gross tonnage', false],
                      ['callSign', 'Call sign', true],
                      ['flag', 'Flag', false],
                      ['vesselType', 'Vessel type', false],
                      ['classification', 'Classification', false]
                    ] as [keyof typeof EMPTY_NEW_VESSEL, string, boolean][]
                  ).map(([field, label, upper]) => (
                    <Field
                      key={field}
                      label={label}
                      required={field === 'name'}
                      hint={
                        field === 'imoNumber'
                          ? imoWarning(editData.imoNumber) || undefined
                          : undefined
                      }
                    >
                      {field === 'classification' ? (
                        <ClassSocietyInput
                          value={editData.classification}
                          onChange={(v) => setEditData((p) => ({ ...p, classification: v }))}
                          societies={classSocietiesLocal}
                        />
                      ) : field === 'flag' ? (
                        // Same pick-lists as New Vessel
                        <Combobox
                          aria-label="Flag"
                          value={editData.flag}
                          onInputChange={(t) => setEditData((p) => ({ ...p, flag: t }))}
                          options={flagStatesLocal}
                          filter={filterFlags}
                          getKey={(f) => f.id}
                          getLabel={(f) => f.name}
                          getDetail={(f) => (f.iso3Code ? `(${f.iso3Code})` : null)}
                          onSelect={(f) => setEditData((p) => ({ ...p, flag: f.name }))}
                          onBlur={() =>
                            setEditData((p) => {
                              const typed = p.flag.trim().toLowerCase()
                              const hit = flagStatesLocal.find(
                                (f) =>
                                  f.name?.toLowerCase() === typed ||
                                  f.iso3Code?.toLowerCase() === typed
                              )
                              return hit && hit.name !== p.flag ? { ...p, flag: hit.name } : p
                            })
                          }
                          placeholder="Search flag states..."
                          emptyText="No flag matches. Check the spelling or type the 3-letter code."
                        />
                      ) : field === 'vesselType' ? (
                        <Combobox
                          aria-label="Vessel type"
                          value={editData.vesselType}
                          onInputChange={(t) => setEditData((p) => ({ ...p, vesselType: t }))}
                          options={vesselTypesLocal}
                          filter={filterTypes}
                          maxResults={10}
                          getKey={(t) => t.id}
                          getLabel={(t) => t.name || ''}
                          getDetail={(t) => t.description || null}
                          onSelect={(t) => setEditData((p) => ({ ...p, vesselType: t.name }))}
                          autoHighlight={false}
                          emptyText="No type matches: the text is kept as typed"
                          placeholder="Search vessel types..."
                        />
                      ) : (
                        <input
                          type="text"
                          value={editData[field]}
                          onChange={(e) =>
                            setEditData((p) => ({
                              ...p,
                              [field]: upper ? e.target.value.toUpperCase() : e.target.value
                            }))
                          }
                          style={upper ? { textTransform: 'uppercase' } : undefined}
                        />
                      )}
                    </Field>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                  <button
                    onClick={handleSaveEdit}
                    className="btn-primary"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '0.8rem'
                    }}
                  >
                    <Check size={14} /> Save
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    className="btn-secondary"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '0.8rem'
                    }}
                  >
                    <X size={14} /> Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', textTransform: 'uppercase' }}>
                  {name}
                </div>
                <div
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    marginTop: '4px',
                    display: 'flex',
                    gap: '14px',
                    flexWrap: 'wrap'
                  }}
                >
                  {imo && <span>IMO: {imo}</span>}
                  {registry && <span>Reg. No.: {registry}</span>}
                  {built && <span>Built: {rebuilt ? `${built}/${rebuilt}` : built}</span>}
                  {gt && <span>GT: {Number(gt).toLocaleString()}</span>}
                  {flag && <span>Flag: {flag}</span>}
                  {vtype && <span>Type: {vtype}</span>}
                  {classif && <span>Class: {classif}</span>}
                  {callSign && <span>Call Sign: {callSign}</span>}
                  {reg && (
                    <span style={{ color: 'var(--accent-primary)', fontSize: '0.7rem' }}>
                      ● From registry
                    </span>
                  )}
                </div>
              </div>
            )}
            {!isEditing && (
              <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                <button
                  onClick={() => startEdit(qv)}
                  title="Edit vessel details"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: '4px'
                  }}
                >
                  <Pencil size={16} />
                </button>
                <button
                  onClick={() => handleDelete(qv.id)}
                  title="Remove vessel"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--danger)',
                    padding: '4px'
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            )}
          </div>
        )
      })}

      {quotation.quotationTypeCode === 'C' && (
        <div
          style={{
            marginTop: '16px',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid var(--input-border)'
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
              fontSize: '0.85rem'
            }}
          >
            <input
              type="checkbox"
              checked={quotation.anyOtherVessel || false}
              onChange={(e) => {
                window.api
                  .updateQuotation(quotation.id, { anyOtherVessel: e.target.checked })
                  .then(ok)
                setQ?.((p) => ({ ...p, anyOtherVessel: e.target.checked }))
              }}
              style={{ width: '18px', height: '18px', accentColor: 'var(--accent-primary)' }}
            />
            Any other vessel(s) to be agreed by Insurers in advance
          </label>
        </div>
      )}
    </div>
  )
}
