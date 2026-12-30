import { needsPermission } from '../../../shared/requests'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  Calendar,
  Download,
  ChevronLeft,
  ChevronRight,
  Eye,
  ChevronUp,
  ChevronDown as ChevronDownIcon,
  Plus,
  Trash2,
  Edit3,
  X,
  Check,
  MessageSquare,
  Search,
  Filter,
  RefreshCw
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { formatDate, formatDateTime } from '../utils/dateUtils'
import { startTrail, type TrailItem } from '../utils/recordTrail'
import ColumnSelector from './ColumnSelector'
import { useColumnPrefs, type ColumnDef } from '../utils/useColumnPrefs'
import { confirmDialog } from './DialogHost'
import { Modal, DateInput, TableWrap, QuickLookButton } from './ui'
import RenewDialog from './RenewDialog'
import type { PolicyRenewalRow, PolicyRenewalNote, RenewalStatusType } from '../../../shared/types'

interface PolicyRenewalsProps {
  onNavigateToVessel?: (vesselId: string) => void
  onCreateRenewalQuotation?: (quotationId: string) => void
}

/** The period shown, starting at (month, 3 months) or around (quarter, year) the chosen month */
type Span = 'month' | 'three' | 'quarter' | 'year'
const SPANS: { key: Span; label: string }[] = [
  { key: 'month', label: 'One month' },
  { key: 'three', label: '3 months' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Whole year' }
]

/** A renewal row; a period of several months tags each with the month it belongs to */
type RenewalRow = PolicyRenewalRow & { _monthLabel?: string }

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

type SortField =
  | 'vesselName'
  | 'customerName'
  | 'policyTypeName'
  | 'policyNumber'
  | 'endDate'
  | 'premium'
  | 'renewalStatusName'
  | 'quotationSentDate'
  | 'daysUntil'
type SortDir = 'asc' | 'desc'

const DEFAULT_COLORS = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6'
]

function daysUntil(dateStr: string): number {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.ceil((new Date(dateStr).getTime() - today.getTime()) / 86400000)
}

interface PolicyTypeOption {
  id: string
  name: string
}

// Default column widths: Vessel, Customer, PolicyType, PolicyNo, EndDate, Premium, Days, Status, QuotSent, Actions
const DEFAULT_COL_WIDTHS = [185, 155, 120, 130, 112, 125, 105, 130, 140, 125]

