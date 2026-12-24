/**
 * What the Report Builder works on: one compact copy of the records, read in one go
 * (`reports:data`). Columns, filters, groups and totals are then worked out on screen
 * (renderer `reports/`). A part the user may not see is empty and its `can` flag is false.
 */
export interface ReportAccess {
  vessels: boolean
  companies: boolean
  policies: boolean
  fleets: boolean
  documents: boolean
  surveys: boolean
}

export interface ReportVessel {
  id: string
  name: string
  imo: string | null
  callSign: string | null
  registry: string | null
  fleetId: string | null
  flag: string | null
  type: string | null
  built: number | null
  rebuilt: number | null
  gt: number | null
  classes: string[]
  active: boolean
  sanctions: string | null
  added: string | null
  /** Own expiry typed on the vessel: only the fallback for annual documents */
  policyExpiryDate?: string
}

export interface ReportCompany {
  id: string
  name: string
  type: string
  identifier: string | null
  email: string | null
  phone: string | null
  sanctions: string | null
  added: string | null
  address: string | null
  /** Names of the beneficial owners */
  ubos: string[]
}

export interface ReportPolicy {
  id: string
  vesselId: string
  cover: string
  /** Policy type code (P, H, W...): the key of the per-cover columns */
  code: string
  number: string | null
  status: string
  /** A later policy created by the converter took over */
  replaced: boolean
  currency: string
  customerId: string | null
  customerType: string | null
  start: string | null
  end: string | null
  /** Every premium of the policy added up; null = none recorded */
  premium: number | null
  annualPremium: number | null
  beforeDiscount: number | null
  renewalStatus: string | null
  /** The other details by name (Deductible, H&M Value, NCB...) */
  values: Record<string, number | string>
}

export interface ReportData {
  can: ReportAccess
  /** yyyy-mm-dd, the day of the server's clock */
  today: string
  vessels: ReportVessel[]
  fleets: { id: string; name: string }[]
  companies: ReportCompany[]
  vesselAssureds: { vesselId: string; companyId: string; role: string }[]
  policyAssureds: { policyId: string; companyId: string; role: string }[]
  policies: ReportPolicy[]
  /** Policy detail names that are amounts of money, per cover code, in their settings order */
  details: { code: string; cover: string; name: string; money: boolean }[]
  roles: string[]
  documentTypes: { id: string; name: string; required: boolean; annualRenewal: boolean }[]
  documents: {
    vesselId: string
    documentTypeId: string
    hasFile: boolean
    required: boolean
    expiryDate: string | null
    receivedDate: string | null
  }[]
  /** P&I (else Hull) end date per vessel, which annual documents follow */
  policyExpiries: Record<string, string>
  surveys: {
    id: string
    vesselId: string
    date: string | null
    type: string | null
    surveyor: string | null
    open: number
  }[]
}

export type ReportSubject = 'companies' | 'vessels' | 'fleets' | 'policies'

export type FilterOp =
  | 'in'
  | 'nin'
  | 'has'
  | 'nhas'
  | 'gt'
  | 'lt'
  | 'between'
  | 'next'
  | 'last'
  | 'cgt'
  | 'clt'
  | 'empty'
  | 'filled'

export interface ReportFilter {
  f: string
  op: FilterOp
  v?: string
  v2?: string
  vs?: string[]
}

export interface ReportColumn {
  f: string
  /** How a column with several values per row is shown */
  mode?: 'list' | 'count' | 'lines'
  /** The user's own heading */
  label?: string
}

/** A report as built and saved (saved_reports.config); v marks it apart from the older format */
export interface ReportSpec {
  v: 2
  subject: ReportSubject
  columns: ReportColumn[]
  filters: ReportFilter[]
  group?: string | null
  /** Only the group lines with their totals */
  totalsOnly?: boolean
  sort?: { f: string; dir: 1 | -1 } | null
  /** Chosen rows (ids); empty = all */
  picks?: string[]
  /** Which policies count: 'force' | 'active' | 'all' | 'y:2026' (started in that year) */
  policies: string
  vessels: 'active' | 'all'
}
