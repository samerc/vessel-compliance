import type { FilterOp, ReportColumn, ReportFilter, ReportSpec } from '../../../shared/reportData'
import { formatDate } from '../utils/dateUtils'
import type { Field, FieldType, Item, SubjectDef, Value } from './fields'

// Filters, sorting, groups and totals of a report. Pure: the screen, Excel and PDF all print what
// this gives.

export type Mode = 'list' | 'count' | 'lines'

export interface Column {
  spec: ReportColumn
  field: Field
  label: string
  mode: Mode
  /** Right-aligned figure */
  figure: boolean
}

export interface Row {
  id: string
  /** Items per column, in column order */
  cells: Item[][]
}

export interface Group {
  label: string
  rows: Row[]
  totals: Total[]
}

/** Bottom figure of a column: an amount per currency, a number, or how many different ones */
export type Total = { kind: 'money'; by: [string, number][] } | { kind: 'number'; n: number } | null

export interface Result {
  columns: Column[]
  groups: Group[]
  grouped: boolean
  groupLabel: string
  count: number
  totals: Total[]
  /** '597 vessels' */
  counted: (n: number) => string
  /** Text at the start of the bottom line */
  totalLabel: string
}

const filled = (items: Item[]): Item[] => items.filter((i) => i.v !== null && i.v !== '')

export function money(n: number): string {
  const cents = Math.abs(n - Math.round(n)) >= 0.005
  return n.toLocaleString('en-US', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: 2
  })
}

export function valueText(type: FieldType, v: Value, currency?: string): string {
  if (v === null || v === '') return ''
  if (type === 'date') return formatDate(String(v))
  if (type === 'money') return `${currency ? currency + ' ' : ''}${money(Number(v))}`
  if (type === 'number') return Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })
  return String(v)
}

/** Adds up per currency; a record found twice counts once */
export function addUp(items: Iterable<Item>): [string, number][] {
  const seen = new Set<string>()
  const m = new Map<string, number>()
  for (const i of items) {
    if (i.v === null || i.v === '' || seen.has(i.k)) continue
    seen.add(i.k)
    m.set(i.c || '', (m.get(i.c || '') || 0) + Number(i.v))
  }
  return [...m].sort((a, b) => a[0].localeCompare(b[0]) * -1)
}

/** How many: records for names, policy numbers and amounts, different values for the others */
export function countOf(field: Field, items: Item[]): number {
  return new Set(
    filled(items).map((i) => (field.records || field.type === 'money' ? i.k : String(i.v)))
  ).size
}

/** The text of a cell; line = only that one of the linked records */
export function cellText(col: Column, items: Item[], line?: number): string {
  const { field, mode } = col
  if (field.sum)
    return addUp(items)
      .map(([c, n]) => valueText(field.type, n, c))
      .join(' + ')
  if (line !== undefined) {
    const i = items[line]
    return i ? valueText(field.type, i.v, i.c) : ''
  }
  if (field.link && mode === 'count') return String(countOf(field, items) || '')
  const texts = filled(items).map((i) => valueText(field.type, i.v, i.c))
  // Amounts stay one per record (two equal premiums are two premiums)
  return (field.type === 'money' ? texts : [...new Set(texts)]).join(', ')
}

export function totalText(field: Field, t: Total): string[] {
  if (!t) return []
  if (t.kind === 'number') return [valueText('number', t.n)]
  return t.by.map(([c, n]) => valueText(field.type, n, c))
}

function total(col: Column, rows: Row[], i: number): Total {
  const { field, mode } = col
  const items = function* (): Generator<Item> {
    for (const r of rows) yield* r.cells[i]
  }
  if (field.link && mode === 'count') return { kind: 'number', n: countOf(field, [...items()]) }
  if (!field.total) return null
  const by = addUp(items())
  if (field.type === 'money') return by.length ? { kind: 'money', by } : null
  return { kind: 'number', n: by.reduce((a, [, n]) => a + n, 0) }
}

// ── Filters ──

export const OP_LABEL: Record<FilterOp, string> = {
  in: 'is',
  nin: 'is not',
  has: 'contains',
  nhas: 'does not contain',
  gt: 'more than',
  lt: 'less than',
  between: 'between',
  next: 'in the next (days)',
  last: 'in the last (days)',
  cgt: 'how many: more than',
  clt: 'how many: less than',
  empty: 'is empty',
  filled: 'is filled in'
}
const DATE_LABEL: Partial<Record<FilterOp, string>> = { gt: 'after', lt: 'before' }

