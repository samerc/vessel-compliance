import { imoWarning } from '../../../shared/vesselNumbers'
import React, { lazy, Suspense, useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  Ship,
  ChevronRight,
  ChevronDown,
  Hash,
  Search,
  Filter,
  ArrowUpDown,
  Loader2,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Plus,
  X,
  CheckSquare,
  Square,
  Download,
  GitCompareArrows,
  SlidersHorizontal,
  Inbox
} from 'lucide-react'
import { OPEN_FILING_EVENT } from './DocumentFiling'
import { Vessel, Fleet, SanctionsMatch, VesselQueryParams, FlagState } from '../../../shared/types'
import { getFlagClass } from '../utils/countryCodeMap'
import { decideSanctionsSubject, recheckUpdate } from '../utils/sanctionsDecision'
import 'flag-icons/css/flag-icons.min.css'
import { OfacService } from '../services/OfacService'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import SanctionsModal from './SanctionsModal'
import ColumnSelector from './ColumnSelector'
import { useColumnPrefs, type ColumnDef } from '../utils/useColumnPrefs'
import { PageHeader, SanctionsBadge, EmptyState, Field, Badge } from './ui'
import { vesselDocCounts, type VesselDocCounts } from '../utils/vesselDocCompliance'

import { ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import { useRequestedSubTab, type SubTabProps } from '../utils/useRequestedSubTab'
import VesselCompareModal from './VesselCompareModal'
import ReactivateVesselsModal from './ReactivateVesselsModal'

// "More filters" panel (the former Vessel Filter page), loaded when first opened
const VesselFilter = lazy(() => import('./VesselFilter'))

// Loaded on first open: VesselDetail pulls in the Excel/PDF export libraries, which kept them
// in the startup bundle
const VesselDetail = lazy(() => import('./VesselDetail'))

// Simple debounce hook implementation if not available
function useDebounceValue<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value)
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedValue(value), delay)
    return () => clearTimeout(handler)
  }, [value, delay])
  return debouncedValue
}

