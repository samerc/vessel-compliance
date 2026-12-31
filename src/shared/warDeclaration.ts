/**
 * The war declaration: what the office sends to the reinsurer for each war policy. It goes out
 * and is approved before the policy is issued, so it is made from the approved quotation and
 * belongs to the vessel, not to a policy.
 */

/** app_settings: 'false' = a war policy gets its number without waiting for its declaration */
export const DECLARATION_FIRST_KEY = 'war_declaration_before_policy'
export const declarationFirst = (setting: string | null | undefined): boolean => setting !== 'false'

/** app_settings: the references of each year of account */
export const DECLARATION_SETTINGS_KEY = 'declaration_settings'

export interface DeclarationYear {
  umr: string
  amlinRef: string
  riskCode: string
}
export type DeclarationSettings = Record<string, Partial<DeclarationYear>>

export const DEFAULT_RISK_CODE =
  '“W” in respect of War Risks Premium\n“WB” in respect of War Breach Premium'

export function parseDeclarationSettings(raw: string | null | undefined): DeclarationSettings {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** The references of a year; a line break typed as "\n" is one */
export function declarationYear(settings: DeclarationSettings, year: string): DeclarationYear {
  const y = settings[year] || {}
  return {
    umr: (y.umr || '').trim(),
    amlinRef: (y.amlinRef || '').trim(),
    riskCode: (y.riskCode || DEFAULT_RISK_CODE).replace(/\\n/g, '\n').replace(/\t+/g, '\n').trim()
  }
}

/** The references saved last before a year that has none of its own: proposed for it */
export function earlierReferences(
  settings: DeclarationSettings,
  year: string
): (DeclarationYear & { year: string }) | null {
  if (!/^\d{4}$/.test(year)) return null
  const last = Object.keys(settings)
    .filter((y) => /^\d{4}$/.test(y) && y < year)
    .sort()
    .reverse()
    .find((y) => declarationYear(settings, y).umr || declarationYear(settings, y).amlinRef)
  return last ? { year: last, ...declarationYear(settings, last) } : null
}

/** What is printed. Kept with the declaration, so it stays as it was sent */
export interface DeclarationContent {
  /** The office's name in the title */
  title: string
  yearOfAccount: string
  umr: string
  reinsured: string
  assured: string
  vesselName: string
  imo: string
  /** One line, or the lines of an increased value or of Section 1 and 2 */
  insuredValue: string
  built: string
  gt: string
  type: string
  classification: string
  fromDate: string
  fromTime: string
  toDate: string
  toTime: string
  timezone: string
  wording: string
  warranties: string
  annualRate: string
  orderCeded: string
  trading: string
  riskCode: string
  amlinRef: string
}

export interface WarDeclaration {
  id: string
  vesselId: string
  quotationId: string | null
  /** The revisions of a quotation share its declaration */
  quotationGroup: string | null
  content: DeclarationContent
  status: 'active' | 'superseded'
  replacedBy: string | null
  filePath: string | null
  issuedBy: string
  issuedOn: string
  approvedOn: string | null
  approvedBy: string | null
  approvalNote: string | null
}

export interface DeclarationToIssue {
  vesselId: string
  quotationId: string | null
  content: DeclarationContent
  /** The declarations it takes the place of */
  replaces: string[]
  /** Names the file; empty when the policy has no number yet */
  policyNumber: string
}

export const DECLARATION_LABELS: Record<keyof DeclarationContent, string> = {
  title: 'Title',
  yearOfAccount: 'Year of account',
  umr: 'UMR',
  reinsured: 'Reinsured',
  assured: 'Assured',
  vesselName: 'Vessel name',
  imo: 'IMO',
  insuredValue: 'Insured value',
  built: 'Built',
  gt: 'GT',
  type: 'Type',
  classification: 'Class',
  fromDate: 'Start date',
  fromTime: 'Start time',
  toDate: 'End date',
  toTime: 'End time',
  timezone: 'Time zone',
  wording: 'Wording',
  warranties: 'Warranties',
  annualRate: 'Annual rate',
  orderCeded: 'Order ceded',
  trading: 'Trading',
  riskCode: 'Risk code',
  amlinRef: 'Amlin ref'
}

const REQUIRED: (keyof DeclarationContent)[] = [
  'yearOfAccount',
  'reinsured',
  'assured',
  'vesselName',
  'insuredValue',
  'fromDate',
  'fromTime',
  'toDate',
  'toTime',
  'timezone',
  'wording',
  'annualRate',
  'orderCeded'
]

/** What stops it, '' = nothing */
export function declarationProblem(c: DeclarationContent): string {
  const empty = REQUIRED.filter((k) => !String(c[k] ?? '').trim())
  if (empty.length) return `Fill in: ${empty.map((k) => DECLARATION_LABELS[k]).join(', ')}`
  const isDate = (d: string): boolean => /^\d{4}-\d\d-\d\d$/.test(d)
  if (!isDate(c.fromDate) || !isDate(c.toDate)) return 'Enter the dates of the period'
  if (c.toDate <= c.fromDate) return 'The end date is before the start date'
  return ''
}

const same = (s: unknown): string =>
  String(s ?? '')
    .replace(/[\s.]+/g, ' ')
    .trim()
    .toLowerCase()

/** What the quotation or the vessel says differently now. The period and the references are the
 *  declaration's own */
export function declarationChanges(
  was: DeclarationContent,
  now: DeclarationContent
): (keyof DeclarationContent)[] {
  const own = new Set<keyof DeclarationContent>([
    'title',
    'yearOfAccount',
    'umr',
    'amlinRef',
    'riskCode',
    'orderCeded',
    'reinsured',
    'fromDate',
    'fromTime',
    'toDate',
    'toTime',
    'timezone'
  ])
  return (Object.keys(DECLARATION_LABELS) as (keyof DeclarationContent)[]).filter(
    (k) => !own.has(k) && same(now[k]) && same(was[k]) !== same(now[k])
  )
}

/** Both cover part of the same days; one that starts the day the other ends does not */
export const declarationsOverlap = (
  a: Pick<DeclarationContent, 'fromDate' | 'toDate'>,
  b: Pick<DeclarationContent, 'fromDate' | 'toDate'>
): boolean => a.fromDate < b.toDate && b.fromDate < a.toDate

/**
 * The valid declaration of a vessel for a quotation: the one made from it or from another
 * revision of it, else one made without a quotation that covers the day the policy starts
 */
export function declarationFor(
  list: WarDeclaration[],
  vesselId: string,
  quotationGroup: string,
  start?: string | null
): WarDeclaration | null {
  const mine = list.filter((d) => d.vesselId === vesselId && d.status === 'active')
  return (
    mine.find((d) => d.quotationGroup === quotationGroup) ||
    mine.find(
      (d) => !d.quotationGroup && !!start && d.content.fromDate <= start && start < d.content.toDate
    ) ||
    null
  )
}

/** The declaration of a policy typed or listed on the vessel: the one of its period */
export function declarationOfPeriod(
  list: WarDeclaration[],
  p: { from: string; to: string; cancelled?: boolean }
): WarDeclaration | null {
  const valid = list.filter((d) => d.status === 'active')
  return (
    valid.find((d) => !!p.from && d.content.fromDate === p.from) ||
    // Another one may follow a cancelled policy on the same days
    (!p.cancelled && p.from && p.to
      ? valid.find((d) => declarationsOverlap({ fromDate: p.from, toDate: p.to }, d.content))
      : null) ||
    null
  )
}

/**
 * The policy waits for the reinsurer (user 2026-12-31): it is prepared as a draft, and gets its
 * number and its signature once the declaration is approved. One numbered before this, without
 * any declaration in the app, does not wait
 */
export const waitsForDeclaration = (
  policyNumber: string | null | undefined,
  declaration: Pick<WarDeclaration, 'approvedOn'> | null
): boolean =>
  !declaration?.approvedOn && (!!declaration || (policyNumber || '').startsWith('POL-DRAFT-'))

/** The JWC list named in the wording and in the trading line, when they are not the same: a
 *  quotation keeps the trading line it was written with, the wording follows War Settings */
export function listedAreasDiffer(c: DeclarationContent): string {
  const listOf = (text: string): string =>
    (/JWLA\s*-?\s*(\d+)/i.exec(text) || [])[1]?.replace(/^0+/, '') || ''
  const [wording, trading] = [listOf(c.wording), listOf(c.trading)]
  return wording && trading && wording !== trading
    ? `The wording names JWLA${wording.padStart(3, '0')} and the trading line JWLA${trading.padStart(3, '0')}`
    : ''
}