export const opLabel = (f: Field, op: FilterOp): string =>
  ((f.type === 'date' || f.type === 'year') && DATE_LABEL[op]) || OP_LABEL[op]

export function opsOf(f: Field): FilterOp[] {
  const ops: FilterOp[] =
    f.type === 'text'
      ? ['in', 'nin', 'has', 'nhas']
      : f.type === 'date'
        ? ['between', 'gt', 'lt', 'next', 'last']
        : ['between', 'gt', 'lt']
  if (f.link && !f.sum) ops.push('cgt', 'clt')
  return [...ops, 'empty', 'filled']
}

const isoAdd = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const num = (s: string | undefined): number | null => {
  const t = (s ?? '').replace(/[,\s]/g, '')
  return t && Number.isFinite(Number(t)) ? Number(t) : null
}

/** A filter still being filled in lets everything through */
export function isReady(f: Field, q: ReportFilter): boolean {
  switch (q.op) {
    case 'empty':
    case 'filled':
      return true
    case 'in':
    case 'nin':
      return !!q.vs?.length
    case 'has':
    case 'nhas':
      return !!q.v?.trim()
    case 'between':
      return f.type === 'date' ? !!(q.v || q.v2) : num(q.v) !== null || num(q.v2) !== null
    case 'gt':
    case 'lt':
      return f.type === 'date' ? !!q.v : num(q.v) !== null
    default:
      return num(q.v) !== null
  }
}

export function passes(f: Field, items: Item[], q: ReportFilter, today: string): boolean {
  if (!isReady(f, q)) return true
  const have = filled(items)
  switch (q.op) {
    case 'empty':
      return !have.length
    case 'filled':
      return !!have.length
    case 'in':
    case 'nin': {
      const want = new Set(q.vs)
      return have.some((i) => want.has(String(i.v))) === (q.op === 'in')
    }
    case 'has':
    case 'nhas': {
      const t = (q.v || '').trim().toLowerCase()
      return have.some((i) => String(i.v).toLowerCase().includes(t)) === (q.op === 'has')
    }
    case 'cgt':
      return countOf(f, items) > num(q.v)!
    case 'clt':
      return countOf(f, items) < num(q.v)!
  }
  if (f.type === 'date') {
    let from = ''
    let to = '9999-12-31'
    if (q.op === 'between') {
      from = q.v || from
      to = q.v2 || to
    } else if (q.op === 'gt') from = isoAdd(q.v!, 1)
    else if (q.op === 'lt') to = isoAdd(q.v!, -1)
    else if (q.op === 'next') {
      from = today
      to = isoAdd(today, num(q.v)!)
    } else {
      from = isoAdd(today, -num(q.v)!)
      to = today
    }
    return have.some((i) => String(i.v) >= from && String(i.v) <= to)
  }
  const values = f.sum ? addUp(items).map(([, n]) => n) : have.map((i) => Number(i.v))
  const a = num(q.v)
  const b = num(q.v2)
  return values.some((n) =>
    q.op === 'gt'
      ? n > a!
      : q.op === 'lt'
        ? n < a!
        : (a === null || n >= a) && (b === null || n <= b)
  )
}

// ── The report ──

const NOUN: Record<SubjectDef['subject'], [string, string]> = {
  companies: ['company', 'companies'],
  vessels: ['vessel', 'vessels'],
  fleets: ['fleet', 'fleets'],
  policies: ['policy', 'policies']
}

