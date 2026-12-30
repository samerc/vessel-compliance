import { useState, useEffect, useMemo } from 'react'
import {
  Search,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileCheck,
  RotateCw,
  Trash2
} from 'lucide-react'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'
import { formatDate } from '../utils/dateUtils'
import { startTrail, type TrailItem } from '../utils/recordTrail'
import ConfirmationModal from './ConfirmationModal'
import ColumnSelector from './ColumnSelector'
import { useColumnPrefs, type ColumnDef } from '../utils/useColumnPrefs'
import { Badge, EmptyState, Spinner, TableWrap, QuickLookButton } from './ui'
import type { BadgeTone } from './ui'
import type { PolicyListRow, VesselPolicyListRow } from '../../../shared/types'
import { NOT_ACTIVE_YET, shownPolicyStatus } from '../../../shared/policyStatus'

/** Made in the app (it has its policy page) or recorded on the vessel page only */
type PolicyListItem = VesselPolicyListRow & {
  app?: Pick<PolicyListRow, 'revisionNumber' | 'exportedAt' | 'signedAt'>
}
type Source = 'all' | 'app' | 'appNumbered' | 'vessel'

const shownStatus = (p: PolicyListItem): string => shownPolicyStatus(p.status, p.inceptionDate)

const isDraftNumber = (p: PolicyListItem): boolean =>
  (p.policyNumber || '').startsWith('POL-DRAFT-')

interface PolicyListProps {
  onSelectPolicy: (policyId: string) => void
  /** A policy without a policy page: opens the Policies tab of its vessel */
  onOpenVessel: (vesselId: string, recordId: string) => void
}

type SortField =
  | 'policyNumber'
  | 'policyTypeName'
  | 'vesselName'
  | 'customerName'
  | 'inceptionDate'
  | 'expiryDate'
  | 'status'
  | 'premiumAmount'
  | 'createdAt'
  | 'exportedAt'
type SortDir = 'asc' | 'desc'

const PAGE_SIZE = 25

const STATUS_TONES: Record<string, BadgeTone> = {
  active: 'success',
  [NOT_ACTIVE_YET]: 'info',
  expired: 'neutral',
  cancelled: 'danger',
  inactive: 'neutral',
  superseded: 'neutral'
}

// Policy type identity colors (theme tokens so they stay readable in light themes)
const TYPE_COLORS: [string, string][] = [
  ['p&i', 'var(--violet)'],
  ['hull', '#d6409f'],
  ['h&m', '#d6409f'],
  ['war', 'var(--warning)'],
  ['fdd', 'var(--accent-primary)'],
  ['loss', 'var(--info)']
]

function getTypeColor(typeName: string | null): string {
  const lower = (typeName || '').toLowerCase()
  return TYPE_COLORS.find(([key]) => lower.includes(key))?.[1] || 'var(--accent-primary)'
}

const POLICY_COLUMNS: ColumnDef[] = [
  { id: 'policyNo', label: 'Policy No.', defaultVisible: true },
  { id: 'type', label: 'Type', defaultVisible: true },
  { id: 'vessel', label: 'Vessel', defaultVisible: true },
  { id: 'customer', label: 'Customer', defaultVisible: true },
  { id: 'period', label: 'Period', defaultVisible: true },
  { id: 'status', label: 'Status', defaultVisible: true },
  { id: 'premium', label: 'Premium', defaultVisible: true },
  { id: 'converted', label: 'Converted', defaultVisible: false },
  { id: 'exported', label: 'Exported', defaultVisible: false },
  { id: 'actions', label: 'Actions', defaultVisible: true }
]

function SortIcon({
  field,
  sortField,
  sortDir
}: {
  field: SortField
  sortField: SortField
  sortDir: SortDir
}): React.JSX.Element {
  if (sortField !== field)
    return <ChevronDown size={12} style={{ opacity: 0.3, marginLeft: '2px' }} />
  return sortDir === 'asc' ? (
    <ChevronUp size={12} style={{ marginLeft: '2px' }} />
  ) : (
    <ChevronDown size={12} style={{ marginLeft: '2px' }} />
  )
}

const trailItem = (p: PolicyListItem): TrailItem =>
  p.app
    ? { type: 'policy', id: p.id }
    : { type: 'vessel', id: p.vesselId, recordId: p.id, section: 'policies' }

