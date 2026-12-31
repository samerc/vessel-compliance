import { useState, useEffect } from 'react'
import {
  ScrollText,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
  Filter,
  ShieldAlert,
  FileText,
  Table
} from 'lucide-react'
import { ActivityLogEntry, ActivityLogFilters } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate, formatDateTime } from '../utils/dateUtils'
import { getReportSettings } from '../services/ReportSettingsService'
import ColumnSelector from './ColumnSelector'
import { useColumnPrefs, type ColumnDef } from '../utils/useColumnPrefs'
import { PageHeader, EmptyState, DateRange, TableWrap } from './ui'
import { confirmDialog } from './DialogHost'
import { ok } from '../utils/ipc'
import { displayDates } from '../../../shared/displayDates'

const ACTION_COLORS: Record<string, { bg: string; color: string }> = {
  CREATE: { bg: 'rgba(16,185,129,0.15)', color: '#10b981' },
  CREATE_DEFECT: { bg: 'rgba(16,185,129,0.15)', color: '#10b981' },
  CREATE_REVISION: { bg: 'rgba(16,185,129,0.15)', color: '#10b981' },
  CREATE_GROUP: { bg: 'rgba(16,185,129,0.15)', color: '#10b981' },
  UPDATE: { bg: 'rgba(59,130,246,0.15)', color: '#3b82f6' },
  DELETE: { bg: 'rgba(239,68,68,0.15)', color: '#ef4444' },
  DELETE_GROUP: { bg: 'rgba(239,68,68,0.15)', color: '#ef4444' },
  UPLOAD: { bg: 'rgba(14,165,233,0.15)', color: '#0ea5e9' },
  LOGIN: { bg: 'rgba(139,92,246,0.15)', color: '#8b5cf6' },
  EXPORT: { bg: 'rgba(var(--accent-primary-rgb), 0.15)', color: 'var(--accent-primary)' },
  RESTORE: { bg: 'rgba(245,158,11,0.15)', color: '#f59e0b' },
  DUPLICATE: { bg: 'rgba(20,184,166,0.15)', color: '#14b8a6' },
  CLOSE_DEFECT: { bg: 'rgba(234,179,8,0.15)', color: '#eab308' },
  DECIDE: { bg: 'rgba(249,115,22,0.15)', color: '#f97316' },
  RUN_CHECK: { bg: 'rgba(168,85,247,0.15)', color: '#a855f7' }
}

const MODULE_COLORS: Record<string, string> = {
  Vessels: '#3b82f6',
  Entities: '#10b981',
  Quotations: '#f59e0b',
  Policies: '#8b5cf6',
  Surveys: '#ec4899',
  Surveyors: '#f472b6',
  Users: '#6366f1',
  Auth: '#a78bfa',
  Documents: '#0ea5e9',
  Settings: '#94a3b8',
  Compliance: '#ef4444',
  Fleets: '#06b6d4',
  Email: '#f97316',
  RBAC: '#8b5cf6',
  System: '#64748b'
}

function getActionStyle(action: string): { bg: string; color: string } {
  return ACTION_COLORS[action?.toUpperCase()] || { bg: 'rgba(100,116,139,0.15)', color: '#64748b' }
}

function getModuleColor(module: string): string {
  return MODULE_COLORS[module] || '#64748b'
}

// Permission gate first, so the page's hooks always run in the same order
// Log entries whose record has a page of its own or on its vessel. The ids are of many tables
// (a policy of the app or the vessel's policy record...): the app finds out which when clicked
const OPENABLE = new Set([
  'vessel',
  'vessel_assured',
  'vessel_document',
  'entity',
  'quotation',
  'policy',
  'policy_document',
  'endorsement',
  'war_declaration',
  'survey',
  'defect',
  'wiki'
])

/** Dates in the details read dd/mm/yyyy */
const withDisplayDates = (e: ActivityLogEntry): ActivityLogEntry => ({
  ...e,
  details: displayDates(e.details) || undefined
})

export default function ActivityLog(): React.JSX.Element {
  const { hasPermission } = useAuth()
  if (!hasPermission('admin:activityLog')) {
    return (
      <EmptyState
        icon={<ShieldAlert size={40} />}
        title="Access Denied"
        text="You do not have permission to view the activity log."
      />
    )
  }
  return <ActivityLogView />
}

