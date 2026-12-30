import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react'
import {
  Combobox,
  DateInput,
  DragHandle,
  EmptyState,
  Field as FormField,
  Modal,
  MultiSelect,
  SegmentedControl,
  Spinner,
  TableWrap,
  moveInArray,
  useDragSort
} from './ui'
import { confirmDialog } from './DialogHost'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { asArray, ok } from '../utils/ipc'
import { SaveCancelledError } from '../utils/saveFile'
import type {
  FilterOp,
  ReportColumn,
  ReportData,
  ReportFilter,
  ReportSpec,
  ReportSubject
} from '../../../shared/reportData'
import type { SavedReport } from '../../../shared/types'
import {
  buildSubjects,
  doubledPolicies,
  policiesWithoutClient,
  type Field,
  type SubjectDef
} from '../reports/fields'
import {
  canGroup,
  cellText,
  filterText,
  isReady,
  linesOf,
  opLabel,
  opsOf,
  run,
  scopeText,
  totalText,
  valuesOf,
  type Total
} from '../reports/engine'
import { PRESETS, SUBJECT_LABEL, openSaved, startReport } from '../reports/presets'
import { exportExcel, exportPdf, type ReportPrint } from '../reports/export'

const SUBJECTS: ReportSubject[] = ['vessels', 'companies', 'fleets', 'policies']
const PAGE = 100

interface OpenReport {
  /** 'p:brokers' = ready-made, 's:<id>' = saved, '' = new */
  key: string
  title: string
}

/** The report being built survives leaving the page, until the app is closed */
let draft: { spec: ReportSpec; open: OpenReport } | null = null