const MONTHS = [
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

/** Dates are grouped by month */
function groupOf(f: Field, items: Item[]): { key: string; label: string } {
  const have = filled(items)
  if (!have.length) return { key: '\uffff', label: 'Not given' }
  if (f.type === 'date') {
    const months = [...new Set(have.map((i) => String(i.v).slice(0, 7)))].sort()
    return {
      key: months.join(),
      label: months.map((m) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`).join(', ')
    }
  }
  const label = [...new Set(have.map((i) => String(i.v)))].join(', ')
  return { key: label.toLowerCase(), label }
}

export const canGroup = (f: Field): boolean =>
  !f.sum && (f.type === 'text' || f.type === 'year' || f.type === 'date')

function sortKey(f: Field, mode: Mode, items: Item[]): string | number | null {
  if (f.link && mode === 'count') return countOf(f, items)
  if (f.sum) {
    const by = addUp(items)
    return by.length ? by.reduce((a, [, n]) => a + n, 0) : null
  }
  const have = filled(items)
  if (!have.length) return null
  if (f.type === 'number' || f.type === 'money' || f.type === 'year') return Number(have[0].v)
  if (f.type === 'date') return have.map((i) => String(i.v)).sort()[0]
  return have
    .map((i) => String(i.v))
    .join(', ')
    .toLowerCase()
}

export function columnsOf(def: SubjectDef, spec: ReportSpec): Column[] {
  return spec.columns.flatMap((c) => {
    const field = def.fields.get(c.f)
    if (!field) return []
    const mode: Mode = field.link && !field.sum ? c.mode || 'list' : 'list'
    return [
      {
        spec: c,
        field,
        label: c.label || field.label,
        mode,
        figure:
          field.type === 'money' ||
          field.type === 'number' ||
          field.type === 'year' ||
          mode === 'count'
      }
    ]
  })
}

export function run(def: SubjectDef, spec: ReportSpec, today: string): Result {
  const columns = columnsOf(def, spec)
  const filters = spec.filters.flatMap((q) => {
    const field = def.fields.get(q.f)
    return field ? [{ q, field }] : []
  })
  const picks = spec.picks?.length ? new Set(spec.picks) : null
  let rows = picks ? def.allRows.filter((r) => picks.has(r.id)) : def.rows
  if (filters.length)
    rows = rows.filter((r) =>
      filters.every(({ q, field }) => passes(field, field.get(r), q, today))
    )

  const sortCol = spec.sort && columns.find((c) => c.field.id === spec.sort?.f)
  const sortField =
    (spec.sort && def.fields.get(spec.sort.f)) || def.fields.get(def.nameField) || null
  const dir = spec.sort?.dir ?? 1
  const nameOf = new Map(rows.map((r) => [r, def.name(r)]))
  if (sortField) {
    const keys = new Map(
      rows.map((r) => [r, sortKey(sortField, sortCol?.mode || 'list', sortField.get(r))])
    )
    rows = [...rows].sort((a, b) => {
      const x = keys.get(a) ?? null
      const y = keys.get(b) ?? null
      // Blanks last, whatever the direction
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1
      } else {
        const d =
          typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x).localeCompare(String(y), 'en', { numeric: true })
        if (d) return d * dir
      }
      return nameOf.get(a)!.localeCompare(nameOf.get(b)!, 'en', { numeric: true })
    })
  }

  const built = rows.map((r) => ({
    source: r,
    row: { id: r.id, cells: columns.map((c) => c.field.get(r)) } as Row
  }))
  const all = built.map((b) => b.row)
  const totalsOf = (list: Row[]): Total[] => columns.map((c, i) => total(c, list, i))

  const groupField = (spec.group && def.fields.get(spec.group)) || null
  let groups: Group[]
  if (groupField) {
    const m = new Map<string, { label: string; rows: Row[] }>()
    for (const b of built) {
      const g = groupOf(groupField, groupField.get(b.source))
      const had = m.get(g.key)
      if (had) had.rows.push(b.row)
      else m.set(g.key, { label: g.label, rows: [b.row] })
    }
    groups = [...m]
      .sort((a, b) =>
        a[0] === '\uffff'
          ? 1
          : b[0] === '\uffff'
            ? -1
            : a[0].localeCompare(b[0], 'en', { numeric: true })
      )
      .map(([, g]) => ({ ...g, totals: totalsOf(g.rows) }))
  } else groups = [{ label: '', rows: all, totals: [] }]

  const counted = (n: number): string =>
    `${n.toLocaleString('en-US')} ${NOUN[def.subject][n === 1 ? 0 : 1]}`
  const result: Result = {
    columns,
    groups,
    grouped: !!groupField,
    groupLabel: groupField?.label || '',
    count: all.length,
    totals: totalsOf(all),
    counted,
    totalLabel: `Total: ${counted(all.length)}`
  }
  return groupField && spec.totalsOnly ? summary(result, spec, NOUN[def.subject][1]) : result
}

/** "Only the totals": one line per group, with its count and the columns that add up */
function summary(r: Result, spec: ReportSpec, noun: string): Result {
  const column = (field: Field, label: string, figure: boolean): Column => ({
    spec: { f: field.id },
    field,
    label,
    mode: 'list',
    figure
  })
  const none = (): Item[] => []
  const kept = r.columns.map((c, i) => ({ c, i })).filter(({ i }) => r.totals[i])
  const columns: Column[] = [
    column(
      { id: 'group', group: '', label: r.groupLabel, type: 'text', get: none },
      r.groupLabel,
      false
    ),
    column(
      { id: 'how-many', group: '', label: noun, type: 'number', sum: true, get: none },
      noun.charAt(0).toUpperCase() + noun.slice(1),
      true
    ),
    ...kept.map(({ c, i }) => ({
      ...c,
      mode: 'list' as const,
      figure: true,
      field: {
        ...c.field,
        link: undefined,
        sum: true,
        type: r.totals[i]?.kind === 'money' ? c.field.type : ('number' as const)
      }
    }))
  ]
  const rows: Row[] = r.groups.map((g) => ({
    id: g.label,
    cells: [
      [{ k: g.label, v: g.label }],
      [{ k: g.label, v: g.rows.length }],
      ...kept.map(({ i }): Item[] => {
        const t = g.totals[i]
        if (!t) return []
        return t.kind === 'number'
          ? [{ k: g.label, v: t.n }]
          : t.by.map(([c, n]) => ({ k: `${g.label}:${c}`, v: n, c }))
      })
    ]
  }))
  const by = columns.findIndex((c) => c.field.id === spec.sort?.f)
  if (by > 0 || (by === 0 && spec.sort?.dir === -1)) {
    const amount = (x: Row): number => x.cells[by].reduce((a, i) => a + Number(i.v), 0)
    if (by === 0) rows.reverse()
    else rows.sort((a, b) => (amount(a) - amount(b)) * (spec.sort?.dir ?? 1))
  }
  return {
    ...r,
    columns,
    groups: [{ label: '', rows, totals: [] }],
    grouped: false,
    count: rows.length,
    totals: [null, { kind: 'number', n: r.count }, ...kept.map(({ i }) => r.totals[i])],
    totalLabel: 'Total'
  }
}

/**
 * The printed lines of a row. "One line each" columns of the same linked records share their
 * lines; those of other records start below, so two unrelated ones never look paired.
 * null = nothing on this line; undefined index = the whole cell.
 */
export function linesOf(columns: Column[], row: Row): ({ line?: number } | null)[][] {
  const start = new Map<string, number>()
  let height = 0
  columns.forEach((c, i) => {
    if (c.mode !== 'lines' || !c.field.link || start.has(c.field.link)) return
    start.set(c.field.link, height)
    height += row.cells[i].length
  })
  return Array.from({ length: Math.max(1, height) }, (_, n) =>
    columns.map((c, i) => {
      if (c.mode !== 'lines' || !c.field.link) return n === 0 ? {} : null
      const at = n - start.get(c.field.link)!
      return at >= 0 && at < row.cells[i].length ? { line: at } : null
    })
  )
}

/** The different values of a field, for the "is" filter */
export function valuesOf(def: SubjectDef, f: Field): string[] {
  const s = new Set<string>()
  for (const r of def.rows)
    for (const i of f.get(r)) if (i.v !== null && i.v !== '') s.add(String(i.v))
  return [...s].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

/** A filter in words, printed under the report's title */
export function filterText(f: Field, q: ReportFilter): string {
  const show = (v?: string): string =>
    f.type === 'date'
      ? formatDate(v)
      : f.type === 'year' || num(v) === null
        ? v || ''
        : money(num(v)!)
  const head = `${f.label} ${opLabel(f, q.op)}`
  switch (q.op) {
    case 'empty':
    case 'filled':
      return head
    case 'in':
    case 'nin': {
      const vs = q.vs || []
      return `${head} ${vs.slice(0, 6).join(', ')}${vs.length > 6 ? ` and ${vs.length - 6} more` : ''}`
    }
    case 'has':
    case 'nhas':
      return `${head} "${q.v}"`
    case 'next':
      return `${f.label} in the next ${q.v} days`
    case 'last':
      return `${f.label} in the last ${q.v} days`
    case 'between':
      return !q.v
        ? `${f.label} up to ${show(q.v2)}`
        : !q.v2
          ? `${f.label} from ${show(q.v)}`
          : `${head} ${show(q.v)} and ${show(q.v2)}`
    default:
      return `${head} ${show(q.v)}`
  }
}

export function scopeText(policies: string): string {
  if (policies === 'all') return 'every policy'
  if (policies === 'active') return 'policies marked active'
  if (policies.startsWith('y:')) return `policies started in ${policies.slice(2)}`
  return 'policies in force today'
}