function ActivityLogView(): React.JSX.Element {
  const { user } = useAuth()
  const { showSuccess, showError } = useToast()

  const openRecord = async (entry: ActivityLogEntry): Promise<void> => {
    try {
      const target = ok(await window.api.activityFindRecord(entry.entityId || ''))
      if (target)
        window.dispatchEvent(
          new CustomEvent('app-open-record', {
            detail:
              entry.entityType === 'vessel_assured' ? { ...target, section: 'assureds' } : target
          })
        )
      else
        showError(
          entry.entityType === 'quotation'
            ? `${entry.entityName} was deleted. If it is still in the recycle bin of Quotations, it can be restored there.`
            : `${entry.entityName} was deleted since, so there is nothing to open`
        )
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Could not open the record')
    }
  }

  // Column preferences
  const ACTIVITY_COLUMNS: ColumnDef[] = [
    { id: 'date', label: 'Date / Time', defaultVisible: true },
    { id: 'user', label: 'User', defaultVisible: true },
    { id: 'module', label: 'Module', defaultVisible: true },
    { id: 'action', label: 'Action', defaultVisible: true },
    { id: 'entity', label: 'Entity', defaultVisible: true },
    { id: 'details', label: 'Details', defaultVisible: true }
  ]
  const { visibleColumns: actVisibleCols, setVisibleColumns: setActVisibleCols } = useColumnPrefs(
    'activity-log',
    ACTIVITY_COLUMNS
  )
  const actVisibleSet = new Set(actVisibleCols)

  const [entries, setEntries] = useState<ActivityLogEntry[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  // Filter state
  const [moduleFilter, setModuleFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [userFilter, setUserFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [search, setSearch] = useState('')
  // What is typed; the search runs 300 ms after the last key (not one query per keystroke)
  const [searchInput, setSearchInput] = useState('')
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput)
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [searchInput])
  // Entry whose details are shown in full
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null)

  // Filter options (loaded from DB)
  const [modules, setModules] = useState<string[]>([])
  const [actions, setActions] = useState<string[]>([])
  const [users, setUsers] = useState<{ id: string; username: string }[]>([])

  const LIMIT = 25

  // Bumped by the Refresh button to reload both the filter options and the entries
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let alive = true
    const loadFilters = async (): Promise<void> => {
      try {
        const [mods, acts, usrs] = await Promise.all([
          window.api.activityGetDistinctModules(),
          window.api.activityGetDistinctActions(),
          window.api.activityGetDistinctUsers()
        ])
        if (!alive) return
        if (Array.isArray(mods)) setModules(mods)
        if (Array.isArray(acts)) setActions(acts)
        if (Array.isArray(usrs)) setUsers(usrs)
      } catch {
        // Filters are optional
      }
    }
    void loadFilters()
    return () => {
      alive = false
    }
  }, [reloadKey])

  useEffect(() => {
    let alive = true
    const loadData = async (): Promise<void> => {
      setLoading(true)
      try {
        const filters: ActivityLogFilters = {
          page,
          limit: LIMIT
        }
        if (moduleFilter) filters.module = moduleFilter
        if (actionFilter) filters.action = actionFilter
        if (userFilter) filters.userId = userFilter
        if (dateFrom) filters.dateFrom = dateFrom
        if (dateTo) filters.dateTo = dateTo
        if (search) filters.search = search

        const result = await window.api.activityGetLog(filters)
        if (!alive) return
        if (result && Array.isArray(result.data)) {
          setEntries(result.data.map(withDisplayDates))
          setTotal(result.total)
          setTotalPages(result.totalPages)
        } else {
          setEntries([])
          setTotal(0)
          setTotalPages(0)
        }
      } catch {
        if (!alive) return
        setEntries([])
        setTotal(0)
        setTotalPages(0)
      } finally {
        if (alive) setLoading(false)
      }
    }
    void loadData()
    return () => {
      alive = false
    }
  }, [page, moduleFilter, actionFilter, userFilter, dateFrom, dateTo, search, reloadKey])

  const handleReset = (): void => {
    setSearchInput('')
    setModuleFilter('')
    setActionFilter('')
    setUserFilter('')
    setDateFrom('')
    setDateTo('')
    setSearch('')
    setPage(1)
  }

  // Exports take at most 5,000 entries: say so before exporting a larger selection
  const EXPORT_CAP = 5000
  const confirmExportCap = async (): Promise<boolean> =>
    total <= EXPORT_CAP ||
    confirmDialog(
      `Only the newest ${EXPORT_CAP.toLocaleString()} of ${total.toLocaleString()} entries will be exported. Narrow the dates or filters to export the rest.`,
      { title: 'Large export', confirmLabel: 'Export anyway', isDangerous: false }
    )

  const handleExportPDF = async (): Promise<void> => {
    if (!(await confirmExportCap())) return
    try {
      // Fetch all entries matching current filters (up to 5000)
      const filters: ActivityLogFilters = { page: 1, limit: 5000 }
      if (moduleFilter) filters.module = moduleFilter
      if (actionFilter) filters.action = actionFilter
      if (userFilter) filters.userId = userFilter
      if (dateFrom) filters.dateFrom = dateFrom
      if (dateTo) filters.dateTo = dateTo
      if (search) filters.search = search

      const result = await window.api.activityGetLog(filters)
      const allEntries = (result?.data || []).map(withDisplayDates)
      if (allEntries.length === 0) {
        showError('No entries to export')
        return
      }

      const settings = await getReportSettings()
      const { jsPDF } = await import('jspdf')
      const autoTable = (await import('jspdf-autotable')).default
      const doc = new jsPDF({ orientation: 'landscape' })
      const pageW = doc.internal.pageSize.getWidth()

      // Header
      doc.setFillColor(10, 22, 40)
      doc.rect(0, 0, pageW, 22, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFontSize(14)
      doc.setFont('helvetica', 'bold')
      doc.text(settings.companyName || 'Activity Audit Report', 14, 14)
      doc.setFontSize(9)
      doc.setFont('helvetica', 'normal')
      doc.text('Activity Audit Report', pageW - 14, 10, { align: 'right' })
      const rangeLabel =
        dateFrom || dateTo
          ? `${formatDate(dateFrom) || 'Start'} to ${formatDate(dateTo) || 'Present'}`
          : 'All Time'
      doc.text(rangeLabel, pageW - 14, 16, { align: 'right' })

      const tableData = allEntries.map((e) => [
        formatDateTime(e.createdAt),
        e.username || '',
        e.action?.replace(/_/g, ' ') || '',
        e.module || '',
        e.entityName || e.entityType || '',
        (e.details || '').slice(0, 80)
      ])

      autoTable(doc, {
        startY: 28,
        head: [['Date / Time', 'User', 'Action', 'Module', 'Entity', 'Details']],
        body: tableData,
        styles: { fontSize: 7, cellPadding: 3 },
        headStyles: { fillColor: [10, 22, 40], textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: 14, right: 14 }
      })

      // Footer on each page
      const pageCount = doc.getNumberOfPages()
      const now = formatDate(new Date())
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i)
        const pageH = doc.internal.pageSize.getHeight()
        doc.setDrawColor(180, 180, 180)
        doc.line(14, pageH - 12, pageW - 14, pageH - 12)
        doc.setFontSize(7)
        doc.setTextColor(120, 120, 120)
        doc.text(`Generated on ${now} by ${user?.username || 'Unknown'}`, 14, pageH - 7)
        doc.text(`Page ${i} of ${pageCount}`, pageW - 14, pageH - 7, { align: 'right' })
      }

      doc.save('Activity_Audit_Report.pdf')
      showSuccess('Audit report exported')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to export report')
    }
  }

  const handleExportExcel = async (): Promise<void> => {
    if (!(await confirmExportCap())) return
    try {
      const allEntries = await window.api.activityGetLog({
        page: 1,
        limit: 5000,
        module: moduleFilter || undefined,
        action: actionFilter || undefined,
        userId: userFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        search: search || undefined
      })
      const rows = (allEntries.data || []).map((e: ActivityLogEntry) => ({
        'Date/Time': formatDateTime(e.createdAt),
        User: e.username || '',
        Action: e.action || '',
        Module: e.module || '',
        Entity: e.entityName || '',
        Details: displayDates(e.details) || ''
      }))
      const XLSX = (await import('xlsx-js-style')).default
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Activity Log')
      const colWidths = [
        { wch: 18 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 24 },
        { wch: 50 }
      ]
      ws['!cols'] = colWidths
      XLSX.writeFile(wb, 'Activity_Log.xlsx')
      showSuccess('Activity log exported to Excel')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to export')
    }
  }

  const selectStyle: React.CSSProperties = { minWidth: '120px' }
  const inputStyle: React.CSSProperties = { minWidth: '100px' }

  return (
    <div className="fade-in page wide">
      {/* Header */}
      <PageHeader
        icon={<ScrollText size={26} />}
        title="Activity Log"
        subtitle="System-wide audit trail"
        actions={
          <>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {total} {total === 1 ? 'entry' : 'entries'}
            </span>
            <button
              onClick={handleExportPDF}
              className="btn-secondary btn-sm"
              title="Export filtered entries to PDF"
            >
              <FileText size={14} /> Export PDF
            </button>
            <button
              onClick={handleExportExcel}
              className="btn-secondary btn-sm"
              title="Export filtered entries to Excel"
            >
              <Table size={14} /> Export Excel
            </button>
            <button
              onClick={() => setReloadKey((k) => k + 1)}
              className="btn-secondary btn-sm"
              title="Refresh"
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </>
        }
      />

      {/* Filters bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px',
          alignItems: 'center',
          padding: '12px 16px',
          marginBottom: '16px',
          borderRadius: '12px',
          background: 'var(--bg-card)',
          border: 'var(--glass-border)'
        }}
      >
        <Filter size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />

        <select
          value={moduleFilter}
          onChange={(e) => {
            setModuleFilter(e.target.value)
            setPage(1)
          }}
          style={selectStyle}
        >
          <option value="">All Modules</option>
          {modules.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value)
            setPage(1)
          }}
          style={selectStyle}
        >
          <option value="">All Actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          value={userFilter}
          onChange={(e) => {
            setUserFilter(e.target.value)
            setPage(1)
          }}
          style={selectStyle}
        >
          <option value="">All Users</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.username}
            </option>
          ))}
        </select>

        <DateRange
          from={dateFrom}
          to={dateTo}
          onChange={(f, t) => {
            setDateFrom(f)
            setDateTo(t)
            setPage(1)
          }}
          inputStyle={inputStyle}
        />

        <div style={{ position: 'relative', flex: 1, minWidth: '160px' }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: '8px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-secondary)'
            }}
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search entities, details, users..."
            style={{ ...inputStyle, width: '100%', paddingLeft: '28px' }}
          />
        </div>

        {(moduleFilter || actionFilter || userFilter || dateFrom || dateTo || searchInput) && (
          <button onClick={handleReset} className="btn-ghost btn-sm">
            Clear
          </button>
        )}
      </div>

      {/* Table */}
      <TableWrap>
        <table className="data-table">
          <thead>
            <tr>
              {[
                { id: 'date', label: 'Date / Time', width: '155px' },
                { id: 'user', label: 'User', width: '110px' },
                { id: 'module', label: 'Module', width: '110px' },
                { id: 'action', label: 'Action', width: '120px' },
                { id: 'entity', label: 'Entity', width: 'auto' },
                { id: 'details', label: 'Details', width: '35%' }
              ]
                .filter((h) => actVisibleSet.has(h.id))
                .map((h) => (
                  <th
                    key={h.id}
                    data-drop={{ module: 1, entity: 2, action: 3 }[h.id]}
                    style={{ width: h.width }}
                  >
                    {h.label}
                  </th>
                ))}
              <th style={{ textAlign: 'right', width: '40px' }}>
                <ColumnSelector
                  pageKey="activity-log"
                  allColumns={ACTIVITY_COLUMNS}
                  visibleColumns={actVisibleCols}
                  onChange={setActVisibleCols}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={actVisibleCols.length + 1}
                  className="muted"
                  style={{ padding: '48px', textAlign: 'center' }}
                >
                  Loading...
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={actVisibleCols.length + 1}>
                  <EmptyState
                    icon={<ScrollText size={36} />}
                    title="No activity entries found"
                    text={
                      total === 0 &&
                      !moduleFilter &&
                      !actionFilter &&
                      !userFilter &&
                      !dateFrom &&
                      !dateTo &&
                      !search
                        ? 'Activity will appear here as actions are logged across the system.'
                        : 'Try adjusting your filters to see more results.'
                    }
                  />
                </td>
              </tr>
            ) : (
              entries.map((entry) => {
                const actionStyle = getActionStyle(entry.action)
                const moduleColor = getModuleColor(entry.module)
                return (
                  <tr key={entry.id}>
                    {actVisibleSet.has('date') && (
                      <td
                        className="muted mono"
                        style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                      >
                        {formatDateTime(entry.createdAt)}
                      </td>
                    )}
                    {actVisibleSet.has('user') && (
                      <td style={{ fontWeight: 600 }}>{entry.username}</td>
                    )}
                    {actVisibleSet.has('module') && (
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: '6px',
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            background: `${moduleColor}15`,
                            color: moduleColor,
                            border: `1px solid ${moduleColor}30`,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {entry.module}
                        </span>
                      </td>
                    )}
                    {actVisibleSet.has('action') && (
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: '6px',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.3px',
                            background: actionStyle.bg,
                            color: actionStyle.color
                          }}
                        >
                          {entry.action.replace(/_/g, ' ')}
                        </span>
                      </td>
                    )}
                    {actVisibleSet.has('entity') && (
                      <td>
                        {entry.entityName &&
                        entry.entityId &&
                        OPENABLE.has(entry.entityType || '') ? (
                          <button
                            type="button"
                            className="link-btn"
                            title="Open it"
                            onClick={(e) => {
                              e.stopPropagation()
                              void openRecord(entry)
                            }}
                            style={{
                              fontWeight: 600,
                              color: 'var(--accent-primary)',
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              textAlign: 'left',
                              font: 'inherit'
                            }}
                          >
                            {entry.entityName}
                          </button>
                        ) : entry.entityName ? (
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            {entry.entityName}
                          </span>
                        ) : entry.entityType ? (
                          <span style={{ color: 'var(--text-primary)', opacity: 0.7 }}>
                            {entry.entityType}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)', opacity: 0.35 }}>
                            &mdash;
                          </span>
                        )}
                      </td>
                    )}
                    {actVisibleSet.has('details') && (
                      <td
                        className="muted"
                        style={{
                          fontSize: '0.8rem',
                          maxWidth: '260px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: expandedEntry === entry.id ? 'pre-wrap' : 'nowrap',
                          wordBreak: expandedEntry === entry.id ? 'break-word' : undefined,
                          cursor: entry.details && entry.details.length > 60 ? 'pointer' : undefined
                        }}
                        title={
                          entry.details && entry.details.length > 60
                            ? expandedEntry === entry.id
                              ? 'Click to collapse'
                              : 'Click to read all'
                            : entry.details || ''
                        }
                        onClick={() =>
                          entry.details &&
                          entry.details.length > 60 &&
                          setExpandedEntry(expandedEntry === entry.id ? null : entry.id)
                        }
                      >
                        {entry.details || ''}
                      </td>
                    )}
                    <td />
                    {/* spacer for column selector header */}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </TableWrap>

      {/* Pagination */}
      {totalPages > 1 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            marginTop: '16px'
          }}
        >
          <button
            onClick={() => setPage(1)}
            disabled={page === 1}
            className="btn-secondary btn-sm btn-icon"
          >
            <ChevronsLeft size={14} />
          </button>
          <button
            title="Previous"
            aria-label="Previous"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="btn-secondary btn-sm btn-icon"
          >
            <ChevronLeft size={14} />
          </button>
          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', padding: '0 8px' }}>
            Page {page} of {totalPages}
          </span>
          <button
            title="Next"
            aria-label="Next"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="btn-secondary btn-sm btn-icon"
          >
            <ChevronRight size={14} />
          </button>
          <button
            onClick={() => setPage(totalPages)}
            disabled={page === totalPages}
            className="btn-secondary btn-sm btn-icon"
          >
            <ChevronsRight size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