export default function ReportBuilder({
  preset,
  onOtherLists
}: {
  /** A ready-made report asked for from outside; nonce makes the same one open again */
  preset?: { id: string; nonce: number }
  onOtherLists: () => void
}): React.JSX.Element {
  const { user, hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()

  const [data, setData] = useState<ReportData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saved, setSaved] = useState<SavedReport[]>([])
  const [savedReload, setSavedReload] = useState(0)

  const [spec, setSpecState] = useState<ReportSpec>(() => draft?.spec ?? startReport('vessels'))
  const [open, setOpenState] = useState<OpenReport>(() => draft?.open ?? { key: '', title: '' })
  const [limit, setLimit] = useState(PAGE)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    draft = { spec, open }
  }, [spec, open])

  const change = (part: Partial<ReportSpec>): void => setSpecState((s) => ({ ...s, ...part }))
  const show = useCallback((next: ReportSpec, as: OpenReport, message = ''): void => {
    setSpecState(next)
    setOpenState(as)
    setNote(message)
    setLimit(PAGE)
  }, [])

  // A ready-made report asked for from outside (adjusted during render, React docs pattern)
  const [seen, setSeen] = useState(0)
  if (preset && preset.nonce !== seen) {
    setSeen(preset.nonce)
    const p = PRESETS.find((x) => x.id === preset.id)
    if (p) show(p.make(), { key: `p:${p.id}`, title: p.label })
  }

  useEffect(() => {
    let alive = true
    window.api
      .reportBuilderData()
      .then((d) => {
        if (!alive) return
        setData(ok(d) as ReportData)
        setLoadError('')
      })
      .catch((e: unknown) => {
        if (alive)
          setLoadError((e instanceof Error && e.message) || 'The records could not be read')
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [reload])

  useEffect(() => {
    let alive = true
    window.api
      .reportBuilderGetSaved()
      .then((r) => alive && setSaved(asArray<SavedReport>(r)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [savedReload])

  const { policies: policyScope, vessels: vesselScope } = spec
  const subjects = useMemo(
    () => (data ? buildSubjects(data, { policies: policyScope, vessels: vesselScope }) : null),
    [data, policyScope, vesselScope]
  )
  const def = subjects?.[spec.subject]
  const result = useMemo(() => (def && data ? run(def, spec, data.today) : null), [def, spec, data])
  // Only the ones this report adds up twice: another fleet's do not matter here
  const doubled = useMemo(() => {
    if (!def || !data?.can.policies || policyScope !== 'force') return []
    const all = doubledPolicies(data, policyScope)
    if (!all.length) return []
    const counted = new Set<string>()
    for (const g of run(def, { ...spec, totalsOnly: false }, data.today).groups)
      for (const r of g.rows) {
        counted.add(r.id)
        for (const cell of r.cells) for (const i of cell) counted.add(i.k)
      }
    return all.filter((d) => d.ids.filter((id) => counted.has(id)).length > 1)
  }, [data, def, policyScope, spec])
  // Their premium is in no company's figures: said on the screen, a total cannot show it
  const clientless = useMemo(
    () =>
      data?.can.policies && spec.subject === 'companies'
        ? policiesWithoutClient(data, policyScope)
        : [],
    [data, policyScope, spec.subject]
  )
  const years = useMemo(
    () =>
      [...new Set((data?.policies || []).map((p) => p.start?.slice(0, 4)).filter(Boolean))].sort(
        (a, b) => b!.localeCompare(a!)
      ) as string[],
    [data]
  )

  const openable = useMemo(() => saved.filter((r) => openSaved(r)), [saved])
  const savedOpen = open.key.startsWith('s:')
    ? saved.find((r) => r.id === open.key.slice(2))
    : undefined
  const mayChange =
    !!savedOpen && (savedOpen.createdBy === user?.id || hasPermission('admin:settings'))

  const pick = (key: string): void => {
    if (key.startsWith('p:')) {
      const p = PRESETS.find((x) => x.id === key.slice(2))
      if (p) show(p.make(), { key, title: p.label })
      return
    }
    const r = saved.find((x) => x.id === key.slice(2))
    const o = r && openSaved(r)
    if (r && o)
      show(
        o.spec,
        { key, title: r.name },
        o.lost
          ? 'This report was made with the older builder: please choose its filters again.'
          : ''
      )
  }

  const removeSaved = async (): Promise<void> => {
    if (!savedOpen || !(await confirmDialog(`Delete the saved report "${savedOpen.name}"?`))) return
    try {
      await window.api.reportBuilderDelete(savedOpen.id)
      showSuccess('Report deleted')
      setOpenState({ key: '', title: '' })
      setSavedReload((n) => n + 1)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The report could not be deleted')
    }
  }

  const missing = def
    ? [...spec.columns.map((c) => c.f), ...spec.filters.map((q) => q.f)].filter(
        (f) => !def.fields.has(f)
      ).length
    : 0

  const print = async (to: (p: ReportPrint) => Promise<string>): Promise<void> => {
    if (!result || !def || !data) return
    const usesPolicies = spec.subject === 'policies' || data.can.policies
    const about = [
      ...spec.filters.flatMap((q) => {
        const f = def.fields.get(q.f)
        return f && isReady(f, q) ? [filterText(f, q)] : []
      }),
      ...(spec.picks?.length ? [`${result.count} chosen`] : []),
      ...(usesPolicies && showsPolicies(def, spec) ? [`Counting ${scopeText(spec.policies)}`] : [])
    ]
    setExporting(true)
    try {
      await to({
        title: open.title || `List of ${SUBJECT_LABEL[spec.subject].toLowerCase()}`,
        about: about.length ? [about.join('; ')] : [],
        result
      })
      showSuccess('Report saved')
    } catch (e) {
      if (!(e instanceof SaveCancelledError))
        showError((e instanceof Error && e.message) || 'The report could not be saved')
    } finally {
      setExporting(false)
    }
  }

  if (!data || !subjects)
    return loadError ? (
      <EmptyState
        title="The records could not be read"
        text={loadError}
        action={
          <button className="btn-secondary" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        }
      />
    ) : (
      <Spinner label="Reading the records..." />
    )

  const subjectTabs = SUBJECTS.filter((s) => subjects[s]).map((s) => ({
    key: s,
    label: SUBJECT_LABEL[s]
  }))
  const nothing = !result?.columns.length
  const mayExport = hasPermission('reports:export')

  return (
    <div className="rb">
      <div className="rb-top">
        <select
          value={open.key}
          onChange={(e) => pick(e.target.value)}
          aria-label="Open a report"
          className="rb-open"
        >
          <option value="" disabled>
            Open a report...
          </option>
          {openable.length > 0 && (
            <optgroup label="Saved">
              {openable.map((r) => (
                <option key={r.id} value={`s:${r.id}`}>
                  {r.name}
                  {r.createdBy !== user?.id ? ' (shared)' : ''}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Ready-made">
            {PRESETS.map((p) => (
              <option key={p.id} value={`p:${p.id}`}>
                {p.label}
              </option>
            ))}
          </optgroup>
        </select>
        {mayChange && (
          <button
            className="btn-ghost btn-icon"
            onClick={() => void removeSaved()}
            title="Delete this saved report"
            aria-label="Delete this saved report"
          >
            <Trash2 size={15} />
          </button>
        )}
        <button
          className="btn-ghost btn-icon"
          onClick={() => {
            setLoading(true)
            setReload((n) => n + 1)
          }}
          disabled={loading}
          title="Read the records again"
          aria-label="Read the records again"
        >
          <RefreshCw size={15} />
        </button>
        <div className="rb-actions">
          <button
            className="btn-secondary"
            onClick={() => setSaving(true)}
            disabled={nothing}
            title={nothing ? 'Choose at least one column first' : undefined}
          >
            <Save size={15} /> Save
          </button>
          {mayExport && (
            <>
              <button
                className="btn-secondary"
                onClick={() => void print(exportExcel)}
                disabled={nothing || exporting}
                title={nothing ? 'Choose at least one column first' : undefined}
              >
                <FileSpreadsheet size={15} /> Excel
              </button>
              <button
                className="btn-primary"
                onClick={() => void print(exportPdf)}
                disabled={nothing || exporting}
                title={nothing ? 'Choose at least one column first' : undefined}
              >
                <FileText size={15} /> PDF
              </button>
            </>
          )}
        </div>
      </div>

      <div className="rb-subject">
        <span className="rb-label">A list of</span>
        <SegmentedControl
          items={subjectTabs}
          value={spec.subject}
          onChange={(s) => show(startReport(s), { key: '', title: '' })}
        />
        <button type="button" className="btn-ghost btn-sm" onClick={onOtherLists}>
          Quotations, surveys, documents...
        </button>
      </div>

      {note && <p className="rb-note">{note}</p>}
      {missing > 0 && (
        <p className="rb-note">
          {missing === 1 ? 'One part' : `${missing} parts`} of this report cannot be shown: you may
          not have access to it, or it no longer exists.
        </p>
      )}

      {!def || !result ? (
        <EmptyState
          title="You do not have access to this list"
          text="Choose another one above, or ask an administrator."
        />
      ) : (
        <div className="rb-body">
          <FieldPanel
            key={spec.subject}
            def={def}
            columns={spec.columns}
            onToggle={(id) =>
              setSpecState((s) => ({
                ...s,
                columns: s.columns.some((c) => c.f === id)
                  ? s.columns.filter((c) => c.f !== id)
                  : [...s.columns, { f: id }]
              }))
            }
          />
          <div className="rb-main">
            <div className="rb-setup">
              <ColumnRow
                def={def}
                columns={spec.columns}
                onChange={(columns) => change({ columns })}
              />
              <div className="rb-row">
                <span className="rb-label">Which ones</span>
                <MultiSelect
                  options={
                    spec.picks?.length
                      ? [
                          ...def.rows,
                          ...def.allRows.filter(
                            (r) => spec.picks?.includes(r.id) && !def.rows.includes(r)
                          )
                        ]
                      : def.rows
                  }
                  getKey={(r) => r.id}
                  getLabel={def.name}
                  getDetail={def.detail}
                  selected={spec.picks || []}
                  onChange={(picks) => change({ picks })}
                  placeholder={`All ${SUBJECT_LABEL[spec.subject].toLowerCase()}`}
                  summary={(t) => `${t.length} chosen`}
                  aria-label={`Choose ${SUBJECT_LABEL[spec.subject].toLowerCase()}`}
                  allNone
                  listMinWidth={320}
                  style={{ width: 170 }}
                />
                {spec.subject !== 'policies' && (
                  <select
                    value={spec.vessels}
                    onChange={(e) => change({ vessels: e.target.value as 'active' | 'all' })}
                    aria-label="Which vessels count"
                  >
                    <option value="active">Active vessels</option>
                    <option value="all">All vessels</option>
                  </select>
                )}
                {data.can.policies && (
                  <select
                    value={spec.policies}
                    onChange={(e) => change({ policies: e.target.value })}
                    aria-label="Which policies count"
                    title="Which policies are listed and added up"
                  >
                    <option value="force">Policies in force today</option>
                    <option value="active">Policies marked active</option>
                    {years.map((y) => (
                      <option key={y} value={`y:${y}`}>
                        Policies started in {y}
                      </option>
                    ))}
                    <option value="all">Every policy</option>
                  </select>
                )}
                {spec.filters.map((q, i) => {
                  const f = def.fields.get(q.f)
                  return (
                    f && (
                      <FilterChip
                        key={`${i}-${q.f}`}
                        def={def}
                        field={f}
                        filter={q}
                        onChange={(next) =>
                          change({ filters: spec.filters.map((x, n) => (n === i ? next : x)) })
                        }
                        onRemove={() => change({ filters: spec.filters.filter((_, n) => n !== i) })}
                      />
                    )
                  )
                })}
                <Combobox<Field>
                  options={[...def.fields.values()]}
                  getKey={(f) => f.id}
                  getLabel={(f) => f.label}
                  getDetail={(f) => f.group}
                  maxResults={200}
                  clearOnSelect
                  onSelect={(f) =>
                    change({ filters: [...spec.filters, { f: f.id, op: opsOf(f)[0] }] })
                  }
                  placeholder="+ Add a filter"
                  aria-label="Add a filter"
                  listMinWidth={340}
                  style={{ width: 150 }}
                />
              </div>
              <div className="rb-row">
                <span className="rb-label">Group by</span>
                <select
                  value={spec.group || ''}
                  onChange={(e) => change({ group: e.target.value || null })}
                  aria-label="Group by"
                >
                  <option value="">No groups</option>
                  {groupsOf(def, canGroup).map(([g, fields]) => (
                    <optgroup key={g} label={g}>
                      {fields
                        .filter((f) => f.id !== def.nameField)
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                            {f.type === 'date' ? ' (by month)' : ''}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                {spec.group && (
                  <label className="rb-check">
                    <input
                      type="checkbox"
                      checked={!!spec.totalsOnly}
                      onChange={(e) => change({ totalsOnly: e.target.checked })}
                    />
                    Only the totals
                  </label>
                )}
                <span className="rb-hint">
                  {result.totalLabel === 'Total'
                    ? `${result.count} groups`
                    : result.counted(result.count)}
                  . Click a column title to sort.
                </span>
              </div>
            </div>
            {doubled.length > 0 && (
              <p
                className="rb-note"
                title={doubled.map((d) => `${d.vessel} (${d.cover})`).join(', ')}
              >
                {doubled.length === 1 ? 'One vessel has' : `${doubled.length} vessels have`} two
                policies of the same cover in force today, both are counted:{' '}
                {doubled
                  .slice(0, 5)
                  .map((d) => `${d.vessel} (${d.cover})`)
                  .join(', ')}
                {doubled.length > 5 ? '...' : ''}
              </p>
            )}
            {clientless.length > 0 && spec.columns.some((c) => c.f.startsWith('b-')) && (
              <p className="rb-note" title={clientless.join(', ')}>
                {clientless.length === 1 ? 'One policy has' : `${clientless.length} policies have`}{' '}
                no broker or client on record, so no company below includes{' '}
                {clientless.length === 1 ? 'it' : 'them'}: {clientless.slice(0, 5).join(', ')}
                {clientless.length > 5 ? '...' : ''}
              </p>
            )}
            {nothing ? (
              <EmptyState title="No columns yet" text="Click the fields you want on the left." />
            ) : (
              <ResultTable
                result={result}
                spec={spec}
                limit={limit}
                onMore={() => setLimit((n) => n + 5 * PAGE)}
                onSort={(f) =>
                  change({
                    sort: { f, dir: spec.sort?.f === f ? ((-spec.sort.dir || 1) as 1 | -1) : 1 }
                  })
                }
              />
            )}
          </div>
        </div>
      )}

      {saving && (
        <SaveReport
          spec={spec}
          current={mayChange ? savedOpen : undefined}
          suggested={open.title}
          onClose={() => setSaving(false)}
          onSaved={(id, name) => {
            setSaving(false)
            setNote('')
            setOpenState({ key: `s:${id}`, title: name })
            setSavedReload((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}

/** Does the report show, filter on or list anything that depends on which policies count? */
function showsPolicies(def: SubjectDef, spec: ReportSpec): boolean {
  if (def.subject === 'policies') return true
  const ids = [...spec.columns.map((c) => c.f), ...spec.filters.map((q) => q.f), spec.group || '']
  return ids.some((id) => {
    const link = def.fields.get(id)?.link || ''
    return /^(p-|c-)/.test(id) || /policies$/.test(link) || (id.startsWith('b-') && !!link)
      ? true
      : def.fields.get(id)?.sum === true && def.fields.get(id)?.type === 'money'
  })
}

function groupsOf(def: SubjectDef, keep: (f: Field) => boolean): [string, Field[]][] {
  const m = new Map<string, Field[]>()
  for (const f of def.fields.values()) if (keep(f)) m.set(f.group, [...(m.get(f.group) || []), f])
  return [...m]
}

// ── Fields to add ──

function FieldPanel({
  def,
  columns,
  onToggle
}: {
  def: SubjectDef
  columns: ReportColumn[]
  onToggle: (id: string) => void
}): React.JSX.Element {
  const [find, setFind] = useState('')
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const groups = groupsOf(def, (f) => {
    const hay = `${f.label} ${f.group}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  const [opened, setOpened] = useState<Set<string>>(
    () => new Set([groups[0]?.[0], ...columns.map((c) => def.fields.get(c.f)?.group || '')])
  )
  const on = new Set(columns.map((c) => c.f))
  return (
    <aside className="rb-fields">
      <h3>Add columns</h3>
      <input
        type="text"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Search fields"
        aria-label="Search fields"
      />
      <div className="rb-field-list">
        {groups.length === 0 && <p className="rb-hint">No field with that name.</p>}
        {groups.map(([group, fields]) => {
          const isOpen = words.length > 0 || opened.has(group)
          const used = fields.filter((f) => on.has(f.id)).length
          return (
            <div key={group}>
              <button
                type="button"
                className="rb-group"
                aria-expanded={isOpen}
                onClick={() =>
                  setOpened((o) => {
                    const n = new Set(o)
                    if (!n.delete(group)) n.add(group)
                    return n
                  })
                }
              >
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>{group}</span>
                {used > 0 && <span className="multi-select-count">{used}</span>}
              </button>
              {isOpen &&
                fields.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`rb-field${on.has(f.id) ? ' on' : ''}`}
                    aria-pressed={on.has(f.id)}
                    onClick={() => onToggle(f.id)}
                  >
                    <span>{f.label}</span>
                    {on.has(f.id) ? <X size={13} /> : <Plus size={13} />}
                  </button>
                ))}
            </div>
          )
        })}
      </div>
    </aside>
  )
}

// ── Columns: order, name, how lists are shown ──

function ColumnRow({
  def,
  columns,
  onChange
}: {
  def: SubjectDef
  columns: ReportColumn[]
  onChange: (c: ReportColumn[]) => void
}): React.JSX.Element {
  const [renaming, setRenaming] = useState<number | null>(null)
  const sort = useDragSort(
    columns.length,
    (from, to) => {
      setRenaming(null)
      onChange(moveInArray(columns, from, to))
    },
    { horizontal: true }
  )
  const set = (i: number, part: Partial<ReportColumn>): void =>
    onChange(columns.map((c, n) => (n === i ? { ...c, ...part } : c)))
  return (
    <div className="rb-row">
      <span className="rb-label">Columns</span>
      {columns.length === 0 && <span className="rb-hint">None yet</span>}
      {columns.map((c, i) => {
        const f = def.fields.get(c.f)
        if (!f) return null
        const label = c.label || f.label
        const row = sort.rowProps(i)
        return (
          <span key={c.f} {...row} className={`rb-chip ${row.className}`}>
            <DragHandle {...sort.handleProps(i, `Move ${label}`)} />
            {renaming === i ? (
              <input
                autoFocus
                defaultValue={label}
                aria-label={`New name for ${f.label}`}
                maxLength={60}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') setRenaming(null)
                }}
                onBlur={(e) => {
                  const t = e.target.value.trim()
                  set(i, { label: t && t !== f.label ? t : undefined })
                  setRenaming(null)
                }}
              />
            ) : (
              <button
                type="button"
                className="rb-name"
                title={`${f.group}. Click to rename`}
                onClick={() => setRenaming(i)}
              >
                {label}
              </button>
            )}
            {f.link && !f.sum && (
              <select
                value={c.mode || 'list'}
                onChange={(e) => set(i, { mode: e.target.value as ReportColumn['mode'] })}
                aria-label={`How to show ${label}`}
              >
                <option value="list">in one cell</option>
                <option value="lines">one line each</option>
                <option value="count">how many</option>
              </select>
            )}
            <button
              type="button"
              className="rb-x"
              aria-label={`Remove ${label}`}
              onClick={() => onChange(columns.filter((_, n) => n !== i))}
            >
              <X size={13} />
            </button>
          </span>
        )
      })}
    </div>
  )
}

// ── One filter ──

function FilterChip({
  def,
  field,
  filter,
  onChange,
  onRemove
}: {
  def: SubjectDef
  field: Field
  filter: ReportFilter
  onChange: (q: ReportFilter) => void
  onRemove: () => void
}): React.JSX.Element {
  const { op } = filter
  const isIn = op === 'in' || op === 'nin'
  const values = useMemo(() => (isIn ? valuesOf(def, field) : []), [def, field, isIn])
  // A chosen value nobody has any more stays visible, so it can be unticked
  const options = [...new Set([...values, ...(isIn ? filter.vs || [] : [])])]
  const date = field.type === 'date' && (op === 'gt' || op === 'lt' || op === 'between')
  const box = (key: 'v' | 'v2', label: string): React.JSX.Element =>
    date ? (
      <DateInput
        value={filter[key] || ''}
        onChange={(e) => onChange({ ...filter, [key]: e.target.value })}
        aria-label={`${field.label} ${label}`}
      />
    ) : (
      <input
        type="text"
        value={filter[key] || ''}
        onChange={(e) => onChange({ ...filter, [key]: e.target.value })}
        aria-label={`${field.label} ${label}`}
        className={op === 'has' || op === 'nhas' ? '' : 'rb-short'}
      />
    )
  return (
    <span className="rb-chip rb-filter">
      <span className="rb-name" title={field.group}>
        {field.label}
      </span>
      <select
        value={op}
        onChange={(e) => onChange({ f: filter.f, op: e.target.value as FilterOp })}
        aria-label={`Condition for ${field.label}`}
      >
        {opsOf(field).map((o) => (
          <option key={o} value={o}>
            {opLabel(field, o)}
          </option>
        ))}
      </select>
      {isIn && (
        <MultiSelect
          options={options}
          getKey={(v) => v}
          getLabel={(v) => v}
          selected={filter.vs || []}
          onChange={(vs) => onChange({ ...filter, vs })}
          placeholder="Choose..."
          aria-label={`Values of ${field.label}`}
          listMinWidth={260}
          style={{ width: 170 }}
        />
      )}
      {!isIn && op !== 'empty' && op !== 'filled' && box('v', op === 'between' ? 'from' : 'value')}
      {op === 'between' && (
        <>
          <span className="rb-hint">and</span>
          {box('v2', 'to')}
        </>
      )}
      <button
        type="button"
        className="rb-x"
        aria-label={`Remove the filter ${field.label}`}
        onClick={onRemove}
      >
        <X size={13} />
      </button>
    </span>
  )
}

// ── The list ──

function ResultTable({
  result,
  spec,
  limit,
  onMore,
  onSort
}: {
  result: ReturnType<typeof run>
  spec: ReportSpec
  limit: number
  onMore: () => void
  onSort: (field: string) => void
}): React.JSX.Element {
  const { columns, groups, grouped } = result
  const cls = (i: number): string | undefined => (columns[i].figure ? 'num' : undefined)
  const totalCells = (label: string, list: Total[]): React.JSX.Element[] =>
    columns.map((c, i) => (
      <td key={i} className={cls(i)}>
        {i === 0 && <div>{label}</div>}
        {totalText(c.field, list[i]).map((t) => (
          <div key={t}>{t}</div>
        ))}
      </td>
    ))
  const lines = result.counted

  const rows: React.JSX.Element[] = []
  let shown = 0
  groups.forEach((g, gi) => {
    if (shown >= limit) return
    if (grouped)
      rows.push(
        <tr key={`g${gi}`} className="rb-group-row">
          <td colSpan={columns.length}>
            {result.groupLabel}: {g.label}
          </td>
        </tr>
      )
    for (const r of g.rows) {
      if (shown >= limit) return
      shown++
      linesOf(columns, r).forEach((line, n, all) =>
        rows.push(
          <tr
            key={`${gi}-${r.id}-${n}`}
            className={`${n < all.length - 1 ? 'rb-open-line' : ''}${n ? ' rb-next-line' : ''}`}
          >
            {columns.map((c, i) => {
              const at = line[i]
              return (
                <td key={i} className={cls(i)}>
                  {at ? cellText(c, r.cells[i], at.line) : ''}
                </td>
              )
            })}
          </tr>
        )
      )
    }
    if (grouped)
      rows.push(
        <tr key={`t${gi}`} className="rb-total-row">
          {totalCells(lines(g.rows.length), g.totals)}
        </tr>
      )
  })
  const all = result.count

  return (
    <>
      <TableWrap pinEnd={false} className="rb-table">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((c, i) => {
                const by = spec.sort?.f === c.field.id ? spec.sort.dir : 0
                return (
                  <th
                    key={c.field.id}
                    className={cls(i)}
                    aria-sort={by === 1 ? 'ascending' : by === -1 ? 'descending' : undefined}
                  >
                    <button type="button" onClick={() => onSort(c.field.id)}>
                      {c.label}
                      {by === 1 ? ' ↑' : by === -1 ? ' ↓' : ''}
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows
            ) : (
              <tr>
                <td colSpan={columns.length} className="muted">
                  Nothing matches the filters.
                </td>
              </tr>
            )}
          </tbody>
          {result.count > 0 && (
            <tfoot>
              <tr>{totalCells(result.totalLabel, result.totals)}</tr>
            </tfoot>
          )}
        </table>
      </TableWrap>
      {shown < all && (
        <div className="rb-more">
          Showing {shown} of {all}. The totals, Excel and PDF hold all of them.
          <button type="button" className="btn-ghost btn-sm" onClick={onMore}>
            Show more
          </button>
        </div>
      )}
    </>
  )
}

// ── Save ──

function SaveReport({
  spec,
  current,
  suggested,
  onClose,
  onSaved
}: {
  spec: ReportSpec
  /** The saved report that is open and may be written over */
  current?: SavedReport
  suggested: string
  onClose: () => void
  onSaved: (id: string, name: string) => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [name, setName] = useState(current?.name || suggested)
  const [shared, setShared] = useState(current?.isShared || false)
  const [busy, setBusy] = useState(false)
  const save = async (id?: string): Promise<void> => {
    setBusy(true)
    try {
      const res = ok(
        await window.api.reportBuilderSave({
          id,
          name: name.trim(),
          dataSource: spec.subject,
          config: spec,
          isShared: shared
        })
      )
      showSuccess('Report saved')
      onSaved(res.id, name.trim())
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The report could not be saved')
      setBusy(false)
    }
  }
  const ready = !!name.trim() && !busy
  return (
    <Modal
      title="Save report"
      icon={<Save size={18} />}
      onClose={onClose}
      closeOnOverlay={false}
      width={440}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          {current && (
            <button
              className="btn-secondary"
              disabled={!ready}
              title={!ready ? 'Type a name first' : undefined}
              onClick={() => void save()}
            >
              Save as new
            </button>
          )}
          <button
            className="btn-primary"
            disabled={!ready}
            title={!ready ? 'Type a name first' : undefined}
            onClick={() => void save(current?.id)}
          >
            Save
          </button>
        </>
      }
    >
      <FormField label="Name" required>
        <input
          type="text"
          autoFocus
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ready) void save(current?.id)
          }}
        />
      </FormField>
      <label className="rb-check" style={{ marginTop: 14 }}>
        <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
        Share with everyone who has access to Reports
      </label>
      <p className="rb-hint" style={{ marginTop: 10 }}>
        The choices are saved, not the figures: it always opens with today&apos;s records.
      </p>
    </Modal>
  )
}