export default function VesselManager({
  initialVesselId,
  initialVesselSection,
  initialSurveyId,
  onClearInitialVessel,
  onNavigateBack,
  navigateBackLabel,
  onNavigateToQuotation,
  openCreate,
  onCreateConsumed,
  subTab,
  subTabNonce
}: SubTabProps & {
  initialVesselId?: string | null
  initialVesselSection?:
    'documents' | 'assureds' | 'surveys' | 'policies' | 'timeline' | 'quotations'
  /** With initialVesselSection 'surveys': the survey to open */
  initialSurveyId?: string | null
  onClearInitialVessel?: () => void
  onNavigateBack?: () => void
  navigateBackLabel?: string
  onNavigateToQuotation?: (quotationId: string) => void
  openCreate?: boolean
  onCreateConsumed?: () => void
} = {}): React.JSX.Element {
  const [vessels, setVessels] = useState<Vessel[]>([])
  const [fleets, setFleets] = useState<Fleet[]>([])
  const [selectedVessel, setSelectedVessel] = useState<Vessel | null>(null)
  const [openInEditMode, setOpenInEditMode] = useState(false)
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  // "More filters" panel instead of the plain list (stays on when coming back from a vessel)
  const [showFilters, setShowFilters] = useState(false)
  useRequestedSubTab(subTab, subTabNonce, ['list', 'filter'] as const, (k) => {
    setSelectedVessel(null)
    setShowFilters(k === 'filter')
  })
  const [showCompare, setShowCompare] = useState(false)

  // Pagination State
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(25)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [isLoading, setIsLoading] = useState(false)

  // UI State
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearch = useDebounceValue(searchTerm, 500)

  const [fleetFilter, setFleetFilter] = useState('all')
  const [sortField, setSortField] = useState<'name' | 'imoNumber'>('name')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active')
  // Document compliance per vessel (vessel documents only) and the chip filter on it
  const [docFilter, setDocFilter] = useState<'all' | 'missing' | 'expired' | 'soon'>('all')
  const [docCounts, setDocCounts] = useState<Map<string, VesselDocCounts> | null>(null)
  const [vesselActive, setVesselActive] = useState<Map<string, boolean>>(new Map())

  // Fleet combobox state for per-vessel assignment
  const [fleetComboOpen, setFleetComboOpen] = useState<string | null>(null) // vesselId of open combobox
  const [fleetComboSearch, setFleetComboSearch] = useState('')
  const [fleetComboCreating, setFleetComboCreating] = useState(false)
  const [fleetComboNewName, setFleetComboNewName] = useState('')

  // Add Mode
  const [newVessel, setNewVessel] = useState({
    name: '',
    imo: '',
    registry: '',
    fleetId: '',
    customerId: '',
    customerType: '' as '' | 'broker' | 'direct'
  })
  const [isAdding, setIsAdding] = useState(false)
  const [showQuickAdd, setShowQuickAdd] = useState(false)
  // Open the quick-add form when the parent requests it (adjust state during render on prop change)
  const [prevOpenCreate, setPrevOpenCreate] = useState<boolean | undefined>(undefined)
  if (openCreate !== prevOpenCreate) {
    setPrevOpenCreate(openCreate)
    if (openCreate && hasPermission('vessels:create')) setShowQuickAdd(true)
  }
  // Latest parent callbacks, so the effects below do not re-run when the parent re-renders
  const onCreateConsumedRef = useRef(onCreateConsumed)
  const onClearInitialVesselRef = useRef(onClearInitialVessel)
  const initialVesselSectionRef = useRef(initialVesselSection)
  const initialSurveyIdRef = useRef(initialSurveyId)
  useEffect(() => {
    onCreateConsumedRef.current = onCreateConsumed
    onClearInitialVesselRef.current = onClearInitialVessel
    initialVesselSectionRef.current = initialVesselSection
    initialSurveyIdRef.current = initialSurveyId
  })
  const [appliedSurveyId, setAppliedSurveyId] = useState<string | null>(null)
  useEffect(() => {
    if (openCreate) onCreateConsumedRef.current?.()
  }, [openCreate])

  // Add-form fleet combo trigger position (dropdown rendered via portal to avoid clipping)
  const addFleetBtnRef = useRef<HTMLButtonElement>(null)
  const [addFleetRect, setAddFleetRect] = useState<DOMRect | null>(null)

  const [flagStates, setFlagStates] = useState<FlagState[]>([])

  // Bulk selection state
  const [selectMode, setSelectMode] = useState(false)
  const [bulkActivating, setBulkActivating] = useState(false)
  const [selectedVesselIds, setSelectedVesselIds] = useState<Set<string>>(new Set())
  const [bulkFleetDropdown, setBulkFleetDropdown] = useState(false)
  const [newFleetInput, setNewFleetInput] = useState(false)
  const [newFleetName, setNewFleetName] = useState('')

  // Column preferences
  const VESSEL_COLUMNS: ColumnDef[] = [
    { id: 'name', label: 'Vessel Name', defaultVisible: true },
    { id: 'imo', label: 'IMO Number', defaultVisible: true },
    { id: 'vesselType', label: 'Vessel Type', defaultVisible: true },
    { id: 'sanctions', label: 'Sanctions', defaultVisible: true },
    { id: 'compliance', label: 'Documents', defaultVisible: true },
    { id: 'fleet', label: 'Fleet', defaultVisible: true },
    { id: 'actions', label: 'Actions', defaultVisible: true }
  ]
  const { visibleColumns, setVisibleColumns } = useColumnPrefs('vessels', VESSEL_COLUMNS)
  const visibleSet = new Set(visibleColumns)

  // Section and back-navigation tracking for external navigation
  const [appliedSection, setAppliedSection] = useState<
    'documents' | 'assureds' | 'surveys' | 'policies' | 'timeline' | 'quotations' | undefined
  >(undefined)
  const [navigatedExternally, setNavigatedExternally] = useState(false)

  // Sanctions checking state
  const [checkingVesselId, setCheckingVesselId] = useState<string | null>(null)

  // Sanctions modal state
  const [sanctionsModal, setSanctionsModal] = useState<{
    show: boolean
    searchedName: string
    matches: SanctionsMatch[]
    vesselId?: string
  }>({ show: false, searchedName: '', matches: [] })

  // Load initial fleets
  useEffect(() => {
    const loadStaticData = async (): Promise<void> => {
      const [fData, fsData] = await Promise.all([
        window.api.getFleets(),
        window.api.getFlagStates()
      ])
      setFleets(Array.isArray(fData) ? fData : [])
      setFlagStates(Array.isArray(fsData) ? fsData : [])
    }
    loadStaticData()
  }, [])

  // Open vessel by ID from external navigation
  useEffect(() => {
    if (!initialVesselId) return
    let alive = true
    // Capture section NOW (synchronously) before the async gap clears it
    const sectionToApply = initialVesselSectionRef.current
    const surveyToApply = initialSurveyIdRef.current ?? null
    ;(async () => {
      const allVessels = await window.api.getVessels()
      // A newer pick (e.g. a second Recent click) wins over this slower load
      if (!alive) return
      const vessel = Array.isArray(allVessels)
        ? allVessels.find((v: Vessel) => v.id === initialVesselId)
        : undefined
      if (vessel) {
        setAppliedSection(sectionToApply)
        setAppliedSurveyId(surveyToApply)
        setNavigatedExternally(true)
        setOpenInEditMode(false)
        setSelectedVessel(vessel)
      }
      onClearInitialVesselRef.current?.()
    })()
    return () => {
      alive = false
    }
  }, [initialVesselId])

  // Reset page when filters change (adjust state during render, before the load effect runs)
  const filterKey = JSON.stringify([debouncedSearch, fleetFilter, statusFilter, limit, docFilter])
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey)
    setPage(1)
  }

  // Load vessels when params change (bump reloadKey to reload with the same params)
  const [reloadKey, setReloadKey] = useState(0)
  const loadData = (): void => setReloadKey((k) => k + 1)
  useEffect(() => {
    let alive = true
    const run = async (): Promise<void> => {
      setIsLoading(true)
      try {
        const params: VesselQueryParams = {
          page,
          limit,
          search: debouncedSearch,
          fleetId: fleetFilter,
          status: statusFilter,
          sortField,
          sortOrder,
          ...(docFilter !== 'all' && docCounts
            ? {
                vesselIds: [...docCounts].filter(([, c]) => c[docFilter] > 0).map(([id]) => id)
              }
            : {})
        }

        const result = await window.api.getVesselsPaginated(params)
        if (!alive) return
        setVessels(Array.isArray(result?.data) ? result.data : [])
        setTotal(result?.total ?? 0)
        setTotalPages(result?.totalPages ?? 1)
      } catch (error) {
        console.error('Failed to load vessels:', error)
        if (alive) showError('Failed to load vessels')
      } finally {
        if (alive) setIsLoading(false)
      }
    }
    void run()
    return () => {
      alive = false
    }
  }, [
    page,
    limit,
    debouncedSearch,
    fleetFilter,
    statusFilter,
    sortField,
    sortOrder,
    reloadKey,
    showError,
    docFilter,
    docCounts
  ])

  // Document counts for every vessel (same rule as the Compliance Center), reloaded with the list
  useEffect(() => {
    let alive = true
    Promise.all([
      window.api.getVessels(),
      window.api.getVesselDocuments(),
      window.api.getDocumentTypes(),
      window.api.getVesselPolicyExpiries()
    ])
      .then(([vs, ds, ts, pe]) => {
        if (!alive) return
        const list = Array.isArray(vs) ? vs : []
        setVesselActive(new Map(list.map((v) => [v.id, v.isActive !== false])))
        setDocCounts(
          vesselDocCounts(
            list,
            Array.isArray(ds) ? ds : [],
            Array.isArray(ts) ? ts : [],
            pe && typeof pe === 'object' && !('error' in pe) ? (pe as Record<string, string>) : {}
          )
        )
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [reloadKey])

  // Vessels per chip, within the status filter
  const docChipCounts = (() => {
    const c = { missing: 0, expired: 0, soon: 0 }
    if (!docCounts) return c
    for (const [id, n] of docCounts) {
      const active = vesselActive.get(id) !== false
      if (statusFilter === 'active' && !active) continue
      if (statusFilter === 'inactive' && active) continue
      if (n.missing) c.missing++
      if (n.expired) c.expired++
      if (n.soon) c.soon++
    }
    return c
  })()

  const handleAddVessel = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newVessel.name.trim() || (!newVessel.imo.trim() && !newVessel.registry.trim())) {
      showError(
        !newVessel.name.trim()
          ? 'Enter the vessel name'
          : 'Enter the IMO number or, for a vessel without one, its registry number'
      )
      return
    }

    setIsAdding(true)
    try {
      // Scan OFAC
      const scan = await OfacService.checkNewRecord(newVessel.name)
      if (scan.warning) showError(scan.warning)

      const result = await window.api.addVessel({
        name: newVessel.name.trim(),
        imoNumber: newVessel.imo.trim(),
        registryNumber: newVessel.registry.trim() || undefined,
        fleetId: newVessel.fleetId,
        customerId: newVessel.customerId || undefined,
        customerType: newVessel.customerType || undefined,
        ...scan.fields,
        isActive: true
      })

      if (!result.success || !result.data) {
        showError(result.message || 'Failed to register vessel')
        return
      }

      const vessel = result.data
      setNewVessel({
        name: '',
        imo: '',
        registry: '',
        fleetId: '',
        customerId: '',
        customerType: ''
      })
      showSuccess(`Vessel "${vessel.name}" registered successfully`)
      loadData()
      setOpenInEditMode(true)
      setSelectedVessel(vessel)

      // Show modal if potential matches found
      if (scan.result?.matchFound && scan.result.matches.length > 0) {
        setSanctionsModal({
          show: true,
          searchedName: newVessel.name,
          matches: scan.result.matches,
          vesselId: vessel.id
        })
      }
    } catch (error) {
      console.error('Add vessel error:', error)
      showError('An unexpected error occurred')
    } finally {
      setIsAdding(false)
    }
  }

  const handleUpdateFleet = async (vesselId: string, fleetId: string): Promise<void> => {
    await window.api.updateVessel(vesselId, { fleetId: fleetId })
    loadData()
  }

  const toggleSort = (field: 'name' | 'imoNumber'): void => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const handleOfacRecheck = async (vessel: Vessel): Promise<void> => {
    setCheckingVesselId(vessel.id)
    try {
      const result = await OfacService.checkSanctions(vessel.name)
      const autoMark = result.autoMarkCleanOnCheck ?? true
      if (result.status !== 'CLEARED' || autoMark) {
        await window.api.updateVessel(vessel.id, recheckUpdate(vessel.ofacStatus, result))
        loadData()
      } else {
        showSuccess('Sanctions check complete: no matches found above threshold')
      }

      if (result.matchFound && result.matches.length > 0) {
        setSanctionsModal({
          show: true,
          searchedName: vessel.name,
          matches: result.matches,
          vesselId: vessel.id
        })
      }
    } catch (error) {
      showError(
        (error instanceof Error ? error.message : '') || 'Sanctions check failed. Please try again.'
      )
    } finally {
      setCheckingVesselId(null)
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
      loadData()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save the decision')
    }
  }
  const handleMarkClean = (note: string): Promise<void> => decideFromModal('cleared', note)
  const handleConfirmMatch = (note: string): Promise<void> => decideFromModal('sanctioned', note)

  // Bulk operations
  const toggleSelectVessel = (vesselId: string): void => {
    setSelectedVesselIds((prev) => {
      const next = new Set(prev)
      if (next.has(vesselId)) next.delete(vesselId)
      else next.add(vesselId)
      return next
    })
  }

  const toggleSelectAll = (): void => {
    if (selectedVesselIds.size === vessels.length) {
      setSelectedVesselIds(new Set())
    } else {
      setSelectedVesselIds(new Set(vessels.map((v) => v.id)))
    }
  }

  const handleCreateFleetAndAssign = async (): Promise<void> => {
    if (!newFleetName.trim()) return
    try {
      const created = ok(await window.api.addFleet({ name: newFleetName.trim() }))
      setFleets((prev) => [...prev, created])
      setNewFleetName('')
      setNewFleetInput(false)
      await handleBulkAssignFleet(created.id)
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to create fleet')
    }
  }

  const handleBulkAssignFleet = async (fleetId: string): Promise<void> => {
    try {
      await window.api.bulkAssignFleet([...selectedVesselIds], fleetId)
      showSuccess(`Assigned ${selectedVesselIds.size} vessel(s) to fleet`)
      setSelectedVesselIds(new Set())
      setBulkFleetDropdown(false)
      loadData()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to assign fleet')
    }
  }

  const handleBulkChangeStatus = async (isActive: boolean): Promise<void> => {
    const n = selectedVesselIds.size
    if (n === 0) return
    if (isActive) {
      setBulkActivating(true)
      return
    }
    if (
      !(await confirmDialog(
        `Set ${n} vessel${n === 1 ? '' : 's'} inactive? Their active policies become inactive too, and they leave renewals, survey lists and compliance alerts.`,
        { title: 'Set inactive', confirmLabel: 'Set inactive', isDangerous: true }
      ))
    )
      return
    await applyBulkStatus(false)
  }

  const applyBulkStatus = async (isActive: boolean, policyIds?: string[]): Promise<void> => {
    try {
      await window.api.bulkSetVesselStatus([...selectedVesselIds], isActive, policyIds)
      showSuccess(
        `Updated ${selectedVesselIds.size} vessel(s) to ${isActive ? 'active' : 'inactive'}`
      )
      setSelectedVesselIds(new Set())
      loadData()
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to update status')
    }
  }

  const handleBulkExport = (): void => {
    const selected = vessels.filter((v) => selectedVesselIds.has(v.id))
    if (selected.length === 0) return
    // Build CSV content
    const headers = ['Name', 'IMO Number', 'Fleet', 'Status', 'Sanctions']
    const rows = selected.map((v) => [
      v.name,
      v.imoNumber,
      fleets.find((f) => f.id === v.fleetId)?.name || 'Standalone',
      v.isActive ? 'Active' : 'Inactive',
      v.ofacStatus || 'NOT CHECKED'
    ])
    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((c) => `"${(c || '').replace(/"/g, '""')}"`).join(','))
    ].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `vessels-export-${new Date().toISOString().split('T')[0]}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showSuccess(`Exported ${selected.length} vessel(s)`)
  }

  const handleViewPotentialMatch = async (vessel: Vessel): Promise<void> => {
    setCheckingVesselId(vessel.id)
    try {
      const result = await OfacService.checkSanctions(vessel.name)
      if (result.matches.length > 0) {
        setSanctionsModal({
          show: true,
          searchedName: vessel.name,
          matches: result.matches,
          vesselId: vessel.id
        })
      }
    } catch (error) {
      showError(
        (error instanceof Error ? error.message : '') ||
          'Failed to load sanctions data. Please try again.'
      )
    } finally {
      setCheckingVesselId(null)
    }
  }

  const OfacBadge = ({ vessel }: { vessel: Vessel }): React.JSX.Element => (
    <SanctionsBadge
      status={vessel.ofacStatus}
      checking={checkingVesselId === vessel.id}
      checkedAt={vessel.ofacCheckedAt}
      onReview={() => handleViewPotentialMatch(vessel)}
      onRecheck={() => handleOfacRecheck(vessel)}
    />
  )

  if (selectedVessel) {
    const handleBack =
      navigatedExternally && onNavigateBack
        ? () => {
            onNavigateBack()
            setSelectedVessel(null)
            setAppliedSection(undefined)
            setNavigatedExternally(false)
            setOpenInEditMode(false)
          }
        : () => {
            setSelectedVessel(null)
            setAppliedSection(undefined)
            setNavigatedExternally(false)
            setOpenInEditMode(false)
            loadData()
          }
    const backLabel =
      navigatedExternally && navigateBackLabel ? navigateBackLabel : 'Back to Vessels'
    return (
      <Suspense
        fallback={
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            Loading...
          </div>
        }
      >
        <VesselDetail
          key={selectedVessel.id}
          vessel={selectedVessel}
          backLabel={backLabel}
          onBack={handleBack}
          initialSection={appliedSection}
          initialSurveyId={appliedSurveyId}
          initialEditing={openInEditMode}
          onNavigateToQuotation={onNavigateToQuotation}
        />
      </Suspense>
    )
  }

  // Opens a vessel picked in the "More filters" results
  const openVesselById = async (vesselId: string): Promise<void> => {
    try {
      const all = await window.api.getVessels()
      const vessel = Array.isArray(all) ? all.find((v: Vessel) => v.id === vesselId) : undefined
      if (!vessel) {
        showError('Vessel not found')
        return
      }
      setAppliedSection(undefined)
      setNavigatedExternally(false)
      setOpenInEditMode(false)
      setSelectedVessel(vessel)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to open the vessel')
    }
  }

  if (showFilters) {
    return (
      <div className="fade-in page">
        <PageHeader
          icon={<Ship size={26} />}
          title="Vessels"
          subtitle="More filters: policies, flag, class, type, age, tonnage and customer."
        />
        <Suspense
          fallback={
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              Loading...
            </div>
          }
        >
          <VesselFilter
            onNavigateToVessel={(id) => void openVesselById(id)}
            onClose={() => setShowFilters(false)}
          />
        </Suspense>
      </div>
    )
  }

  return (
    <div className="fade-in page">
      <PageHeader
        icon={<Ship size={26} />}
        title="Vessels"
        subtitle="Search, filter, and manage all vessels across your fleets."
        actions={
          <>
            {hasPermission('documents:upload') && (
              <button
                onClick={() => window.dispatchEvent(new Event(OPEN_FILING_EVENT))}
                className="btn-secondary"
                title="Drop files from Outlook or Downloads: the vessel and document type are suggested, then they are moved, renamed and linked"
              >
                <Inbox size={18} />
                File documents
              </button>
            )}
            {hasPermission('vessels:create') && !showQuickAdd && (
              <button onClick={() => setShowQuickAdd(true)} className="btn-primary">
                <Plus size={18} />
                Add Vessel
              </button>
            )}
          </>
        }
      />

      {bulkActivating && (
        <ReactivateVesselsModal
          vesselIds={[...selectedVesselIds]}
          title={`Set ${selectedVesselIds.size} vessel${selectedVesselIds.size === 1 ? '' : 's'} active?`}
          onClose={() => setBulkActivating(false)}
          onConfirm={(ids) => applyBulkStatus(true, ids)}
        />
      )}

      {showQuickAdd && (
        <section
          className="glass-card fade-in"
          style={{
            padding: '24px',
            marginBottom: '32px',
            border: '1px solid var(--accent-border)'
          }}
        >
          <h3 style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Ship size={20} color="var(--accent-primary)" /> Quick Register
          </h3>
          <form onSubmit={handleAddVessel}>
            <div className="form-grid">
              <Field label="Vessel name" htmlFor="qr-vessel-name">
                <input
                  id="qr-vessel-name"
                  type="text"
                  value={newVessel.name}
                  onChange={(e) =>
                    setNewVessel({ ...newVessel, name: e.target.value.toUpperCase() })
                  }
                  style={{ textTransform: 'uppercase' }}
                  placeholder="Vessel Name"
                />
              </Field>
              <Field
                label="IMO number"
                htmlFor="qr-vessel-imo"
                hint={imoWarning(newVessel.imo) || undefined}
              >
                <input
                  id="qr-vessel-imo"
                  type="text"
                  value={newVessel.imo}
                  onChange={(e) => setNewVessel({ ...newVessel, imo: e.target.value })}
                  placeholder="IMO No."
                />
              </Field>
              <Field
                label="Registry No."
                htmlFor="qr-vessel-registry"
                hint={
                  !newVessel.imo.trim() && !newVessel.registry.trim()
                    ? 'Fill in the IMO number or, for a vessel without one, its registry number'
                    : undefined
                }
              >
                <input
                  id="qr-vessel-registry"
                  type="text"
                  value={newVessel.registry}
                  onChange={(e) =>
                    setNewVessel({ ...newVessel, registry: e.target.value.toUpperCase() })
                  }
                  placeholder="Registry / official No."
                />
              </Field>
              <Field label="Fleet">
                <div style={{ position: 'relative' }}>
                  <button
                    ref={addFleetBtnRef}
                    type="button"
                    onClick={() => {
                      if (fleetComboOpen === '__add__') {
                        setFleetComboOpen(null)
                        return
                      }
                      setAddFleetRect(addFleetBtnRef.current?.getBoundingClientRect() || null)
                      setFleetComboOpen('__add__')
                      setFleetComboSearch('')
                      setFleetComboCreating(false)
                      setFleetComboNewName('')
                    }}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      fontSize: '0.9rem',
                      background: 'var(--input-bg)',
                      border: '1px solid var(--input-border)',
                      color: 'var(--text-primary)',
                      fontFamily: 'inherit',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}
                    aria-label="Fleet assignment"
                  >
                    <span>
                      {newVessel.fleetId
                        ? fleets.find((f) => f.id === newVessel.fleetId)?.name || 'Unknown'
                        : 'Standalone'}
                    </span>
                    <ChevronDown size={14} style={{ opacity: 0.5 }} />
                  </button>
                  {fleetComboOpen === '__add__' &&
                    addFleetRect &&
                    createPortal(
                      <>
                        <div
                          style={{ position: 'fixed', inset: 0, zIndex: 2999 }}
                          onClick={() => setFleetComboOpen(null)}
                        />
                        <div
                          style={{
                            position: 'fixed',
                            top: addFleetRect.bottom + 2,
                            left: addFleetRect.left,
                            width: addFleetRect.width,
                            zIndex: 3000,
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--input-border)',
                            borderRadius: '8px',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                            maxHeight: '360px',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column'
                          }}
                        >
                          <input
                            type="text"
                            value={fleetComboSearch}
                            onChange={(e) => setFleetComboSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.preventDefault()
                            }}
                            placeholder="Search fleets..."
                            autoFocus
                            style={{
                              padding: '6px 10px',
                              border: 'none',
                              borderBottom: '1px solid var(--table-border)',
                              fontSize: '0.82rem',
                              background: 'transparent',
                              color: 'var(--text-primary)',
                              outline: 'none'
                            }}
                          />
                          <div style={{ overflowY: 'auto', flex: 1 }}>
                            <div
                              onClick={() => {
                                setNewVessel({ ...newVessel, fleetId: '' })
                                setFleetComboOpen(null)
                              }}
                              style={{
                                padding: '6px 10px',
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                background: !newVessel.fleetId
                                  ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                  : 'transparent',
                                fontWeight: !newVessel.fleetId ? 600 : 400
                              }}
                              onMouseEnter={(e) =>
                                (e.currentTarget.style.background =
                                  'rgba(var(--accent-primary-rgb), 0.06)')
                              }
                              onMouseLeave={(e) =>
                                (e.currentTarget.style.background = !newVessel.fleetId
                                  ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                  : 'transparent')
                              }
                            >
                              Standalone
                            </div>
                            {[...fleets]
                              .sort((a, b) => a.name.localeCompare(b.name))
                              .filter(
                                (f) =>
                                  !fleetComboSearch ||
                                  f.name.toLowerCase().includes(fleetComboSearch.toLowerCase())
                              )
                              .map((f) => (
                                <div
                                  key={f.id}
                                  onClick={() => {
                                    setNewVessel({ ...newVessel, fleetId: f.id })
                                    setFleetComboOpen(null)
                                  }}
                                  style={{
                                    padding: '6px 10px',
                                    fontSize: '0.85rem',
                                    cursor: 'pointer',
                                    background:
                                      newVessel.fleetId === f.id
                                        ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                        : 'transparent',
                                    fontWeight: newVessel.fleetId === f.id ? 600 : 400
                                  }}
                                  onMouseEnter={(e) =>
                                    (e.currentTarget.style.background =
                                      'rgba(var(--accent-primary-rgb), 0.06)')
                                  }
                                  onMouseLeave={(e) =>
                                    (e.currentTarget.style.background =
                                      newVessel.fleetId === f.id
                                        ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                        : 'transparent')
                                  }
                                >
                                  {f.name}
                                </div>
                              ))}
                          </div>
                          <div
                            style={{
                              borderTop: '1px solid var(--table-border)',
                              padding: '4px 6px'
                            }}
                          >
                            {fleetComboCreating ? (
                              <input
                                type="text"
                                value={fleetComboNewName}
                                onChange={(e) => setFleetComboNewName(e.target.value)}
                                placeholder="New fleet name..."
                                autoFocus
                                style={{
                                  width: '100%',
                                  padding: '4px 8px',
                                  fontSize: '0.82rem',
                                  borderRadius: '4px',
                                  border: '1px solid var(--input-border)',
                                  background: 'var(--input-bg)',
                                  color: 'var(--text-primary)'
                                }}
                                onKeyDown={async (e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    if (fleetComboNewName.trim()) {
                                      const newFleet = ok(
                                        await window.api.addFleet({
                                          name: fleetComboNewName.trim()
                                        })
                                      )
                                      setFleets((prev) => [...prev, newFleet])
                                      setNewVessel({ ...newVessel, fleetId: newFleet.id })
                                      setFleetComboOpen(null)
                                    }
                                  }
                                  if (e.key === 'Escape') setFleetComboCreating(false)
                                }}
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setFleetComboCreating(true)
                                  setFleetComboNewName('')
                                }}
                                style={{
                                  width: '100%',
                                  padding: '4px 8px',
                                  fontSize: '0.78rem',
                                  background: 'transparent',
                                  border: '1px dashed var(--input-border)',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  color: 'var(--accent-primary)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  justifyContent: 'center'
                                }}
                              >
                                <Plus size={12} /> Create Fleet
                              </button>
                            )}
                          </div>
                        </div>
                      </>,
                      document.body
                    )}
                </div>
              </Field>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowQuickAdd(false)
                  setNewVessel({
                    name: '',
                    imo: '',
                    registry: '',
                    fleetId: '',
                    customerId: '',
                    customerType: ''
                  })
                }}
              >
                <X size={16} /> Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={isAdding}>
                {isAdding && <Loader2 size={16} className="spinner" />}
                {isAdding ? 'Registering...' : 'Register'}
              </button>
            </div>
          </form>
        </section>
      )}

      <div style={{ display: 'flex', gap: '16px', marginBottom: '24px', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '250px' }}>
          <Search
            style={{
              position: 'absolute',
              left: '12px',
              top: '12px',
              color: 'var(--text-secondary)'
            }}
            size={18}
          />
          <input
            type="text"
            placeholder="Search by name or IMO..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', paddingLeft: '40px' }}
            aria-label="Search vessels"
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Filter size={18} color="var(--text-secondary)" />
          <select
            value={fleetFilter}
            onChange={(e) => setFleetFilter(e.target.value)}
            aria-label="Filter by fleet"
          >
            <option value="all">All Fleets</option>
            <option value="">Standalone</option>
            {[...fleets]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </select>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Status:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            aria-label="Filter by status"
          >
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
            <option value="all">All Vessels</option>
          </select>
        </div>
        <button
          onClick={() => {
            setSelectMode((prev) => {
              if (prev) setSelectedVesselIds(new Set())
              return !prev
            })
          }}
          className={selectMode ? 'btn-primary' : 'btn-secondary'}
          style={{
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.85rem'
          }}
          title={
            selectMode
              ? 'Hide the checkboxes'
              : 'Tick several vessels to assign a fleet, change status or export them together'
          }
        >
          <CheckSquare size={16} />
          {selectMode ? 'Done' : 'Bulk select'}
        </button>
      </div>

      {/* Document compliance chips (vessel documents; same rule as the Compliance Center) */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          flexWrap: 'wrap',
          margin: '-12px 0 16px'
        }}
      >
        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Documents:</span>
        {(
          [
            ['all', 'All'],
            ['missing', 'Missing'],
            ['expired', 'Expired'],
            ['soon', 'Expiring 30d']
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            className={docFilter === key ? 'chip active' : 'chip'}
            aria-pressed={docFilter === key}
            disabled={key !== 'all' && !docCounts}
            onClick={() => setDocFilter(key)}
          >
            {label}
            {key !== 'all' && docCounts && <span className="chip-count">{docChipCounts[key]}</span>}
          </button>
        ))}
        <button
          className="btn-ghost btn-sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => setShowFilters(true)}
          title="Policies, flag, class, type, age, tonnage and customer, with AND / OR, saved views and compare"
        >
          <SlidersHorizontal size={14} /> More filters
        </button>
      </div>

      {/* Bulk Action Toolbar */}
      {selectMode && selectedVesselIds.size > 0 && (
        <div
          className="glass-card fade-in"
          style={{
            padding: '10px 20px',
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            background: 'var(--accent-tint)',
            border: '1px solid var(--accent-border)',
            position: 'sticky',
            top: 0,
            zIndex: 10
          }}
        >
          <span style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--accent-primary)' }}>
            {selectedVesselIds.size} selected
          </span>
          <div style={{ width: '1px', height: '20px', background: 'var(--glass-border-color)' }} />
          {hasPermission('vessels:edit') && (
            <div style={{ position: 'relative' }}>
              <button
                className="btn-secondary"
                onClick={() => setBulkFleetDropdown(!bulkFleetDropdown)}
                style={{
                  padding: '6px 12px',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                Assign to Fleet <ChevronDown size={13} />
              </button>
              {bulkFleetDropdown && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    marginTop: '4px',
                    padding: '4px',
                    minWidth: '180px',
                    maxHeight: '200px',
                    overflowY: 'auto',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--glass-border-color)',
                    borderRadius: '8px',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
                    zIndex: 100
                  }}
                >
                  <div
                    onClick={() => handleBulkAssignFleet('')}
                    style={{
                      padding: '8px 10px',
                      cursor: 'pointer',
                      borderRadius: '4px',
                      fontSize: '0.85rem',
                      color: 'var(--text-secondary)'
                    }}
                    className="hover-effect"
                  >
                    Standalone
                  </div>
                  {[...fleets]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((f) => (
                      <div
                        key={f.id}
                        onClick={() => handleBulkAssignFleet(f.id)}
                        style={{
                          padding: '8px 10px',
                          cursor: 'pointer',
                          borderRadius: '4px',
                          fontSize: '0.85rem'
                        }}
                        className="hover-effect"
                      >
                        {f.name}
                      </div>
                    ))}
                  <div
                    style={{
                      borderTop: '1px solid var(--glass-border-color)',
                      marginTop: '4px',
                      paddingTop: '4px'
                    }}
                  >
                    {newFleetInput ? (
                      <div style={{ display: 'flex', gap: '4px', padding: '4px' }}>
                        <input
                          value={newFleetName}
                          onChange={(e) => setNewFleetName(e.target.value)}
                          placeholder="Fleet name"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newFleetName.trim())
                              handleCreateFleetAndAssign()
                            if (e.key === 'Escape') {
                              setNewFleetInput(false)
                              setNewFleetName('')
                            }
                          }}
                          aria-label="New fleet name"
                          style={{ flex: 1, minWidth: 0 }}
                        />
                        <button
                          onClick={handleCreateFleetAndAssign}
                          disabled={!newFleetName.trim()}
                          className="btn-primary"
                          style={{ padding: '3px 8px', fontSize: '0.75rem' }}
                        >
                          Add
                        </button>
                      </div>
                    ) : (
                      <div
                        onClick={() => setNewFleetInput(true)}
                        style={{
                          padding: '8px 10px',
                          cursor: 'pointer',
                          borderRadius: '4px',
                          fontSize: '0.82rem',
                          color: 'var(--accent-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                        className="hover-effect"
                      >
                        <Plus size={13} /> Create New Fleet
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {hasPermission('vessels:edit') && (
            <div style={{ position: 'relative' }}>
              <select
                onChange={(e) => {
                  if (e.target.value === 'active') handleBulkChangeStatus(true)
                  else if (e.target.value === 'inactive') handleBulkChangeStatus(false)
                  e.target.value = ''
                }}
                defaultValue=""
                aria-label="Change status"
              >
                <option value="" disabled>
                  Change Status
                </option>
                <option value="active">Set Active</option>
                <option value="inactive">Set Inactive</option>
              </select>
            </div>
          )}
          <button
            className="btn-secondary"
            onClick={handleBulkExport}
            style={{
              padding: '6px 12px',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <Download size={13} /> Export Selected
          </button>
          <button
            className="btn-secondary"
            onClick={() => setShowCompare(true)}
            disabled={selectedVesselIds.size !== 2}
            title={
              selectedVesselIds.size === 2
                ? 'Compare these two vessels side by side'
                : 'Select exactly two vessels to compare them'
            }
            style={{
              padding: '6px 12px',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <GitCompareArrows size={13} /> Compare
          </button>
          <div style={{ flex: 1 }} />
          <button
            onClick={() => setSelectedVesselIds(new Set())}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              fontSize: '0.82rem',
              padding: '6px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <X size={13} /> Clear
          </button>
        </div>
      )}

      <div className="table-wrap" style={{ minHeight: '300px' }}>
        {isLoading && (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            <Loader2 className="spinner" style={{ margin: '0 auto 16px', display: 'block' }} />
            Loading vessels...
          </div>
        )}

        {!isLoading && vessels.length === 0 && (
          <EmptyState
            icon={<Ship size={44} />}
            title={searchTerm ? 'No vessels match your search' : 'No vessels found'}
            text={
              searchTerm
                ? 'Check the spelling or search by IMO number. The status and fleet filters also apply.'
                : 'Register the first vessel to start tracking its documents and policies.'
            }
            action={
              searchTerm ? (
                <button className="btn-secondary btn-sm" onClick={() => setSearchTerm('')}>
                  Clear search
                </button>
              ) : (
                hasPermission('vessels:create') && (
                  <button className="btn-primary btn-sm" onClick={() => setShowQuickAdd(true)}>
                    <Plus size={14} /> Add Vessel
                  </button>
                )
              )
            }
          />
        )}

        {!isLoading && vessels.length > 0 && (
          <table className="data-table" style={{ minWidth: '800px' }}>
            <caption className="sr-only">Vessel registry</caption>
            <thead>
              <tr>
                {selectMode && (
                  <th scope="col" style={{ padding: '11px 8px 11px 14px', width: '40px' }}>
                    <div
                      onClick={toggleSelectAll}
                      style={{
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        color: 'var(--accent-primary)'
                      }}
                      title={
                        selectedVesselIds.size === vessels.length ? 'Deselect all' : 'Select all'
                      }
                    >
                      {selectedVesselIds.size === vessels.length && vessels.length > 0 ? (
                        <CheckSquare size={16} />
                      ) : (
                        <Square size={16} style={{ opacity: 0.4 }} />
                      )}
                    </div>
                  </th>
                )}
                {visibleSet.has('name') && (
                  <th scope="col" style={{ cursor: 'pointer' }} onClick={() => toggleSort('name')}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      Vessel Name{' '}
                      <ArrowUpDown size={13} style={{ opacity: sortField === 'name' ? 1 : 0.3 }} />
                    </span>
                  </th>
                )}
                {visibleSet.has('imo') && (
                  <th
                    scope="col"
                    style={{ cursor: 'pointer' }}
                    onClick={() => toggleSort('imoNumber')}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      IMO Number{' '}
                      <ArrowUpDown
                        size={13}
                        style={{ opacity: sortField === 'imoNumber' ? 1 : 0.3 }}
                      />
                    </span>
                  </th>
                )}
                {visibleSet.has('vesselType') && <th scope="col">Vessel Type</th>}
                {visibleSet.has('sanctions') && (
                  <th scope="col" style={{ width: '120px' }}>
                    Sanctions
                  </th>
                )}
                {visibleSet.has('compliance') && <th scope="col">Documents</th>}
                {visibleSet.has('fleet') && <th scope="col">Fleet</th>}
                {visibleSet.has('actions') && (
                  <th scope="col" style={{ textAlign: 'right' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: '8px'
                      }}
                    >
                      Actions
                      <ColumnSelector
                        pageKey="vessels"
                        allColumns={VESSEL_COLUMNS}
                        visibleColumns={visibleColumns}
                        onChange={setVisibleColumns}
                      />
                    </div>
                  </th>
                )}
                {!visibleSet.has('actions') && (
                  <th scope="col" style={{ textAlign: 'right' }}>
                    <ColumnSelector
                      pageKey="vessels"
                      allColumns={VESSEL_COLUMNS}
                      visibleColumns={visibleColumns}
                      onChange={setVisibleColumns}
                    />
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {vessels.map((v) => {
                const isBulkChecked = selectedVesselIds.has(v.id)
                return (
                  <tr key={v.id} className={isBulkChecked ? 'selected' : undefined}>
                    {selectMode && (
                      <td style={{ padding: '11px 8px 11px 14px', width: '40px' }}>
                        <div
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleSelectVessel(v.id)
                          }}
                          style={{
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            color: isBulkChecked ? 'var(--accent-primary)' : 'var(--text-secondary)'
                          }}
                        >
                          {isBulkChecked ? (
                            <CheckSquare size={16} />
                          ) : (
                            <Square size={16} style={{ opacity: 0.4 }} />
                          )}
                        </div>
                      </td>
                    )}
                    {visibleSet.has('name') && (
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div
                            style={{
                              background: 'var(--bg-card)',
                              padding: '8px',
                              borderRadius: '8px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              minWidth: '28px'
                            }}
                          >
                            {(() => {
                              const fs = flagStates.find((f) => f.id === v.flagStateId)
                              const flagCls = fs ? getFlagClass(fs.iso3Code) : ''
                              return flagCls ? (
                                <span
                                  className={flagCls}
                                  title={`${fs!.name} (${fs!.iso3Code})`}
                                  style={{ fontSize: '1.2rem', cursor: 'help' }}
                                ></span>
                              ) : (
                                <span
                                  style={{
                                    fontSize: '0.65rem',
                                    color: 'var(--text-secondary)',
                                    fontWeight: '500'
                                  }}
                                >
                                  N/A
                                </span>
                              )
                            })()}
                          </div>
                          <span
                            onClick={() => {
                              setOpenInEditMode(false)
                              setSelectedVessel(v)
                            }}
                            style={{
                              fontWeight: '600',
                              cursor: 'pointer',
                              color: 'var(--accent-primary)',
                              textDecoration: 'none',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px'
                            }}
                            onMouseOver={(e) =>
                              (e.currentTarget.style.textDecoration = 'underline')
                            }
                            onMouseOut={(e) => (e.currentTarget.style.textDecoration = 'none')}
                          >
                            {v.name}
                            {!v.isActive && (
                              <span
                                style={{
                                  fontSize: '0.65rem',
                                  background: 'var(--table-header-bg)',
                                  padding: '1px 6px',
                                  borderRadius: '3px',
                                  color: 'var(--text-secondary)',
                                  border: '1px solid var(--glass-border-color)'
                                }}
                              >
                                INACTIVE
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                    )}
                    {visibleSet.has('imo') && (
                      <td className="muted">
                        <Hash size={14} style={{ marginRight: '4px' }} />{' '}
                        <span className="mono">
                          {v.imoNumber || (v.registryNumber ? `Reg. ${v.registryNumber}` : '')}
                        </span>
                      </td>
                    )}
                    {visibleSet.has('vesselType') && (
                      <td className="muted">{v.vesselType || '—'}</td>
                    )}
                    {visibleSet.has('sanctions') && (
                      <td>
                        <OfacBadge vessel={v} />
                      </td>
                    )}
                    {visibleSet.has('compliance') && (
                      <td>
                        {(() => {
                          const c = docCounts?.get(v.id)
                          if (!c) return <span className="muted">—</span>
                          if (!c.missing && !c.expired && !c.soon)
                            return <Badge tone="success">Complete</Badge>
                          return (
                            <button
                              type="button"
                              title="Open the vessel's documents"
                              onClick={() => {
                                setOpenInEditMode(false)
                                setAppliedSection('documents')
                                setSelectedVessel(v)
                              }}
                              style={{
                                display: 'inline-flex',
                                gap: '4px',
                                flexWrap: 'wrap',
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                cursor: 'pointer'
                              }}
                            >
                              {c.missing > 0 && <Badge tone="danger">{c.missing} missing</Badge>}
                              {c.expired > 0 && <Badge tone="danger">{c.expired} expired</Badge>}
                              {c.soon > 0 && <Badge tone="warning">{c.soon} expiring</Badge>}
                            </button>
                          )
                        })()}
                      </td>
                    )}
                    {visibleSet.has('fleet') && (
                      <td>
                        <div style={{ position: 'relative', width: '200px' }}>
                          <button
                            onClick={() => {
                              setFleetComboOpen(fleetComboOpen === v.id ? null : v.id)
                              setFleetComboSearch('')
                              setFleetComboCreating(false)
                              setFleetComboNewName('')
                            }}
                            className="inline-combo"
                            title="Change fleet"
                            style={{
                              width: '100%',
                              padding: '4px 8px',
                              borderRadius: '6px',
                              fontSize: '0.85rem',
                              color: v.fleetId ? 'var(--text-primary)' : 'var(--text-secondary)',
                              fontFamily: 'inherit',
                              textAlign: 'left',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                          >
                            <span>
                              {v.fleetId
                                ? fleets.find((f) => f.id === v.fleetId)?.name || 'Unknown'
                                : 'Standalone'}
                            </span>
                            <ChevronDown size={14} />
                          </button>
                          {fleetComboOpen === v.id && (
                            <>
                              <div
                                style={{ position: 'fixed', inset: 0, zIndex: 99 }}
                                onClick={() => setFleetComboOpen(null)}
                              />
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: 0,
                                  right: 0,
                                  marginTop: '2px',
                                  zIndex: 100,
                                  background: 'var(--bg-primary)',
                                  border: '1px solid var(--input-border)',
                                  borderRadius: '8px',
                                  boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                                  maxHeight: '360px',
                                  overflow: 'hidden',
                                  display: 'flex',
                                  flexDirection: 'column'
                                }}
                              >
                                <input
                                  type="text"
                                  value={fleetComboSearch}
                                  onChange={(e) => setFleetComboSearch(e.target.value)}
                                  placeholder="Search fleets..."
                                  autoFocus
                                  style={{
                                    padding: '6px 10px',
                                    border: 'none',
                                    borderBottom: '1px solid var(--table-border)',
                                    fontSize: '0.82rem',
                                    background: 'transparent',
                                    color: 'var(--text-primary)',
                                    outline: 'none'
                                  }}
                                />
                                <div style={{ overflowY: 'auto', flex: 1 }}>
                                  <div
                                    onClick={() => {
                                      handleUpdateFleet(v.id, '')
                                      setFleetComboOpen(null)
                                    }}
                                    style={{
                                      padding: '6px 10px',
                                      fontSize: '0.85rem',
                                      cursor: 'pointer',
                                      background: !v.fleetId
                                        ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                        : 'transparent',
                                      fontWeight: !v.fleetId ? 600 : 400
                                    }}
                                    onMouseEnter={(e) =>
                                      (e.currentTarget.style.background =
                                        'rgba(var(--accent-primary-rgb), 0.06)')
                                    }
                                    onMouseLeave={(e) =>
                                      (e.currentTarget.style.background = !v.fleetId
                                        ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                        : 'transparent')
                                    }
                                  >
                                    Standalone
                                  </div>
                                  {[...fleets]
                                    .sort((a, b) => a.name.localeCompare(b.name))
                                    .filter(
                                      (f) =>
                                        !fleetComboSearch ||
                                        f.name
                                          .toLowerCase()
                                          .includes(fleetComboSearch.toLowerCase())
                                    )
                                    .map((f) => (
                                      <div
                                        key={f.id}
                                        onClick={() => {
                                          handleUpdateFleet(v.id, f.id)
                                          setFleetComboOpen(null)
                                        }}
                                        style={{
                                          padding: '6px 10px',
                                          fontSize: '0.85rem',
                                          cursor: 'pointer',
                                          background:
                                            v.fleetId === f.id
                                              ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                              : 'transparent',
                                          fontWeight: v.fleetId === f.id ? 600 : 400
                                        }}
                                        onMouseEnter={(e) =>
                                          (e.currentTarget.style.background =
                                            'rgba(var(--accent-primary-rgb), 0.06)')
                                        }
                                        onMouseLeave={(e) =>
                                          (e.currentTarget.style.background =
                                            v.fleetId === f.id
                                              ? 'rgba(var(--accent-primary-rgb), 0.08)'
                                              : 'transparent')
                                        }
                                      >
                                        {f.name}
                                      </div>
                                    ))}
                                </div>
                                <div
                                  style={{
                                    borderTop: '1px solid var(--table-border)',
                                    padding: '4px 6px'
                                  }}
                                >
                                  {fleetComboCreating ? (
                                    <div style={{ display: 'flex', gap: '4px' }}>
                                      <input
                                        type="text"
                                        value={fleetComboNewName}
                                        onChange={(e) => setFleetComboNewName(e.target.value)}
                                        placeholder="New fleet name..."
                                        autoFocus
                                        style={{
                                          flex: 1,
                                          padding: '4px 8px',
                                          fontSize: '0.82rem',
                                          borderRadius: '4px',
                                          border: '1px solid var(--input-border)',
                                          background: 'var(--input-bg)',
                                          color: 'var(--text-primary)'
                                        }}
                                        onKeyDown={async (e) => {
                                          if (e.key === 'Enter' && fleetComboNewName.trim()) {
                                            const newFleet = ok(
                                              await window.api.addFleet({
                                                name: fleetComboNewName.trim()
                                              })
                                            )
                                            setFleets((prev) => [...prev, newFleet])
                                            await handleUpdateFleet(v.id, newFleet.id)
                                            setFleetComboOpen(null)
                                          }
                                          if (e.key === 'Escape') setFleetComboCreating(false)
                                        }}
                                      />
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => {
                                        setFleetComboCreating(true)
                                        setFleetComboNewName('')
                                      }}
                                      style={{
                                        width: '100%',
                                        padding: '4px 8px',
                                        fontSize: '0.78rem',
                                        background: 'transparent',
                                        border: '1px dashed var(--input-border)',
                                        borderRadius: '4px',
                                        cursor: 'pointer',
                                        color: 'var(--accent-primary)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        justifyContent: 'center'
                                      }}
                                    >
                                      <Plus size={12} /> Create Fleet
                                    </button>
                                  )}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                    {visibleSet.has('actions') && (
                      <td style={{ textAlign: 'right' }}>
                        <button
                          onClick={() => {
                            setOpenInEditMode(false)
                            setSelectedVessel(v)
                          }}
                          className="btn-secondary"
                          style={{
                            padding: '6px 8px',
                            display: 'inline-flex',
                            alignItems: 'center'
                          }}
                          aria-label="View details"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {/* Pagination Controls */}
        {!isLoading && totalPages > 1 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '16px',
              borderTop: '1px solid var(--table-border)'
            }}
          >
            <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Showing {(page - 1) * limit + 1} to {Math.min(page * limit, total)} of {total} vessels
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                className="btn-secondary"
                disabled={page === 1}
                onClick={() => setPage(1)}
                style={{ padding: '6px' }}
                title="First Page"
                aria-label="First page"
              >
                <ChevronsLeft size={16} />
              </button>
              <button
                className="btn-secondary"
                disabled={page === 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{ padding: '6px' }}
                title="Previous Page"
                aria-label="Previous page"
              >
                <ChevronLeft size={16} />
              </button>

              <span style={{ margin: '0 8px', fontSize: '0.9rem' }}>
                Page {page} of {totalPages}
              </span>

              <button
                className="btn-secondary"
                disabled={page === totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{ padding: '6px' }}
                title="Next Page"
                aria-label="Next page"
              >
                <ChevronRight size={16} />
              </button>
              <button
                className="btn-secondary"
                disabled={page === totalPages}
                onClick={() => setPage(totalPages)}
                style={{ padding: '6px' }}
                title="Last Page"
                aria-label="Last page"
              >
                <ChevronsRight size={16} />
              </button>

              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                style={{ marginLeft: '16px' }}
                aria-label="Vessels per page"
              >
                <option value="10">10 / page</option>
                <option value="25">25 / page</option>
                <option value="50">50 / page</option>
                <option value="100">100 / page</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {sanctionsModal.show && (
        <SanctionsModal
          searchedName={sanctionsModal.searchedName}
          matches={sanctionsModal.matches}
          onClose={() => setSanctionsModal({ show: false, searchedName: '', matches: [] })}
          onMarkClean={handleMarkClean}
          onConfirmMatch={handleConfirmMatch}
        />
      )}

      {showCompare && selectedVesselIds.size === 2 && (
        <VesselCompareModal
          vesselIds={[...selectedVesselIds] as [string, string]}
          onClose={() => setShowCompare(false)}
        />
      )}
    </div>
  )
}
