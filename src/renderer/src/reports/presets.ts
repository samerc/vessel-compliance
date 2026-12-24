import type {
  ReportColumn,
  ReportFilter,
  ReportSpec,
  ReportSubject
} from '../../../shared/reportData'
import type { ReportConfig, SavedReport } from '../../../shared/types'

export const SUBJECT_LABEL: Record<ReportSubject, string> = {
  companies: 'Companies',
  vessels: 'Vessels',
  fleets: 'Fleets',
  policies: 'Policies'
}

/** 'name', 'p-number:count' or with its own heading 'b-vessel:count:Vessels' */
const columns = (list: string[]): ReportColumn[] =>
  list.map((c) => {
    const [f, mode, label] = c.split(':')
    return { f, ...(mode && { mode: mode as ReportColumn['mode'] }), ...(label && { label }) }
  })

const make = (
  subject: ReportSubject,
  cols: string[],
  more: Partial<ReportSpec> = {}
): ReportSpec => ({
  v: 2,
  subject,
  columns: columns(cols),
  filters: [],
  policies: 'force',
  vessels: 'active',
  ...more
})

const companiesOnly: ReportFilter = { f: 'type', op: 'in', vs: ['Company'] }

const START: Record<ReportSubject, () => ReportSpec> = {
  companies: () =>
    make('companies', ['name', 'role', 'email', 'phone'], { filters: [companiesOnly] }),
  vessels: () => make('vessels', ['name', 'imo', 'type', 'flag', 'built', 'gt']),
  fleets: () => make('fleets', ['name', 'v-name:count', 'gt', 'p-total']),
  policies: () => make('policies', ['number', 'v-name', 'cover', 'b-name', 'end', 'premium'])
}

/** A new report of this kind */
export const startReport = (s: ReportSubject): ReportSpec => START[s]()

export const PRESETS: { id: string; label: string; make: () => ReportSpec }[] = [
  {
    id: 'particulars',
    label: 'Vessels: particulars and premium',
    make: () =>
      make(
        'vessels',
        ['name', 'imo', 'type', 'flag', 'built', 'gt', 'fleet', 'p-cover', 'p-total'],
        {
          filters: [{ f: 'fleet', op: 'in', vs: [] }]
        }
      )
  },
  {
    id: 'assureds',
    label: 'Vessels: assureds and their contacts',
    make: () =>
      make('vessels', [
        'name',
        'imo',
        'fleet',
        'a-name:lines',
        'a-role:lines',
        'a-email:lines',
        'a-phone:lines'
      ])
  },
  {
    id: 'fleets',
    label: 'Fleets: vessels and premium',
    make: () => make('fleets', ['name', 'v-name:count', 'gt', 'p-cover', 'p-total'])
  },
  {
    id: 'brokers',
    label: 'Brokers and their premium',
    make: () =>
      make('companies', ['name', 'email', 'b-vessel:count:Vessels', 'b-number:count', 'b-total'], {
        filters: [{ f: 'role', op: 'in', vs: ['Broker'] }],
        sort: { f: 'b-total', dir: -1 }
      })
  },
  {
    id: 'contacts',
    label: 'Company contacts',
    make: () =>
      make('companies', ['name', 'role', 'email', 'phone', 'v-name:count'], {
        filters: [companiesOnly]
      })
  },
  {
    id: 'by-broker',
    label: 'Policies by broker or client',
    make: () =>
      make('policies', ['number', 'v-name', 'cover', 'start', 'end', 'premium'], {
        group: 'b-name'
      })
  },
  {
    id: 'ending',
    label: 'Policies ending in 60 days',
    make: () =>
      make('policies', ['number', 'v-name', 'cover', 'b-name', 'end', 'premium', 'renewal'], {
        filters: [{ f: 'end', op: 'next', v: '60' }],
        group: 'end',
        sort: { f: 'end', dir: 1 }
      })
  }
]

// ── Reports saved with the older builder ──