// premium arrives as the raw DECIMAL string from policies:getRenewalsByMonth
function formatPremium(value: string | number | null, currency: string | null): string {
  if (value == null) return '-'
  const cur = currency || 'USD'
  return `${cur} ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

/** The Quot. Sent and Policy Sent dates: saved on leaving the field */
function SentDate({
  label,
  value,
  onSave
}: {
  label: string
  value: string | null | undefined
  onSave: (date: string) => Promise<void>
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <DateInput
      aria-label={label}
      value={draft ?? value ?? ''}
      onFocus={() => setDraft(value || '')}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={async (e) => {
        const next = e.target.value
        try {
          if (next !== (value || '')) await onSave(next)
        } finally {
          setDraft(null)
        }
      }}
      style={{ padding: '5px 8px', fontSize: '0.82rem', width: '100%', minWidth: '130px' }}
    />
  )
}

/** Under the quotation's date once the policy is sent; the status fills it. A row without it
 *  (before 2026-12-25, or cleared) gets a link instead of an empty field */
function PolicySentDate({
  row,
  onSave
}: {
  row: RenewalRow
  onSave: (date: string) => Promise<void>
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  if (!row.policySentDate && !open)
    return /^policy sent/i.test(row.renewalStatusName || '') ? (
      <button
        className="btn-link"
        style={{ display: 'block', marginTop: '4px', fontSize: '0.75rem' }}
        onClick={() => setOpen(true)}
      >
        Add policy date
      </button>
    ) : null
  return (
    <label style={{ display: 'block', marginTop: '6px' }}>
      <span className="muted" style={{ fontSize: '0.75rem' }}>
        Policy sent
      </span>
      <SentDate
        label={`Policy sent, ${row.vesselName}`}
        value={row.policySentDate}
        onSave={onSave}
      />
    </label>
  )
}

export default function PolicyRenewals({
  onNavigateToVessel,
  onCreateRenewalQuotation
}: PolicyRenewalsProps): React.JSX.Element {
  const { user, hasPermission } = useAuth()
  const canManage = hasPermission('renewals:manage')
  const canNotes = hasPermission('renewals:notes') || canManage
  const now = new Date()
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1) // 1-based
  const [renewals, setRenewals] = useState<RenewalRow[]>([])
  // Receipts naming each renewal's policy number: total received per currency
  const [paidByPolicy, setPaidByPolicy] = useState<Record<string, Record<string, number>>>({})
  useEffect(() => {
    const numbers = [...new Set(renewals.map((r) => r.policyNumber).filter(Boolean))] as string[]
    if (numbers.length === 0) return
    let alive = true
    window.api
      .receiptSummaries(numbers)
      .then((list) => {
        if (alive && Array.isArray(list))
          setPaidByPolicy(Object.fromEntries(list.map((s) => [s.key, s.totals])))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [renewals])
  const [loading, setLoading] = useState(false)
  const [sortField, setSortFieldRaw] = useState<SortField>(
    () => (localStorage.getItem('renewals_sortField') as SortField) || 'endDate'
  )
  const [sortDir, setSortDirRaw] = useState<SortDir>(
    () => (localStorage.getItem('renewals_sortDir') as SortDir) || 'asc'
  )
  const setSortField = (f: SortField): void => {
    setSortFieldRaw(f)
    localStorage.setItem('renewals_sortField', f)
  }
  const setSortDir = (d: SortDir | ((prev: SortDir) => SortDir)): void => {
    setSortDirRaw((prev) => {
      const val = typeof d === 'function' ? d(prev) : d
      localStorage.setItem('renewals_sortDir', val)
      return val
    })
  }
  const [groupByFleet, setGroupByFleet] = useState(false)
  const [span, setSpan] = useState<Span>('month')
  const multiMonthView = span !== 'month'
  // First month and number of months of the period
  const firstMonth =
    span === 'year'
      ? 1
      : span === 'quarter'
        ? Math.floor((selectedMonth - 1) / 3) * 3 + 1
        : selectedMonth
  const monthCount = span === 'year' ? 12 : span === 'month' ? 1 : 3
  const periodLabel = ((): string => {
    if (span === 'year') return String(selectedYear)
    if (span === 'quarter') return `Q${Math.ceil(selectedMonth / 3)} ${selectedYear}`
    const from = `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`
    if (span === 'month') return from
    const last = selectedMonth + 1 // 0-based index of the third month
    return `${MONTH_NAMES[selectedMonth - 1].slice(0, 3)} to ${MONTH_NAMES[last % 12].slice(0, 3)} ${selectedYear + (last > 11 ? 1 : 0)}`
  })()
  const [search, setSearch] = useState('')
  const [policyTypes, setPolicyTypes] = useState<PolicyTypeOption[]>([])
  const [policyTypeFilter, setPolicyTypeFilter] = useState<string>('all')

  // Renewal status management
  const [statusTypes, setStatusTypes] = useState<RenewalStatusType[]>([])
  const [showStatusManager, setShowStatusManager] = useState(false)
  const [newStatusName, setNewStatusName] = useState('')
  const [newStatusColor, setNewStatusColor] = useState(DEFAULT_COLORS[0])
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null)
  const [editStatusName, setEditStatusName] = useState('')
  const [editStatusColor, setEditStatusColor] = useState('')

  // Renewal notes modal
  const [notesModal, setNotesModal] = useState<{
    id: string
    vesselName: string
    policyType: string
    policyNumber: string
  } | null>(null)
  const [renewalNotes, setRenewalNotes] = useState<PolicyRenewalNote[]>([])
  const [notesLoading, setNotesLoading] = useState(false)
  const [newNoteText, setNewNoteText] = useState('')
  const [notesSaving, setNotesSaving] = useState(false)

  // Column resizing
  const [colWidths, setColWidths] = useState<number[]>(DEFAULT_COL_WIDTHS)
  const resizeRef = useRef<{ colIdx: number; startX: number; startWidth: number } | null>(null)
  const colWidthsRef = useRef(colWidths)
  const dragListenersRef = useRef<{ move: (e: MouseEvent) => void; up: () => void } | null>(null)

  // Clean up any dangling drag listeners on unmount
  useEffect(() => {
    return () => {
      if (dragListenersRef.current) {
        document.removeEventListener('mousemove', dragListenersRef.current.move)
        document.removeEventListener('mouseup', dragListenersRef.current.up)
        dragListenersRef.current = null
      }
    }
  }, [])

  // Renew dialog (one or more vessels of the clicked row's cover)
  const [renewRow, setRenewRow] = useState<RenewalRow | null>(null)

  // Column preferences
  const RENEWAL_COLUMNS: ColumnDef[] = useMemo(
    () => [
      { id: 'vessel', label: 'Vessel', defaultVisible: true },
      { id: 'customer', label: 'Customer', defaultVisible: true },
      { id: 'policyType', label: 'Policy Type', defaultVisible: false },
      { id: 'policyNo', label: 'Policy No.', defaultVisible: false },
      { id: 'endDate', label: 'End Date', defaultVisible: true },
      { id: 'premium', label: 'Premium', defaultVisible: true },
      { id: 'days', label: 'Days', defaultVisible: true },
      { id: 'status', label: 'Status', defaultVisible: true },
      { id: 'quotSent', label: 'Quot. Sent', defaultVisible: true },
      { id: 'actions', label: 'Actions', defaultVisible: true }
    ],
    []
  )
  const { visibleColumns: rnVisibleCols, setVisibleColumns: setRnVisibleCols } = useColumnPrefs(
    'renewals',
    RENEWAL_COLUMNS
  )
  const rnVisSet = new Set(rnVisibleCols)

  // Load the user's saved column widths from localStorage when the user is known / changes
  // (adjusting state during render, not in an effect)
  const [widthsUserId, setWidthsUserId] = useState<string | undefined>(undefined)
  if (widthsUserId !== user?.id) {
    setWidthsUserId(user?.id)
    if (user?.id) {
      const saved = localStorage.getItem(`renewal_col_widths_${user.id}`)
      if (saved) {
        try {
          const parsed = JSON.parse(saved)
          if (Array.isArray(parsed) && parsed.length > 0) {
            // Pad with defaults if columns were added, or truncate if removed
            const merged = DEFAULT_COL_WIDTHS.map((def, i) => (i < parsed.length ? parsed[i] : def))
            setColWidths(merged)
          }
        } catch {
          /* ignore */
        }
      }
    }
  }

  // Keep ref in sync with state (used to read latest value in event handlers)
  useEffect(() => {
    colWidthsRef.current = colWidths
  }, [colWidths])

  // Load policy types on mount
  useEffect(() => {
    window.api
      .getPolicyTypes()
      .then((types) => {
        if (Array.isArray(types)) {
          setPolicyTypes(types.map((t) => ({ id: t.id, name: t.name })))
        }
      })
      .catch(() => {})
  }, [])

  // Bumped to reload the renewals / the status types (after a status or note change)
  const [renewalsKey, setRenewalsKey] = useState(0)
  const [statusTypesKey, setStatusTypesKey] = useState(0)
  const loadRenewals = (): void => setRenewalsKey((k) => k + 1)
  const loadStatusTypes = (): void => setStatusTypesKey((k) => k + 1)

  useEffect(() => {
    let alive = true
    const fetchRenewals = async (): Promise<void> => {
      setLoading(true)
      try {
        if (multiMonthView) {
          // The consecutive months of the period
          const months: { year: number; month: number }[] = []
          let y = selectedYear,
            m = firstMonth
          for (let i = 0; i < monthCount; i++) {
            months.push({ year: y, month: m })
            m++
            if (m > 12) {
              m = 1
              y++
            }
          }
          const results = await Promise.all(
            months.map(({ year, month }) => window.api.getPolicyRenewalsByMonth(year, month))
          )
          // Tag each record with its month label so grouping works
          const combined = results.flatMap((data, i) =>
            (Array.isArray(data) ? data : []).map((r) => ({
              ...r,
              _monthLabel: `${MONTH_NAMES[months[i].month - 1]} ${months[i].year}`
            }))
          )
          if (!alive) return
          setRenewals(combined)
        } else {
          const data = await window.api.getPolicyRenewalsByMonth(selectedYear, firstMonth)
          if (!alive) return
          setRenewals(Array.isArray(data) ? data : [])
        }
      } catch {
        if (!alive) return
        setRenewals([])
      }
      if (alive) setLoading(false)
    }
    void fetchRenewals()
    return () => {
      alive = false
    }
  }, [selectedYear, firstMonth, monthCount, multiMonthView, renewalsKey])

  useEffect(() => {
    let alive = true
    const fetchStatusTypes = async (): Promise<void> => {
      try {
        const data = await window.api.getRenewalStatusTypes()
        if (alive) setStatusTypes(Array.isArray(data) ? data : [])
      } catch {
        if (alive) setStatusTypes([])
      }
    }
    void fetchStatusTypes()
    return () => {
      alive = false
    }
  }, [selectedYear, selectedMonth, multiMonthView, statusTypesKey])

  const handleAddStatus = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newStatusName.trim()) return
    await window.api.addRenewalStatusType(newStatusName.trim(), newStatusColor)
    setNewStatusName('')
    setNewStatusColor(DEFAULT_COLORS[0])
    loadStatusTypes()
  }

  const handleDeleteStatus = async (id: string): Promise<void> => {
    if (
      !(await confirmDialog(
        'Delete this status? Policies using it will have their status cleared.'
      ))
    )
      return
    await window.api.deleteRenewalStatusType(id)
    loadStatusTypes()
    loadRenewals()
  }

  const handleSaveEditStatus = async (id: string): Promise<void> => {
    if (!editStatusName.trim()) return
    await window.api.updateRenewalStatusType(id, editStatusName.trim(), editStatusColor)
    setEditingStatusId(null)
    loadStatusTypes()
    loadRenewals()
  }

  const handleOpenNotes = async (r: RenewalRow): Promise<void> => {
    setNotesModal({
      id: r.id,
      vesselName: r.vesselName,
      policyType: r.policyTypeName,
      policyNumber: r.policyNumber || ''
    })
    setRenewalNotes([])
    setNewNoteText('')
    setNotesLoading(true)
    try {
      const data = await window.api.getPolicyRenewalNotes(r.id, r.policyNumber || '')
      setRenewalNotes(Array.isArray(data) ? data : [])
    } finally {
      setNotesLoading(false)
    }
  }

  const handleAddNote = async (): Promise<void> => {
    if (!notesModal || !newNoteText.trim()) return
    setNotesSaving(true)
    try {
      const note = await window.api.addPolicyRenewalNote(
        notesModal.id,
        notesModal.policyNumber,
        newNoteText.trim()
      )
      setRenewalNotes((prev) => [...prev, note])
      setNewNoteText('')
      // Update note count badge in the table
      setRenewals((prev) =>
        prev.map((r) => (r.id === notesModal.id ? { ...r, noteCount: (r.noteCount || 0) + 1 } : r))
      )
    } finally {
      setNotesSaving(false)
    }
  }

  const handleDeleteNote = async (noteId: string): Promise<void> => {
    if (!notesModal) return
    await window.api.deletePolicyRenewalNote(noteId)
    setRenewalNotes((prev) => prev.filter((n) => n.id !== noteId))
    setRenewals((prev) =>
      prev.map((r) =>
        r.id === notesModal.id ? { ...r, noteCount: Math.max(0, (r.noteCount || 1) - 1) } : r
      )
    )
  }

  const handleSetSentDate = async (
    policyId: string,
    key: 'quotationSentDate' | 'policySentDate',
    date: string
  ): Promise<void> => {
    const val = date || null
    if (key === 'policySentDate') await window.api.setPolicySentDate(policyId, val)
    else await window.api.setQuotationSentDate(policyId, val)
    setRenewals((prev) => prev.map((r) => (r.id === policyId ? { ...r, [key]: val } : r)))
  }

  const handleSetStatus = async (policyId: string, statusId: string | null): Promise<void> => {
    // The status fills its own empty date: Quotation sent or Policy sent
    const dates = await window.api.setRenewalStatusForPolicy(policyId, statusId)
    setRenewals((prev) =>
      prev.map((r) => {
        if (r.id !== policyId) return r
        const st = statusId ? statusTypes.find((s) => s.id === statusId) : null
        return {
          ...r,
          renewalStatusId: statusId,
          renewalStatusName: st?.name || null,
          renewalStatusColor: st?.color || null,
          ...dates
        }
      })
    )
  }

  const handleResizeStart = (colIdx: number, e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    resizeRef.current = { colIdx, startX: e.clientX, startWidth: colWidths[colIdx] }

    const onMouseMove = (moveEvent: MouseEvent): void => {
      if (!resizeRef.current) return
      const { colIdx: ci, startX, startWidth } = resizeRef.current
      const delta = moveEvent.clientX - startX
      setColWidths((prev) => {
        const next = [...prev]
        next[ci] = Math.max(60, startWidth + delta)
        return next
      })
    }

    const onMouseUp = (): void => {
      resizeRef.current = null
      dragListenersRef.current = null
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      if (user?.id) {
        localStorage.setItem(`renewal_col_widths_${user.id}`, JSON.stringify(colWidthsRef.current))
      }
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    dragListenersRef.current = { move: onMouseMove, up: onMouseUp }
  }

  // One step = one month, or a whole quarter / year in those views
  const step = (dir: 1 | -1): void => {
    const by = span === 'year' ? 12 : span === 'quarter' ? 3 : 1
    const index = selectedYear * 12 + (selectedMonth - 1) + dir * by
    setSelectedYear(Math.floor(index / 12))
    setSelectedMonth((index % 12) + 1)
  }
  const goToPreviousMonth = (): void => step(-1)
  const goToNextMonth = (): void => step(1)

  const goToCurrentMonth = (): void => {
    setSelectedYear(now.getFullYear())
    setSelectedMonth(now.getMonth() + 1)
  }

  const handleSort = (field: SortField): void => {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortField(field)
      setSortDir('asc')
    }
  }

  const sortedRenewals = useMemo(() => {
    let filtered = renewals
    if (policyTypeFilter !== 'all') {
      const filterPt = policyTypes.find((pt) => pt.id === policyTypeFilter)
      filtered = filtered.filter(
        (r) =>
          r.policyTypeId === policyTypeFilter || (filterPt && r.policyTypeName === filterPt.name)
      )
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      filtered = filtered.filter(
        (r) =>
          (r.vesselName || '').toLowerCase().includes(q) ||
          (r.imoNumber || '').toLowerCase().includes(q) ||
          (r.customerName || '').toLowerCase().includes(q) ||
          (r.fleetName || '').toLowerCase().includes(q) ||
          (r.policyTypeName || '').toLowerCase().includes(q) ||
          (r.policyNumber || '').toLowerCase().includes(q) ||
          (r.renewalStatusName || '').toLowerCase().includes(q)
      )
    }
    const sorted = [...filtered]
    sorted.sort((a, b) => {
      if (sortField === 'premium') {
        const diff = (Number(a.premium) || 0) - (Number(b.premium) || 0)
        return sortDir === 'asc' ? diff : -diff
      }
      if (sortField === 'daysUntil') {
        const diff = daysUntil(a.endDate) - daysUntil(b.endDate)
        return sortDir === 'asc' ? diff : -diff
      }
      const aVal = a[sortField] ?? ''
      const bVal = b[sortField] ?? ''
      const cmp = String(aVal).localeCompare(String(bVal))
      return sortDir === 'asc' ? cmp : -cmp
    })
    return sorted
  }, [renewals, sortField, sortDir, search, policyTypeFilter, policyTypes])

  // The vessels in the order shown: by month when several are, then by fleet when grouped
  const openVessel = (vesselId: string): void => {
    const months = [...new Set(sortedRenewals.map((r) => r._monthLabel || ''))]
    const fleet = (r: RenewalRow): string => (groupByFleet && r.fleetName) || ''
    const order = sortedRenewals
      .map((r, i) => ({ r, i, m: months.indexOf(r._monthLabel || '') }))
      .sort(
        (a, b) =>
          a.m - b.m ||
          Number(!fleet(a.r)) - Number(!fleet(b.r)) ||
          fleet(a.r).localeCompare(fleet(b.r)) ||
          a.i - b.i
      )
    const item = (id: string): TrailItem => ({ type: 'vessel', id, section: 'policies' })
    startTrail(
      order.map((x) => item(x.r.vesselId)),
      item(vesselId),
      { back: 'renewals' }
    )
    onNavigateToVessel?.(vesselId)
  }

  const groupedRenewals = useMemo(() => {
    if (!groupByFleet) return null
    const groups = new Map<string, RenewalRow[]>()
    for (const r of sortedRenewals) {
      const key = r.fleetName || '— Unassigned —'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(r)
    }
    return Array.from(groups.entries()).sort((a, b) => {
      if (a[0] === '— Unassigned —') return 1
      if (b[0] === '— Unassigned —') return -1
      return a[0].localeCompare(b[0])
    })
  }, [sortedRenewals, groupByFleet])

  const kpis = useMemo(() => {
    const filterPt =
      policyTypeFilter !== 'all' ? policyTypes.find((pt) => pt.id === policyTypeFilter) : null
    const data =
      policyTypeFilter !== 'all'
        ? renewals.filter(
            (r) =>
              r.policyTypeId === policyTypeFilter ||
              (filterPt && r.policyTypeName === filterPt.name)
          )
        : renewals
    const total = data.length
    // Premiums are summed PER CURRENCY — adding USD and EUR together is meaningless
    const byCurrency = new Map<string, { sum: number; count: number }>()
    for (const r of data) {
      const p = Number(r.premium) || 0
      if (p <= 0) continue
      const cur = r.currency || 'USD'
      const e = byCurrency.get(cur) || { sum: 0, count: 0 }
      e.sum += p
      e.count++
      byCurrency.set(cur, e)
    }
    const curs = [...byCurrency.entries()].sort((a, b) => b[1].sum - a[1].sum)
    const fmtCur = (cur: string, n: number): string => `${cur} ${Math.round(n).toLocaleString()}`
    const totalPremiumLabel =
      curs.length > 0 ? curs.map(([c, e]) => fmtCur(c, e.sum)).join(' · ') : '--'
    const avgPremiumLabel =
      curs.length > 0 ? curs.map(([c, e]) => fmtCur(c, e.sum / e.count)).join(' · ') : '--'
    const withStatus = data.filter((r) => r.renewalStatusName)
    const renewalRate = total > 0 ? Math.round((withStatus.length / total) * 100) : 0
    return { total, totalPremiumLabel, avgPremiumLabel, renewalRate }
  }, [renewals, policyTypeFilter, policyTypes])

  const exportToExcel = async (): Promise<void> => {
    // Load notes for all renewals
    const notesByKey = new Map<string, string>()
    try {
      const notePromises = sortedRenewals.map(async (r) => {
        if (!r.id) return
        const notes = await window.api.getPolicyRenewalNotes(r.id, r.policyNumber || '')
        if (Array.isArray(notes) && notes.length > 0) {
          const formatted = notes
            .map(
              (n) =>
                `[${n.createdByUsername || 'unknown'} ${formatDateTime(n.createdAt)}] ${n.note}`
            )
            .join('\n')
          notesByKey.set(`${r.id}::${r.policyNumber || ''}`, formatted)
        }
      })
      await Promise.all(notePromises)
    } catch {
      /* proceed without notes */
    }

    const rows = sortedRenewals.map((r) => ({
      Vessel: r.vesselName,
      IMO: r.imoNumber,
      Customer: r.customerName || '-',
      Fleet: r.fleetName || '-',
      'Policy Type': r.policyTypeName,
      'Policy Number': r.policyNumber || '',
      'End Date': formatDate(r.endDate),
      Premium: r.premium != null ? Number(r.premium) : '',
      Currency: r.currency || 'USD',
      'Days Until Expiry': r.endDate ? daysUntil(r.endDate) : '',
      'Renewal Status': r.renewalStatusName || '',
      'Quotation Sent': formatDate(r.quotationSentDate),
      'Policy Sent': formatDate(r.policySentDate),
      Notes: notesByKey.get(`${r.id}::${r.policyNumber || ''}`) || ''
    }))
    const XLSX = (await import('xlsx-js-style')).default
    const ws = XLSX.utils.json_to_sheet(rows)
    // Set wider column width for Notes
    const colWidths = Object.keys(rows[0] || {}).map((k, i) => ({
      wch: k === 'Notes' ? 60 : i === 0 ? 20 : 15
    }))
    ws['!cols'] = colWidths
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Renewals')
    XLSX.writeFile(wb, `Renewals_${periodLabel.replace(/\s+/g, '_')}.xlsx`)
  }

  const renderSortIcon = (field: SortField): React.JSX.Element => {
    if (sortField !== field) return <span style={{ opacity: 0.3, fontSize: '0.7rem' }}>↕</span>
    return sortDir === 'asc' ? <ChevronUp size={14} /> : <ChevronDownIcon size={14} />
  }

  const thBase: React.CSSProperties = { overflow: 'hidden' }

  const renderResizeHandle = (colIdx: number): React.JSX.Element => (
    <div
      onMouseDown={(e) => handleResizeStart(colIdx, e)}
      style={{
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        width: '5px',
        cursor: 'col-resize',
        zIndex: 3
      }}
    />
  )

  const renderRenewalRow = (r: RenewalRow, idx: number): React.JSX.Element => (
    <tr key={r.id || idx}>
      {rnVisSet.has('vessel') && (
        <td style={{ overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
            <span
              style={{
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
            >
              {r.vesselName}
            </span>
            {r.policyTypeName && (
              <span
                style={{
                  padding: '1px 6px',
                  borderRadius: '8px',
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  background: 'rgba(var(--accent-primary-rgb), 0.1)',
                  color: 'var(--accent-primary)',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                {r.policyTypeName}
              </span>
            )}
          </div>
          {r.imoNumber && (
            <div
              className="mono"
              style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '1px' }}
            >
              IMO: {r.imoNumber}
            </div>
          )}
        </td>
      )}
      {rnVisSet.has('customer') && (
        <td
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          <div
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {r.customerName || '\u2014'}
          </div>
          {r.fleetName && (
            <div style={{ fontSize: '0.7rem', color: 'var(--accent-primary)', marginTop: '2px' }}>
              {r.fleetName}
            </div>
          )}
        </td>
      )}
      {rnVisSet.has('policyType') && (
        <td
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          {r.policyTypeName}
        </td>
      )}
      {rnVisSet.has('policyNo') && (
        <td
          className="muted mono"
          style={{
            fontSize: '0.82rem',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          {r.policyNumber || '-'}
        </td>
      )}
      {rnVisSet.has('endDate') && (
        <td
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          {formatDate(r.endDate) || r.endDate || '-'}
        </td>
      )}
      {rnVisSet.has('premium') && (
        <td
          className="num"
          style={{
            fontWeight: '500',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}
        >
          {formatPremium(r.premium, r.currency)}
          {r.policyNumber && paidByPolicy[r.policyNumber] && (
            <div
              className="muted"
              style={{ fontSize: '0.72rem', fontWeight: 400 }}
              title="Received on receipts naming this policy number"
            >
              Paid{' '}
              {Object.entries(paidByPolicy[r.policyNumber])
                .map(([cur, amt]) => formatPremium(amt, cur))
                .join(' + ')}
            </div>
          )}
        </td>
      )}
      {rnVisSet.has('days') && (
        <td style={{ textAlign: 'right' }}>
          {r.endDate ? (
            (() => {
              const d = daysUntil(r.endDate)
              const color =
                d < 0
                  ? 'var(--danger)'
                  : d <= 30
                    ? 'var(--warning)'
                    : d <= 60
                      ? '#ffa726'
                      : 'var(--success)'
              const bg =
                d < 0
                  ? 'rgba(255,77,77,0.1)'
                  : d <= 30
                    ? 'rgba(230,138,0,0.1)'
                    : d <= 60
                      ? 'rgba(255,167,38,0.1)'
                      : 'rgba(0,200,100,0.1)'
              const label = d < 0 ? `${Math.abs(d)}d overdue` : d === 0 ? 'Today' : `${d}d`
              return (
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '10px',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    background: bg,
                    color,
                    whiteSpace: 'nowrap'
                  }}
                >
                  {label}
                </span>
              )
            })()
          ) : (
            <span style={{ color: 'var(--text-secondary)' }}>-</span>
          )}
        </td>
      )}
      {rnVisSet.has('status') && (
        <td>
          <select
            value={r.renewalStatusId || ''}
            onChange={(e) => handleSetStatus(r.id, e.target.value || null)}
            disabled={!canManage}
            title={canManage ? undefined : needsPermission('renewals:manage')}
            style={{
              padding: '3px 6px',
              borderRadius: '10px',
              border: r.renewalStatusColor
                ? `2px solid ${r.renewalStatusColor}`
                : '1px solid var(--input-border)',
              background: r.renewalStatusColor ? `${r.renewalStatusColor}22` : 'var(--input-bg)',
              color: r.renewalStatusId ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.78rem',
              fontWeight: r.renewalStatusId ? '600' : '400',
              cursor: 'pointer',
              minWidth: '90px',
              maxWidth: '100%'
            }}
          >
            <option value="">— None —</option>
            {statusTypes.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
        </td>
      )}
      {rnVisSet.has('quotSent') && (
        <td>
          <SentDate
            label={`Quotation sent, ${r.vesselName}`}
            value={r.quotationSentDate}
            onSave={(d) => handleSetSentDate(r.id, 'quotationSentDate', d)}
          />
          <PolicySentDate row={r} onSave={(d) => handleSetSentDate(r.id, 'policySentDate', d)} />
          {/* The renewal already in progress (or the policy that renewed it) */}
          {(r.renewedByPolicyNumber || r.renewalQuotationRef) && (
            <button
              type="button"
              className="mono"
              onClick={(e) => {
                e.stopPropagation()
                if (r.renewalQuotationId) onCreateRenewalQuotation?.(r.renewalQuotationId)
              }}
              title={r.renewalQuotationId ? 'Open the renewal quotation' : undefined}
              style={{
                display: 'block',
                marginTop: '4px',
                padding: 0,
                border: 'none',
                background: 'none',
                color: r.renewedByPolicyNumber ? 'var(--success)' : 'var(--accent-primary)',
                fontSize: '0.75rem',
                cursor: r.renewalQuotationId ? 'pointer' : 'default',
                textAlign: 'left'
              }}
            >
              {r.renewedByPolicyNumber
                ? `Renewed: ${r.renewedByPolicyNumber}`
                : `${r.renewalQuotationRef}${r.renewalQuotationStep ? ` · ${r.renewalQuotationStep}` : ''}`}
            </button>
          )}
        </td>
      )}
      {rnVisSet.has('actions') ? (
        <td style={{ textAlign: 'center' }}>
          <div
            style={{
              display: 'inline-flex',
              gap: 0,
              alignItems: 'center',
              borderRadius: '8px',
              border: 'var(--glass-border)'
            }}
          >
            {/* Notes */}
            <button
              onClick={() => handleOpenNotes(r)}
              style={{
                padding: '6px 6px',
                background: 'transparent',
                border: 'none',
                borderRight: '1px solid var(--glass-border-color)',
                cursor: 'pointer',
                color: (r.noteCount ?? 0) > 0 ? 'var(--accent-primary)' : 'var(--text-secondary)',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background 0.12s'
              }}
              title={
                (r.noteCount ?? 0) > 0
                  ? `${r.noteCount} note${(r.noteCount ?? 0) > 1 ? 's' : ''}`
                  : 'Add notes'
              }
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--row-hover)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
              }}
            >
              <MessageSquare size={14} />
              {(r.noteCount ?? 0) > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: '-4px',
                    right: '-4px',
                    background: 'var(--accent-primary)',
                    color: '#fff',
                    fontSize: '0.6rem',
                    fontWeight: 700,
                    minWidth: '14px',
                    height: '14px',
                    borderRadius: '7px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 3px'
                  }}
                >
                  {r.noteCount}
                </span>
              )}
            </button>
            {/* Renew */}
            {hasPermission('quotations:create') && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  // A renewal quotation exists already: open it instead of making a second one
                  if (r.renewalQuotationId) {
                    onCreateRenewalQuotation?.(r.renewalQuotationId)
                    return
                  }
                  setRenewRow(r)
                }}
                style={{
                  padding: r.renewalQuotationId ? '6px 9px' : '6px 4px',
                  background: 'transparent',
                  border: 'none',
                  borderRight: '1px solid var(--glass-border-color)',
                  cursor: 'pointer',
                  color: 'var(--accent-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  transition: 'background 0.12s'
                }}
                title={
                  r.renewalQuotationId
                    ? `Open renewal quotation ${r.renewalQuotationRef || ''}`.trim()
                    : 'Create renewal quotation'
                }
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(var(--accent-primary-rgb), 0.08)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                {r.renewalQuotationId ? <RefreshCw size={14} /> : 'Renew'}
              </button>
            )}
            <QuickLookButton type="vessel" id={r.vesselId} />
            {/* View */}
            <button
              onClick={() => openVessel(r.vesselId)}
              style={{
                padding: '6px 6px',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background 0.12s'
              }}
              title="View vessel"
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--row-hover)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
              }}
            >
              <Eye size={14} />
            </button>
          </div>
        </td>
      ) : (
        <td />
      )}
    </tr>
  )

  return (
    <div>
      <div className="stat-strip">
        {[
          ['Renewals', kpis.total],
          ['Total premium', kpis.totalPremiumLabel],
          ['Average', kpis.avgPremiumLabel],
          ['With a status', `${kpis.renewalRate}%`]
        ].map(([label, value]) => (
          <div key={label} className="glass-card stat">
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>

      {/* Month Selector */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginBottom: '10px',
          flexWrap: 'wrap'
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            background: 'var(--bg-card)',
            borderRadius: '10px',
            padding: '1px',
            border: 'var(--glass-border)'
          }}
        >
          <button
            onClick={goToPreviousMonth}
            style={{
              padding: '6px',
              background: 'transparent',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center'
            }}
            title={span === 'month' ? 'Previous month' : 'Earlier'}
          >
            <ChevronLeft size={18} />
          </button>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '4px 8px',
              minWidth: '170px',
              justifyContent: 'center'
            }}
          >
            <Calendar size={18} color="var(--accent-primary)" />
            <span style={{ fontWeight: '700', fontSize: '0.95rem', color: 'var(--text-primary)' }}>
              {periodLabel}
            </span>
          </div>
          <button
            onClick={goToNextMonth}
            style={{
              padding: '6px',
              background: 'transparent',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center'
            }}
            title={span === 'month' ? 'Next month' : 'Later'}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <button onClick={goToCurrentMonth} className="btn-secondary btn-sm">
          Today
        </button>

        {/* Year selector */}
        <div>
          <select
            aria-label="Year"
            title="Year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid var(--input-border)',
              background: 'var(--input-bg)',
              color: 'var(--text-primary)',
              fontSize: '0.85rem'
            }}
          >
            {Array.from({ length: 6 }, (_, i) => now.getFullYear() - 2 + i).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: '12px',
              color: 'var(--text-secondary)',
              opacity: 0.5,
              pointerEvents: 'none'
            }}
          />
          <input
            type="text"
            placeholder="Search..."
            aria-label="Search renewals"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              padding: '6px 24px 6px 32px',
              fontSize: '0.85rem',
              borderRadius: '8px',
              border: '1px solid var(--input-border)',
              background: 'var(--input-bg)',
              color: 'var(--text-primary)',
              width: '150px'
            }}
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              style={{
                position: 'absolute',
                right: '8px',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                padding: '2px'
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <select
          value={span}
          onChange={(e) => setSpan(e.target.value as Span)}
          aria-label="Period shown"
          title="Period shown; the totals above follow it"
          style={{ fontSize: '0.85rem', padding: '6px 10px' }}
        >
          {SPANS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>

        <button
          onClick={() => setGroupByFleet((v) => !v)}
          className={`${groupByFleet ? 'btn-primary' : 'btn-secondary'} btn-sm`}
          title={groupByFleet ? 'Switch to flat list' : 'Group rows by fleet'}
        >
          By fleet
        </button>

        {canManage && (
          <button
            onClick={() => setShowStatusManager((v) => !v)}
            className={`${showStatusManager ? 'btn-primary' : 'btn-secondary'} btn-sm`}
          >
            <Edit3 size={14} /> Statuses
          </button>
        )}

        {renewals.length > 0 && (
          <button
            onClick={exportToExcel}
            className="btn-primary btn-sm"
            style={{ marginLeft: 'auto' }}
          >
            <Download size={14} /> Excel
          </button>
        )}
      </div>

      {/* Status Manager */}
      {showStatusManager && (
        <div
          style={{
            background: 'var(--bg-card)',
            borderRadius: '12px',
            padding: '20px',
            marginBottom: '24px',
            border: 'var(--glass-border)'
          }}
        >
          <h3
            style={{
              marginBottom: '16px',
              fontSize: '1rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            <Edit3 size={16} color="var(--accent-primary)" /> Renewal Statuses
          </h3>

          {/* Existing statuses */}
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}
          >
            {statusTypes.length === 0 && (
              <p
                style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontStyle: 'italic' }}
              >
                No statuses created yet.
              </p>
            )}
            {statusTypes.map((st) => (
              <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {editingStatusId === st.id ? (
                  <>
                    <input
                      type="color"
                      value={editStatusColor}
                      onChange={(e) => setEditStatusColor(e.target.value)}
                      style={{
                        width: '36px',
                        height: '32px',
                        padding: '2px',
                        borderRadius: '4px',
                        border: '1px solid var(--input-border)',
                        cursor: 'pointer'
                      }}
                    />
                    <input
                      type="text"
                      value={editStatusName}
                      onChange={(e) => setEditStatusName(e.target.value)}
                      style={{
                        flex: 1,
                        padding: '6px 8px',
                        borderRadius: '4px',
                        border: '1px solid var(--input-border)',
                        background: 'var(--input-bg)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem'
                      }}
                    />
                    <button
                      title="Confirm"
                      aria-label="Confirm"
                      onClick={() => handleSaveEditStatus(st.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: '#10b981',
                        display: 'flex'
                      }}
                    >
                      <Check size={16} />
                    </button>
                    <button
                      title="Cancel"
                      aria-label="Cancel"
                      onClick={() => setEditingStatusId(null)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-secondary)',
                        display: 'flex'
                      }}
                    >
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <>
                    <span
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        background: st.color,
                        flexShrink: 0,
                        border: '2px solid rgba(255,255,255,0.15)'
                      }}
                    />
                    <span style={{ flex: 1, fontSize: '0.9rem' }}>{st.name}</span>
                    <button
                      title="Edit"
                      aria-label="Edit"
                      onClick={() => {
                        setEditingStatusId(st.id)
                        setEditStatusName(st.name)
                        setEditStatusColor(st.color)
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-secondary)',
                        display: 'flex'
                      }}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      title="Delete"
                      aria-label="Delete"
                      onClick={() => handleDeleteStatus(st.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--danger)',
                        display: 'flex'
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>

          {/* Add new status */}
          <form
            onSubmit={handleAddStatus}
            style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
          >
            <input
              type="color"
              value={newStatusColor}
              onChange={(e) => setNewStatusColor(e.target.value)}
              style={{
                width: '36px',
                height: '32px',
                padding: '2px',
                borderRadius: '4px',
                border: '1px solid var(--input-border)',
                cursor: 'pointer',
                flexShrink: 0
              }}
            />
            <input
              type="text"
              value={newStatusName}
              onChange={(e) => setNewStatusName(e.target.value)}
              placeholder="Status name (e.g. Quote Sent)"
              style={{
                flex: 1,
                padding: '6px 8px',
                borderRadius: '4px',
                border: '1px solid var(--input-border)',
                background: 'var(--input-bg)',
                color: 'var(--text-primary)',
                fontSize: '0.85rem'
              }}
            />
            <button
              type="submit"
              className="btn-primary"
              style={{
                padding: '6px 14px',
                fontSize: '0.85rem',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <Plus size={14} /> Add
            </button>
          </form>
        </div>
      )}

      {/* Policy Type Filter Chips */}
      {policyTypes.length > 0 && (
        <div
          style={{
            display: 'flex',
            gap: '6px',
            marginBottom: '10px',
            flexWrap: 'wrap',
            alignItems: 'center'
          }}
        >
          <Filter size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          <button
            onClick={() => setPolicyTypeFilter('all')}
            className={policyTypeFilter === 'all' ? 'chip active' : 'chip'}
          >
            All
          </button>
          {policyTypes.map((pt) => (
            <button
              key={pt.id}
              onClick={() => setPolicyTypeFilter(pt.id)}
              className={policyTypeFilter === pt.id ? 'chip active' : 'chip'}
            >
              {pt.name}
            </button>
          ))}
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginLeft: '8px' }}>
            {sortedRenewals.length} of {renewals.length} renewals |{' '}
            {new Set(sortedRenewals.map((r) => r.vesselId)).size} vessels
          </span>
        </div>
      )}

      {/* Results Table */}
      {loading ? (
        <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>
      ) : renewals.length === 0 ? (
        <div
          style={{
            padding: '64px',
            textAlign: 'center',
            background: 'var(--bg-card)',
            borderRadius: '12px',
            border: 'var(--glass-border)'
          }}
        >
          <Calendar
            size={48}
            color="var(--text-secondary)"
            style={{ marginBottom: '16px', opacity: 0.3 }}
          />
          <div
            style={{
              fontSize: '1.1rem',
              fontWeight: '600',
              color: 'var(--text-primary)',
              marginBottom: '8px'
            }}
          >
            No renewals in {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
          </div>
          <p style={{ color: 'var(--text-secondary)' }}>
            No active policies have an end date in this month.
          </p>
        </div>
      ) : (
        <TableWrap>
          <table className="data-table" style={{ tableLayout: 'fixed' }}>
            <caption className="sr-only">
              Policy renewals for {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
            </caption>
            <thead>
              <tr>
                {rnVisSet.has('vessel') && (
                  <th
                    scope="col"
                    style={{ ...thBase, width: colWidths[0], cursor: 'pointer' }}
                    onClick={() => handleSort('vesselName')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Vessel {renderSortIcon('vesselName')}
                    </span>
                    {renderResizeHandle(0)}
                  </th>
                )}
                {rnVisSet.has('customer') && (
                  <th
                    scope="col"
                    data-drop="5"
                    data-label="Customer"
                    style={{ ...thBase, width: colWidths[1], cursor: 'pointer' }}
                    onClick={() => handleSort('customerName')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Customer {renderSortIcon('customerName')}
                    </span>
                    {renderResizeHandle(1)}
                  </th>
                )}
                {rnVisSet.has('policyType') && (
                  <th
                    scope="col"
                    data-drop="1"
                    data-label="Policy type"
                    style={{ ...thBase, width: colWidths[2], cursor: 'pointer' }}
                    onClick={() => handleSort('policyTypeName')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Policy Type {renderSortIcon('policyTypeName')}
                    </span>
                    {renderResizeHandle(2)}
                  </th>
                )}
                {rnVisSet.has('policyNo') && (
                  <th
                    scope="col"
                    data-drop="2"
                    data-label="Policy number"
                    style={{ ...thBase, width: colWidths[3], cursor: 'pointer' }}
                    onClick={() => handleSort('policyNumber')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Policy No. {renderSortIcon('policyNumber')}
                    </span>
                    {renderResizeHandle(3)}
                  </th>
                )}
                {rnVisSet.has('endDate') && (
                  <th
                    scope="col"
                    style={{ ...thBase, width: colWidths[4], cursor: 'pointer' }}
                    onClick={() => handleSort('endDate')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      End Date {renderSortIcon('endDate')}
                    </span>
                    {renderResizeHandle(4)}
                  </th>
                )}
                {rnVisSet.has('premium') && (
                  <th
                    scope="col"
                    style={{ ...thBase, width: colWidths[5], cursor: 'pointer' }}
                    onClick={() => handleSort('premium')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Premium {renderSortIcon('premium')}
                    </span>
                    {renderResizeHandle(5)}
                  </th>
                )}
                {rnVisSet.has('days') && (
                  <th
                    scope="col"
                    data-drop="3"
                    data-label="Days"
                    style={{
                      ...thBase,
                      width: colWidths[6],
                      cursor: 'pointer',
                      textAlign: 'right'
                    }}
                    onClick={() => handleSort('daysUntil')}
                  >
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        justifyContent: 'flex-end'
                      }}
                    >
                      Days {renderSortIcon('daysUntil')}
                    </span>
                    {renderResizeHandle(6)}
                  </th>
                )}
                {rnVisSet.has('status') && (
                  <th
                    scope="col"
                    style={{ ...thBase, width: colWidths[7], cursor: 'pointer' }}
                    onClick={() => handleSort('renewalStatusName')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Status {renderSortIcon('renewalStatusName')}
                    </span>
                    {renderResizeHandle(7)}
                  </th>
                )}
                {rnVisSet.has('quotSent') && (
                  <th
                    scope="col"
                    data-drop="4"
                    data-label="Quotation sent"
                    style={{ ...thBase, width: colWidths[8], cursor: 'pointer' }}
                    onClick={() => handleSort('quotationSentDate')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      Quot. Sent {renderSortIcon('quotationSentDate')}
                    </span>
                    {renderResizeHandle(8)}
                  </th>
                )}
                <th
                  scope="col"
                  style={{ ...thBase, width: colWidths[9], cursor: 'default', textAlign: 'center' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    {rnVisSet.has('actions') && 'Actions'}
                    <ColumnSelector
                      pageKey="renewals"
                      allColumns={RENEWAL_COLUMNS}
                      visibleColumns={rnVisibleCols}
                      onChange={setRnVisibleCols}
                    />
                  </div>
                  {renderResizeHandle(9)}
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedRenewals.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="muted"
                    style={{ padding: '52px 20px', textAlign: 'center' }}
                  >
                    <Calendar
                      size={28}
                      style={{ display: 'block', margin: '0 auto 10px', opacity: 0.25 }}
                    />
                    No policies expiring in {periodLabel}
                  </td>
                </tr>
              ) : multiMonthView ? (
                // Group by month label, then optionally by fleet within each month
                (() => {
                  const monthOrder: string[] = []
                  const byMonth = new Map<string, RenewalRow[]>()
                  for (const r of sortedRenewals) {
                    const lbl = r._monthLabel || ''
                    if (!byMonth.has(lbl)) {
                      byMonth.set(lbl, [])
                      monthOrder.push(lbl)
                    }
                    byMonth.get(lbl)!.push(r)
                  }
                  return monthOrder.map((lbl) => {
                    const monthRows = byMonth.get(lbl)!
                    const fleetGroups = groupByFleet
                      ? (() => {
                          const map = new Map<string, RenewalRow[]>()
                          for (const r of monthRows) {
                            const k = r.fleetName || '— Unassigned —'
                            if (!map.has(k)) map.set(k, [])
                            map.get(k)!.push(r)
                          }
                          return Array.from(map.entries()).sort((a, b) => {
                            if (a[0] === '— Unassigned —') return 1
                            if (b[0] === '— Unassigned —') return -1
                            return a[0].localeCompare(b[0])
                          })
                        })()
                      : null
                    return (
                      <React.Fragment key={lbl}>
                        <tr>
                          <td
                            colSpan={10}
                            style={{
                              padding: '10px 16px',
                              borderBottom: '1px solid var(--table-border)',
                              borderTop: '2px solid var(--accent-primary)',
                              fontWeight: '800',
                              fontSize: '0.85rem',
                              color: 'var(--text-primary)',
                              position: 'sticky' as const,
                              top: 'calc(var(--sticky-top, 0px) + 40px)',
                              zIndex: 1,
                              background: 'var(--bg-sticky-header)',
                              letterSpacing: '0.02em'
                            }}
                          >
                            {lbl}
                            <span
                              style={{
                                marginLeft: '10px',
                                fontWeight: 400,
                                color: 'var(--text-secondary)',
                                fontSize: '0.78rem'
                              }}
                            >
                              {monthRows.length} {monthRows.length === 1 ? 'policy' : 'policies'}
                            </span>
                          </td>
                        </tr>
                        {fleetGroups
                          ? fleetGroups.map(([fleetName, rows]) => (
                              <React.Fragment key={fleetName}>
                                <tr>
                                  <td
                                    colSpan={10}
                                    style={{
                                      padding: '6px 16px 6px 28px',
                                      borderBottom: '1px solid var(--table-border)',
                                      fontWeight: '700',
                                      fontSize: '0.75rem',
                                      color: 'var(--accent-primary)',
                                      textTransform: 'uppercase' as const,
                                      letterSpacing: '0.5px',
                                      background: 'var(--table-header-bg)'
                                    }}
                                  >
                                    {fleetName}{' '}
                                    <span
                                      style={{
                                        fontWeight: 400,
                                        color: 'var(--text-secondary)',
                                        textTransform: 'none',
                                        letterSpacing: 0
                                      }}
                                    >
                                      ({rows.length})
                                    </span>
                                  </td>
                                </tr>
                                {rows.map((r, idx: number) => renderRenewalRow(r, idx))}
                              </React.Fragment>
                            ))
                          : monthRows.map((r, idx: number) => renderRenewalRow(r, idx))}
                      </React.Fragment>
                    )
                  })
                })()
              ) : groupedRenewals ? (
                groupedRenewals.map(([fleetName, rows]) => (
                  <React.Fragment key={fleetName}>
                    <tr>
                      <td
                        colSpan={10}
                        style={{
                          padding: '8px 16px',
                          borderBottom: '1px solid var(--table-border)',
                          borderTop: '2px solid var(--table-border)',
                          fontWeight: '700',
                          fontSize: '0.8rem',
                          color: 'var(--accent-primary)',
                          textTransform: 'uppercase' as const,
                          letterSpacing: '0.5px',
                          position: 'sticky' as const,
                          top: 'calc(var(--sticky-top, 0px) + 40px)',
                          zIndex: 1,
                          background: 'var(--bg-sticky-header)'
                        }}
                      >
                        {fleetName}{' '}
                        <span
                          style={{
                            fontWeight: 400,
                            color: 'var(--text-secondary)',
                            textTransform: 'none',
                            letterSpacing: 0
                          }}
                        >
                          ({rows.length} {rows.length === 1 ? 'policy' : 'policies'})
                        </span>
                      </td>
                    </tr>
                    {rows.map((r, idx: number) => renderRenewalRow(r, idx))}
                  </React.Fragment>
                ))
              ) : (
                sortedRenewals.map((r, idx: number) => renderRenewalRow(r, idx))
              )}
            </tbody>
          </table>

          {/* Footer summary */}
          {sortedRenewals.length > 0 && (
            <div
              style={{
                padding: '12px 16px',
                borderTop: '1px solid var(--table-border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)'
              }}
            >
              <span>
                Showing {sortedRenewals.length} of {renewals.length} renewal
                {renewals.length !== 1 ? 's' : ''}
              </span>
              <span>
                Total Premium:{' '}
                <strong
                  style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}
                >
                  $
                  {Math.round(
                    sortedRenewals.reduce((s: number, r) => s + (Number(r.premium) || 0), 0)
                  ).toLocaleString()}
                </strong>
              </span>
            </div>
          )}
        </TableWrap>
      )}

      {renewRow && (
        <RenewDialog
          vesselId={renewRow.vesselId}
          policyTypeId={renewRow.policyTypeId}
          coverName={renewRow.policyTypeName || undefined}
          onClose={() => setRenewRow(null)}
          onOpenQuotation={(id) => onCreateRenewalQuotation?.(id)}
        />
      )}

      {/* Renewal Notes modal */}
      {notesModal && (
        <Modal
          title="Renewal Notes"
          icon={<MessageSquare size={18} />}
          onClose={() => setNotesModal(null)}
          width={520}
          guard
        >
          <div style={{ display: 'flex', flexDirection: 'column', maxHeight: '64vh' }}>
            <div style={{ marginBottom: '16px', flexShrink: 0 }}>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {notesModal.vesselName} — {notesModal.policyType}
                {notesModal.policyNumber && (
                  <span style={{ fontFamily: 'monospace', marginLeft: '6px', opacity: 0.7 }}>
                    #{notesModal.policyNumber}
                  </span>
                )}
              </p>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                  opacity: 0.7
                }}
              >
                Notes are linked to this policy number and will not carry over on renewal.
              </p>
            </div>

            {/* New note input */}
            {canNotes && (
              <div style={{ flexShrink: 0, marginBottom: '16px' }}>
                <textarea
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleAddNote()
                  }}
                  rows={3}
                  placeholder="Add a note about this renewal... (Ctrl+Enter to submit)"
                  style={{
                    width: '100%',
                    resize: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                  <button
                    onClick={handleAddNote}
                    disabled={notesSaving || !newNoteText.trim()}
                    title={!newNoteText.trim() ? 'Type the note first' : undefined}
                    className="btn-primary"
                    style={{ padding: '6px 16px', fontSize: '0.85rem' }}
                  >
                    {notesSaving ? 'Saving...' : 'Add Note'}
                  </button>
                </div>
              </div>
            )}

            {/* Notes thread */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              {notesLoading ? (
                <p
                  style={{
                    color: 'var(--text-secondary)',
                    fontSize: '0.85rem',
                    textAlign: 'center',
                    padding: '16px'
                  }}
                >
                  Loading...
                </p>
              ) : renewalNotes.length === 0 ? (
                <p
                  style={{
                    color: 'var(--text-secondary)',
                    fontSize: '0.85rem',
                    textAlign: 'center',
                    padding: '16px',
                    fontStyle: 'italic'
                  }}
                >
                  No notes yet for this policy number.
                </p>
              ) : (
                renewalNotes.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      background: 'var(--table-header-bg)',
                      borderRadius: '10px',
                      padding: '12px 14px',
                      borderLeft: '3px solid var(--accent-primary)'
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '6px'
                      }}
                    >
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '50%',
                          background: 'var(--accent-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.7rem',
                          fontWeight: '700',
                          color: '#fff',
                          flexShrink: 0
                        }}
                      >
                        {(n.createdByUsername || '?').charAt(0).toUpperCase()}
                      </div>
                      <span
                        style={{
                          fontWeight: '600',
                          fontSize: '0.85rem',
                          color: 'var(--text-primary)'
                        }}
                      >
                        {n.createdByUsername || 'Unknown'}
                      </span>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--text-secondary)',
                          marginLeft: 'auto'
                        }}
                      >
                        {formatDateTime(n.createdAt)}
                      </span>
                      {n.createdByUserId === user?.id && (
                        <button
                          onClick={() => handleDeleteNote(n.id)}
                          title="Delete note"
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--danger)',
                            display: 'flex',
                            padding: '2px',
                            borderRadius: '4px',
                            flexShrink: 0
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.88rem',
                        color: 'var(--text-primary)',
                        whiteSpace: 'pre-wrap',
                        lineHeight: '1.5'
                      }}
                    >
                      {n.note}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