// The list's search, filters, sort and page, kept while a policy is open (the list unmounts) so
// Back returns to the same view; for this app session only
interface PolicyListView {
  search: string
  statusFilter: string
  typeFilter: string
  source: Source
  sortField: SortField
  sortDir: SortDir
  page: number
}
let savedView: PolicyListView = {
  search: '',
  statusFilter: 'all',
  typeFilter: 'all',
  source: 'all',
  sortField: 'expiryDate',
  sortDir: 'desc',
  page: 0
}

export default function PolicyList({
  onSelectPolicy,
  onOpenVessel
}: PolicyListProps): React.JSX.Element {
  const [policies, setPolicies] = useState<PolicyListItem[]>([])
  const [policyTypes, setPolicyTypes] = useState<{ id: string; name: string }[]>([])
  const [search, setSearch] = useState(savedView.search)
  const [statusFilter, setStatusFilter] = useState<string>(savedView.statusFilter)
  const [typeFilter, setTypeFilter] = useState<string>(savedView.typeFilter)
  const [source, setSource] = useState<Source>(savedView.source)
  const [sortField, setSortField] = useState<SortField>(savedView.sortField)
  const [sortDir, setSortDir] = useState<SortDir>(savedView.sortDir)
  const [page, setPage] = useState(savedView.page)
  useEffect(() => {
    savedView = { search, statusFilter, typeFilter, source, sortField, sortDir, page }
  }, [search, statusFilter, typeFilter, source, sortField, sortDir, page])
  const [loading, setLoading] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<{
    show: boolean
    policy: PolicyListItem | null
  }>({
    show: false,
    policy: null
  })
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const { visibleColumns, setVisibleColumns } = useColumnPrefs('policies', POLICY_COLUMNS)
  const visibleSet = new Set(visibleColumns)

  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const loadData = async (): Promise<void> => {
      setLoading(true)
      try {
        const [p, records, pt] = await Promise.all([
          window.api.getPoliciesList(),
          window.api.getVesselPolicyRecordsList(),
          window.api.getPolicyTypes()
        ])
        setPolicies([
          ...(Array.isArray(p) ? p : []).map((x) => ({
            ...x,
            app: {
              revisionNumber: x.revisionNumber,
              exportedAt: x.exportedAt,
              signedAt: x.signedAt
            }
          })),
          ...(Array.isArray(records) ? records : [])
        ])
        if (!Array.isArray(p) || !Array.isArray(records))
          showError('Some policies could not be loaded')
        setPolicyTypes(Array.isArray(pt) ? pt : [])
      } catch (err) {
        showError((err instanceof Error ? err.message : '') || 'Failed to load policies')
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [reloadKey, showError])
  const loadData = (): void => setReloadKey((k) => k + 1)

  const toggleSort = (field: SortField): void => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir(
        field === 'expiryDate' || field === 'inceptionDate' || field === 'premiumAmount'
          ? 'desc'
          : 'asc'
      )
    }
    setPage(0)
  }

  // Stats
  const stats = useMemo(() => {
    const total = policies.length
    const byStatus: Record<string, number> = {}
    let app = 0

    for (const p of policies) {
      byStatus[shownStatus(p)] = (byStatus[shownStatus(p)] || 0) + 1

      if (p.app) app++
    }

    return { total, byStatus, app }
  }, [policies])

  // Filter
  const filtered = useMemo(() => {
    return policies.filter((p) => {
      if (source === 'vessel' && p.app) return false
      if ((source === 'app' || source === 'appNumbered') && !p.app) return false
      if (source === 'appNumbered' && isDraftNumber(p)) return false
      if (statusFilter !== 'all' && shownStatus(p) !== statusFilter) return false
      if (typeFilter !== 'all' && p.policyTypeId !== typeFilter) return false
      if (search) {
        const s = search.toLowerCase()
        const fields = [
          p.policyNumber,
          p.vesselName,
          p.customerName,
          p.policyTypeName,
          p.brokerName,
          p.fleetName
        ].filter(Boolean)
        if (!fields.some((f) => f!.toLowerCase().includes(s))) return false
      }
      return true
    })
  }, [policies, statusFilter, typeFilter, search, source])

  // Sort
  const sorted = useMemo(() => {
    const arr = [...filtered]
    arr.sort((a, b) => {
      let av: string | number, bv: string | number
      if (sortField === 'premiumAmount') {
        av = a.premiumAmount || 0
        bv = b.premiumAmount || 0
      } else if (sortField === 'inceptionDate' || sortField === 'expiryDate') {
        av = a[sortField] || ''
        bv = b[sortField] || ''
      } else if (sortField === 'exportedAt') {
        av = String(a.app?.exportedAt || '')
        bv = String(b.app?.exportedAt || '')
      } else if (sortField === 'createdAt') {
        av = a.app ? String(a.createdAt || '') : ''
        bv = b.app ? String(b.createdAt || '') : ''
      } else {
        av = (a[sortField] || '').toLowerCase()
        bv = (b[sortField] || '').toLowerCase()
      }
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })
    return arr
  }, [filtered, sortField, sortDir])

  // Paginate
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE))
  // A remembered page past the end (policies deleted meanwhile) shows the last page
  if (!loading && policies.length > 0 && page > totalPages - 1) setPage(totalPages - 1)
  const paginated = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const formatCurrency = (amount?: number, currency?: string): string => {
    if (!amount) return '-'
    return `${currency || 'USD'} ${amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
  }

  const formatPeriod = (inception?: string | null, expiry?: string | null): string => {
    if (!inception && !expiry) return '-'
    const i = inception ? formatDate(inception) : '?'
    const e = expiry ? formatDate(expiry) : '?'
    return `${i} - ${e}`
  }

  const thStyle = (field: SortField, align: 'left' | 'right' = 'left'): React.CSSProperties => ({
    textAlign: align,
    color: sortField === field ? 'var(--accent-primary)' : undefined,
    cursor: 'pointer',
    userSelect: 'none',
    whiteSpace: 'nowrap'
  })

  const selectStyle: React.CSSProperties = {
    padding: '8px 12px',
    borderRadius: '8px',
    background: 'var(--bg-input, var(--table-header-bg))',
    color: 'var(--text-primary)',
    border: '1px solid var(--input-border)',
    fontSize: '0.82rem'
  }

  return (
    <div>
      {/* Stats strip */}
      <div className="stat-strip">
        {[
          { label: 'Total Policies', value: stats.total, color: 'var(--accent-primary)' },
          { label: 'Active', value: stats.byStatus['active'] || 0, color: 'var(--success)' },
          {
            label: 'Not active yet',
            value: stats.byStatus[NOT_ACTIVE_YET] || 0,
            color: 'var(--accent-primary)'
          },
          {
            label: 'Inactive',
            value:
              (stats.byStatus['inactive'] || 0) +
              (stats.byStatus['expired'] || 0) +
              (stats.byStatus['cancelled'] || 0),
            color: 'var(--text-secondary)'
          },
          { label: 'Made in the app', value: stats.app, color: 'var(--violet)' }
        ].map((s) => (
          <div key={s.label} className="glass-card stat">
            <strong style={{ color: s.color }}>{s.value}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div
        style={{
          display: 'flex',
          gap: '10px',
          marginBottom: '10px',
          alignItems: 'center',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
          <Search
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-secondary)'
            }}
            size={15}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(0)
            }}
            placeholder="Search policy number, vessel, customer, broker..."
            style={{ width: '100%', paddingLeft: '36px', fontSize: '0.85rem' }}
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value)
            setPage(0)
          }}
          style={selectStyle}
        >
          <option value="all">All Types</option>
          {policyTypes.map((pt) => (
            <option key={pt.id} value={pt.id}>
              {pt.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(0)
          }}
          style={selectStyle}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value={NOT_ACTIVE_YET}>Not active yet</option>
          <option value="inactive">Inactive</option>
          <option value="expired">Expired</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select
          value={source}
          aria-label="Where the policy is kept"
          onChange={(e) => {
            setSource(e.target.value as Source)
            setPage(0)
          }}
          style={selectStyle}
        >
          <option value="all">All Policies</option>
          <option value="app">Made in the app</option>
          <option value="appNumbered">Made in the app, with a policy number</option>
          <option value="vessel">Vessel pages only</option>
        </select>
        <button
          onClick={loadData}
          className="btn-secondary btn-icon"
          style={{ padding: '8px', flexShrink: 0 }}
          title="Refresh"
          aria-label="Refresh"
        >
          <RotateCw size={16} />
        </button>
      </div>

      {/* Table */}
      <TableWrap>
        <table className="data-table">
          <thead>
            <tr>
              {visibleSet.has('policyNo') && (
                <th style={thStyle('policyNumber')} onClick={() => toggleSort('policyNumber')}>
                  Policy No.{' '}
                  <SortIcon field="policyNumber" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('type') && (
                <th
                  data-drop="3"
                  style={thStyle('policyTypeName')}
                  onClick={() => toggleSort('policyTypeName')}
                >
                  Type <SortIcon field="policyTypeName" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('vessel') && (
                <th style={thStyle('vesselName')} onClick={() => toggleSort('vesselName')}>
                  Vessel <SortIcon field="vesselName" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('customer') && (
                <th
                  data-drop="4"
                  style={thStyle('customerName')}
                  onClick={() => toggleSort('customerName')}
                >
                  Customer <SortIcon field="customerName" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('period') && (
                <th
                  data-drop="5"
                  style={{ ...thStyle('inceptionDate'), whiteSpace: 'nowrap' }}
                  onClick={() => toggleSort('inceptionDate')}
                >
                  Period <SortIcon field="inceptionDate" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('status') && (
                <th style={thStyle('status')} onClick={() => toggleSort('status')}>
                  Status <SortIcon field="status" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('premium') && (
                <th
                  style={thStyle('premiumAmount', 'right')}
                  onClick={() => toggleSort('premiumAmount')}
                >
                  Premium <SortIcon field="premiumAmount" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('converted') && (
                <th
                  data-drop="1"
                  style={thStyle('createdAt')}
                  onClick={() => toggleSort('createdAt')}
                >
                  Converted <SortIcon field="createdAt" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              {visibleSet.has('exported') && (
                <th
                  data-drop="2"
                  style={thStyle('exportedAt')}
                  onClick={() => toggleSort('exportedAt')}
                >
                  Exported <SortIcon field="exportedAt" sortField={sortField} sortDir={sortDir} />
                </th>
              )}
              <th style={{ textAlign: 'right' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: '8px'
                  }}
                >
                  {visibleSet.has('actions') && 'Actions'}
                  <ColumnSelector
                    pageKey="policies"
                    allColumns={POLICY_COLUMNS}
                    visibleColumns={visibleColumns}
                    onChange={setVisibleColumns}
                  />
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {paginated.length === 0 ? (
              <tr>
                <td colSpan={10}>
                  {loading ? (
                    <div style={{ padding: '48px', textAlign: 'center' }}>
                      <Spinner size={20} label="Loading policies..." />
                    </div>
                  ) : (
                    <EmptyState
                      icon={<FileCheck size={40} />}
                      title={
                        policies.length === 0 ? 'No policies yet' : 'No policies match your filters'
                      }
                      text={
                        policies.length === 0
                          ? 'Policies are created by converting an approved quotation.'
                          : undefined
                      }
                      action={
                        policies.length > 0 ? (
                          <button
                            className="btn-secondary btn-sm"
                            onClick={() => {
                              setSearch('')
                              setTypeFilter('all')
                              setStatusFilter('all')
                              setSource('all')
                              setPage(0)
                            }}
                          >
                            Clear filters
                          </button>
                        ) : undefined
                      }
                    />
                  )}
                </td>
              </tr>
            ) : (
              paginated.map((p) => {
                return (
                  <tr
                    key={p.id}
                    className="clickable"
                    title={p.app ? undefined : 'Opens the Policies tab of the vessel'}
                    onClick={() => {
                      startTrail(sorted.map(trailItem), trailItem(p), { back: 'policies-list' })
                      if (p.app) onSelectPolicy(p.id)
                      else onOpenVessel(p.vesselId, p.id)
                    }}
                  >
                    {visibleSet.has('policyNo') && (
                      <td
                        className="mono"
                        style={{
                          fontWeight: 600,
                          color: isDraftNumber(p)
                            ? 'var(--text-secondary)'
                            : 'var(--accent-primary)'
                        }}
                      >
                        {p.policyNumber ? (
                          <>
                            {p.policyNumber}
                            {p.app && p.app.revisionNumber > 0 ? `-R${p.app.revisionNumber}` : ''}
                            {p.app && (
                              <span title="Made in the app" style={{ marginLeft: '6px' }}>
                                <FileCheck size={13} style={{ verticalAlign: '-2px' }} />
                              </span>
                            )}
                          </>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                            --
                          </span>
                        )}
                      </td>
                    )}
                    {visibleSet.has('type') && (
                      <td>
                        <Badge
                          color={getTypeColor(p.policyTypeName)}
                          style={{ borderRadius: '6px' }}
                        >
                          {p.policyTypeName || '-'}
                        </Badge>
                      </td>
                    )}
                    {visibleSet.has('vessel') && (
                      <td
                        style={{
                          maxWidth: '180px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {p.vesselName || (
                          <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                            --
                          </span>
                        )}
                      </td>
                    )}
                    {visibleSet.has('customer') && (
                      <td
                        className="muted"
                        style={{
                          maxWidth: '150px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {p.customerName || <span style={{ fontStyle: 'italic' }}>--</span>}
                      </td>
                    )}
                    {visibleSet.has('period') && (
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                        {formatPeriod(p.inceptionDate, p.expiryDate)}
                      </td>
                    )}
                    {visibleSet.has('status') && (
                      <td>
                        <Badge
                          tone={STATUS_TONES[shownStatus(p)] || 'neutral'}
                          dot
                          style={{ textTransform: 'capitalize' }}
                        >
                          {shownStatus(p)}
                        </Badge>
                      </td>
                    )}
                    {visibleSet.has('premium') && (
                      <td
                        className="num"
                        style={{
                          fontWeight: p.premiumAmount ? 600 : 400,
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {formatCurrency(p.premiumAmount, p.currency)}
                      </td>
                    )}
                    {visibleSet.has('converted') && (
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                        {p.app && p.createdAt ? formatDate(p.createdAt) : '-'}
                      </td>
                    )}
                    {visibleSet.has('exported') && (
                      <td
                        style={{
                          whiteSpace: 'nowrap',
                          color: p.app?.exportedAt ? 'var(--success)' : 'var(--text-secondary)'
                        }}
                      >
                        {p.app?.exportedAt ? (
                          formatDate(p.app.exportedAt)
                        ) : !p.app ? (
                          '-'
                        ) : (
                          <span style={{ fontStyle: 'italic' }}>Not exported</span>
                        )}
                      </td>
                    )}
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <QuickLookButton
                        type={p.app ? 'policy' : 'vesselPolicy'}
                        id={p.id}
                        vesselId={p.vesselId}
                      />
                      {visibleSet.has('actions') &&
                        hasPermission('policies:manage') &&
                        p.app &&
                        !p.app.signedAt && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              setDeleteConfirm({ show: true, policy: p })
                            }}
                            className="btn-ghost btn-icon btn-sm"
                            style={{ color: 'var(--danger)' }}
                            title="Delete policy"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </TableWrap>

      {/* Pagination */}
      {sorted.length > PAGE_SIZE && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: '12px',
            padding: '0 4px',
            fontSize: '0.82rem',
            color: 'var(--text-secondary)'
          }}
        >
          <span>
            Showing {page * PAGE_SIZE + 1}--{Math.min((page + 1) * PAGE_SIZE, sorted.length)} of{' '}
            {sorted.length}
            {sorted.length !== policies.length && ` (filtered from ${policies.length})`}
          </span>
          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
            <button
              onClick={() => setPage(0)}
              disabled={page === 0}
              className="btn-secondary btn-sm"
            >
              First
            </button>
            <button
              title="Previous"
              aria-label="Previous"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="btn-secondary btn-icon btn-sm"
            >
              <ChevronLeft size={16} />
            </button>
            <span style={{ padding: '0 8px', fontWeight: 600 }}>
              {page + 1} / {totalPages}
            </span>
            <button
              title="Next"
              aria-label="Next"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="btn-secondary btn-icon btn-sm"
            >
              <ChevronRight size={16} />
            </button>
            <button
              onClick={() => setPage(totalPages - 1)}
              disabled={page >= totalPages - 1}
              className="btn-secondary btn-sm"
            >
              Last
            </button>
          </div>
        </div>
      )}
      {deleteConfirm.show && deleteConfirm.policy && (
        <ConfirmationModal
          title="Delete Policy?"
          message={`Delete policy ${deleteConfirm.policy.policyNumber || ''}? This cannot be undone.`}
          confirmLabel="Delete"
          isDangerous
          onConfirm={async () => {
            setDeleteConfirm({ show: false, policy: null })
            try {
              await window.api.policyDelete(deleteConfirm.policy!.id)
              showSuccess('Policy deleted')
              loadData()
            } catch (err) {
              showError((err instanceof Error ? err.message : '') || 'Failed to delete')
            }
          }}
          onCancel={() => setDeleteConfirm({ show: false, policy: null })}
        />
      )}
    </div>
  )
}