const OLD_COLUMNS: Record<string, Record<string, string>> = {
  vessels: {
    name: 'name',
    imoNumber: 'imo',
    vesselType: 'type',
    flagState: 'flag',
    builtYear: 'built',
    rebuiltYear: 'rebuilt',
    grossTonnage: 'gt',
    classification: 'class',
    customer: 'b-name',
    customerType: 'b-role',
    fleet: 'fleet',
    isActive: 'status',
    callSign: 'call',
    createdAt: 'added'
  },
  policies: {
    vesselName: 'v-name',
    flagState: 'v-flag',
    imoNumber: 'v-imo',
    policyType: 'cover',
    policyNumber: 'number',
    status: 'status',
    currency: 'currency',
    customerName: 'b-name',
    customer: 'b-name',
    brokerName: 'b-name',
    fleetName: 'v-fleet',
    fleet: 'v-fleet',
    inceptionDate: 'start',
    expiryDate: 'end',
    endDate: 'end',
    daysUntilExpiry: 'end',
    premium: 'premium',
    renewalStatus: 'renewal'
  },
  entities: {
    name: 'name',
    type: 'type',
    email: 'email',
    phone: 'phone',
    identifier: 'identifier',
    vesselCount: 'v-name:count',
    createdAt: 'added'
  }
}

/** Old filters whose value can be carried over; the others were ids of lists */
function oldFilters(source: string, old: Record<string, string>): ReportFilter[] {
  const out: ReportFilter[] = []
  const between = (f: string, v?: string, v2?: string): void => {
    if (v || v2) out.push({ f, op: 'between', v: v || '', v2: v2 || '' })
  }
  if (old.search)
    out.push({ f: source === 'policies' ? 'v-name' : 'name', op: 'has', v: old.search })
  if (source === 'vessels') {
    between('built', old.builtFrom, old.builtTo)
    between('gt', old.gtFrom, old.gtTo)
  }
  if (source === 'policies') {
    between('start', old.dateFrom)
    between('end', undefined, old.dateTo)
    if (old.status && old.status !== 'all')
      out.push({
        f: 'status',
        op: 'in',
        vs: [old.status.charAt(0).toUpperCase() + old.status.slice(1)]
      })
  }
  if (source === 'entities' && old.type && old.type !== 'all')
    out.push({ f: 'type', op: 'in', vs: [old.type === 'person' ? 'Person' : 'Company'] })
  return out
}

/**
 * A saved report ready to open here, null = one for the other lists (quotations, surveys...).
 * `lost` = the old report had a filter that has to be chosen again.
 */
export function openSaved(r: SavedReport): { spec: ReportSpec; lost: boolean } | null {
  if ('v' in r.config && r.config.v === 2)
    return { spec: JSON.parse(JSON.stringify(r.config)) as ReportSpec, lost: false }
  const old = r.config as ReportConfig
  const source = r.dataSource === 'renewals' ? 'policies' : r.dataSource
  const map = OLD_COLUMNS[source]
  if (!map) return null
  const key = (k?: string | null): string | undefined => (k ? map[k]?.split(':')[0] : undefined)
  const filters = old.filters || {}
  const cols = [...new Set((old.columns || []).map((c) => map[c]).filter(Boolean))]
  const sort = key(old.sortBy)
  const kept = ['search', 'dateFrom', 'dateTo', 'builtFrom', 'builtTo', 'gtFrom', 'gtTo', 'type']
  return {
    spec: make(source === 'entities' ? 'companies' : (source as ReportSubject), cols, {
      filters: oldFilters(source, filters),
      group: key(old.groupBy) || null,
      sort: sort ? { f: sort, dir: old.sortDir === 'desc' ? -1 : 1 } : null,
      // The older builder listed every policy and vessel unless filtered
      policies: source === 'policies' ? 'all' : 'force',
      vessels: source === 'vessels' && filters.status !== 'active' ? 'all' : 'active'
    }),
    lost: Object.entries(filters).some(
      ([k, v]) => v && v !== 'all' && k !== 'status' && !kept.includes(k)
    )
  }
}
