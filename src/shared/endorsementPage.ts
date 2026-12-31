// An endorsement issued by the app, for a policy of the app or one typed by hand: what its page
// says, in the office's own words (user 2026-12-29). The heading shows the vessel and the insured
// as they were BEFORE the change, so it is kept with the endorsement and never read again from
// the vessel.

import { sameAssured, sameRoleName, type EndorsedField } from './scanEndorsement'

export interface EndorsedCompany {
  name: string
  role: string
  /** Lines of the address, '' = none printed */
  address: string
  entityId?: string | null
}

export interface EndorsementDate {
  /** yyyy-mm-dd */
  date: string
  /** As printed: "Noon Lebanon Local Standard Time" */
  time: string
  /** "Flag change", when the changes have dates of their own */
  about: string
}

export interface EndorsementPage {
  /** "Hull Cover" */
  cover: string
  policyNumber: string
  /** Before the change */
  vesselName: string
  insured: EndorsedCompany[]
  /** A company with several roles once, with its roles together */
  mergeRoles?: boolean
  /** "For their respective rights and interests..." */
  insuredNote: string
  careOf: string
  from: string
  fromTime: string
  to: string
  toTime: string
  /** "And the relative Debit Advice" */
  withAdvice: boolean
  dates: EndorsementDate[]
  /** New values, as printed */
  fields: Partial<Record<EndorsedField, string>>
  /** The same on the vessel before: a policy not signed yet is still printed as it started */
  was?: Partial<Record<EndorsedField, string>>
  /** New conditions, warranties, deductibles (HTML), each under its heading */
  sections?: TextSections
  /** New insured values, in the currency of the policy */
  values?: InsuredValues
  currency?: string
  /** Companies that leave and that come */
  ends: EndorsedCompany[]
  starts: EndorsedCompany[]
  /** The wording of the opening sentence, with its {placeholders}; '' = the first of its case */
  lead: string
  /** The wording of the class line, '' = the class alone */
  classLine: string
  /** Standard paragraphs under the changes */
  paragraphs: string[]
  /** More text under them (HTML) */
  extra: string
  /** '' = the office's closing sentence */
  closing: string
  /** Numbers of the endorsements before it, for {including} */
  earlier: number[]
  city: string
  /** yyyy-mm-dd: "Drawn up in Duplicate, in Beirut on" */
  issuedOn: string
  /** What it costs or gives back; not on pages written before 2026-12-29 */
  premium?: EndorsementPremium | null
  /** Cost of the stamps, in LL: its Debit Advice is the last page when the premium makes none */
  stamps?: number | null
  /** It cancels the policy; 'cards' = its blue cards with it */
  cancel?: 'cover' | 'cards' | null
  /** It withdraws a cancellation that was sent: the policy is in force again */
  reinstate?: boolean
}

export type TextSectionKey = 'conditions' | 'warranties' | 'deductibles'
export type TextSections = Partial<Record<TextSectionKey, string>>
export const TEXT_SECTIONS: { key: TextSectionKey; label: string }[] = [
  { key: 'conditions', label: 'Conditions' },
  { key: 'warranties', label: 'Warranties' },
  { key: 'deductibles', label: 'Deductibles' }
]
/** Rich text with something to read in it */
export const hasText = (html: string | null | undefined): boolean =>
  !!(html || '').replace(/<[^>]*>|&nbsp;|\s/g, '')
const sectionsOf = (page: Pick<EndorsementPage, 'sections'>): typeof TEXT_SECTIONS =>
  TEXT_SECTIONS.filter((s) => hasText(page.sections?.[s.key]))

export type InsuredValueKey = 'hm' | 'iv' | 'war' | 'limit'
export type InsuredValues = Partial<Record<InsuredValueKey, number>>
export const INSURED_VALUES: {
  key: InsuredValueKey
  /** Type of policy that has it */
  code: string
  title: string
  label: string
  subject: string
  /** Its field on the vessel's policy record */
  field: string
}[] = [
  {
    key: 'hm',
    code: 'H',
    title: 'AGREED INSURED VALUE',
    label: 'H&M value',
    subject: 'Insured Value',
    field: 'H&M Value'
  },
  {
    key: 'iv',
    code: 'H',
    title: 'INCREASED VALUE',
    label: 'Increased value',
    subject: 'Increased Value',
    field: 'IV Value'
  },
  {
    key: 'war',
    code: 'W',
    title: 'SUM INSURED',
    label: 'Sum insured',
    subject: 'Sum Insured',
    field: 'Sum Insured'
  },
  {
    key: 'limit',
    code: 'P',
    title: 'LIMIT OF LIABILITY',
    label: 'Limit of liability',
    subject: 'Limit of Liability',
    field: 'Limit of Liability'
  }
]

const valuesOf = (page: Pick<EndorsementPage, 'values'>): typeof INSURED_VALUES =>
  INSURED_VALUES.filter((v) => (page.values?.[v.key] || 0) > 0)

/** What one endorsement changes of the figures of its policy */
export interface EndorsementEffect {
  number: number
  /** yyyy-mm-dd */
  date: string
  /** What it adds to the premium; negative = returned */
  premium: number
  currency: string
  values: InsuredValues
}

/** null = not issued yet, or no figure changes */
export function effectOf(e: {
  number: number
  date: string
  status: string
  premium: number | null
  currency: string | null
  page: EndorsementPage | null
}): EndorsementEffect | null {
  const values = e.page?.values || {}
  if (e.status !== 'exported' || (!e.premium && !Object.keys(values).length)) return null
  return {
    number: e.number,
    date: e.date,
    premium: Number(e.premium) || 0,
    currency: e.currency || e.page?.currency || 'USD',
    values
  }
}

/** The vessel's particulars before the first endorsement that changed each */
export function particularsBefore(
  list: { endorsementNumber: number; page: EndorsementPage | null; filePath: string | null }[]
): Partial<Record<EndorsedField, string>> {
  return list
    .filter((e) => e.page?.was && e.filePath)
    .sort((a, b) => b.endorsementNumber - a.endorsementNumber)
    .reduce((all, e) => ({ ...all, ...e.page?.was }), {})
}

/** Kept as printed, like the heading: the advices are made from it and nothing else */
export interface EndorsementPremium {
  /** It goes back to the client: a Credit Advice, and a Debit Advice for the commission */
  isReturn: boolean
  currency: string
  /** For a full year, before the NCB; null = only the amount was entered */
  annual: number | null
  /** %, null = none */
  ncb: number | null
  /** From the effective date to the end of the policy */
  proRata: boolean
  /** Payable: after the NCB and the pro-rata. Never negative */
  amount: number
  /** false = nothing is due now (adjusted at expiry): no advice is made */
  advice: boolean
  /** In how many instalments a cancelled policy was paid, when it was said */
  of?: number
  /** `no` = which instalment of the policy it is, for a return premium */
  instalments: { date: string; amount: number; commission?: number; no?: number | null }[]
  /** % */
  commission: number
  broker: { name: string; address: string } | null
  bankId: string | null
  /** As printed at the bottom of the Debit Advice */
  bank: string
  /** The wording on the endorsement, with its {placeholders} */
  text: string
}

export type EndorsementBlock =
  | { kind: 'text'; text: string }
  | { kind: 'html'; html: string }
  | { kind: 'htmlRow'; title: string; html: string }
  /** "FLAG   San Marino" */
  | { kind: 'row'; title: string; lines: string[] }
  /** Names with their role beside them, after an INSURED title or on their own */
  | { kind: 'companies'; title: string; list: EndorsedCompany[]; note: string }

export const DEFAULT_COVER_TITLES: Record<string, string> = {
  P: 'Protection and Indemnity Certificate',
  H: 'Hull Cover',
  W: 'War Cover',
  F: 'Freight, Demurrage and Defence Certificate'
}

// The same case is worded in several ways (user 2026-12-29): each case has its list of wordings,
// kept with the endorsement templates; the first of a list is what a new endorsement starts with.
export type WordingCase =
  | 'end_one'
  | 'end_many'
  | 'end_add'
  | 'end_remove'
  | 'end_class'
  | 'end_premium'
  | 'end_return'
  | 'end_paragraph'
  | 'end_closing'
  | 'end_cancel'
  | 'end_cancel_cards'
  | 'end_credit'
  | 'end_cancel_closing'
  | 'end_reinstate'

export const WORDING_CASES: { key: WordingCase; label: string; hint: string }[] = [
  { key: 'end_one', label: 'One change', hint: '{when} {what} {value}' },
  { key: 'end_many', label: 'Several changes (table)', hint: '{when} {cover}' },
  { key: 'end_add', label: 'Company added', hint: '{when}' },
  { key: 'end_remove', label: 'Company removed', hint: '{when} {companies}' },
  { key: 'end_class', label: 'Class line', hint: '{class}' },
  {
    key: 'end_premium',
    label: 'Additional premium',
    hint: '{amount} {detail} {payable}'
  },
  { key: 'end_return', label: 'Return premium', hint: '{amount} {detail}' },
  { key: 'end_paragraph', label: 'Extra paragraph', hint: '' },
  { key: 'end_closing', label: 'Closing', hint: '{including}' },
  { key: 'end_cancel', label: 'Cancellation', hint: '{when} {cover}' },
  { key: 'end_cancel_cards', label: 'Cancellation with blue cards', hint: '{when} {cover}' },
  { key: 'end_credit', label: 'Credit premium of a cancellation', hint: '{amount} {detail}' },
  { key: 'end_cancel_closing', label: 'Closing of a cancellation', hint: '' },
  { key: 'end_reinstate', label: 'Back in force after a cancellation', hint: '{when} {cover}' }
]

/** The closing of a cancellation for non-payment */
export const BALANCE_WORDING = 'With the balance premium'

export const DEFAULT_WORDINGS: { case: WordingCase; name: string; text: string }[] = [
  {
    case: 'end_premium',
    name: 'Payable on its dates',
    text: 'Additional Premium of {amount}{detail} shall be payable {payable}, time being of the essence.'
  },
  {
    case: 'end_premium',
    name: 'Adjusted at expiry',
    text: 'Additional Premium of {amount}{detail} to be adjusted pro-rata at expiry of the policy.'
  },
  {
    case: 'end_premium',
    name: 'As per the Debit Advice',
    text: '{amount} as per attached Debit Advice.'
  },
  {
    case: 'end_return',
    name: 'As per the Credit Advice',
    text: 'Return Premium of {amount}{detail}, as per the relative Credit Advice.'
  },
  {
    case: 'end_one',
    name: 'Noted and agreed, changed to',
    text: 'It is hereby noted and agreed that, with effect from {when}, the {what} has been changed to “{value}”.'
  },
  {
    case: 'end_one',
    name: 'Declared, amended to read',
    text: 'It is hereby declared that, with effect from {when}, the {what} has been amended to read “{value}”.'
  },
  {
    case: 'end_one',
    name: 'Further to your request',
    text: 'Further to your request, it is hereby noted that, with effect from {when}, the {what} has been changed to “{value}”.'
  },
  {
    case: 'end_many',
    name: 'Noted and agreed, cover',
    text: 'It is hereby noted and agreed that, with effect from {when}, the cover has been amended as follows:'
  },
  {
    case: 'end_many',
    name: 'Declared, cover',
    text: 'It is hereby declared that, with effect from {when}, the cover has been amended as follows:'
  },
  {
    case: 'end_many',
    name: 'Noted and agreed, name of the cover',
    text: 'It is hereby noted and agreed that, with effect from {when}, the {cover} has been amended as follows:'
  },
  {
    case: 'end_many',
    name: 'Further to your request',
    text: 'Further to your request, it is hereby noted that, with effect from {when}, the cover has been amended as follows:'
  },
  {
    case: 'end_add',
    name: 'Noted and agreed',
    text: 'It is hereby noted and agreed that, with effect from {when}, the Insured is amended to include the below:'
  },
  {
    case: 'end_add',
    name: 'Declared',
    text: 'It is hereby declared that, with effect from {when}, the Insured is amended to include the below:'
  },
  {
    case: 'end_remove',
    name: 'Noted and agreed',
    text: 'It is hereby noted and agreed that, with effect from {when}, {companies} removed from the Insured.'
  },
  { case: 'end_class', name: 'The class alone', text: '{class}' },
  {
    case: 'end_class',
    name: 'Warranted classed, whole period',
    text: 'Warranted Insured Vessel classed {class} and that existing class shall be maintained during the whole period of insurance.'
  },
  {
    case: 'end_class',
    name: 'Warranted classed, remaining period',
    text: 'Warranted Insured Vessel classed {class} and that existing class shall be maintained during the remaining period of insurance.'
  },
  {
    case: 'end_paragraph',
    name: 'Position reserved on earlier breaches',
    text: 'This endorsement is issued without prejudice to Underwriters’ position as regards any pre-existing breach(es) of policy terms and conditions in respect of which Underwriters’ position is fully reserved in all respects.'
  },
  {
    case: 'end_closing',
    name: 'With the earlier endorsements',
    text: 'All other terms, clauses, conditions and warranties remain unchanged and shall apply{including}.'
  },
  {
    case: 'end_closing',
    name: 'Short',
    text: 'All other terms, clauses, conditions and warranties remain unchanged and shall apply.'
  },
  {
    case: 'end_cancel',
    name: 'Noted and agreed',
    text: 'It is hereby noted and agreed that, with effect from {when}, the cover is cancelled.'
  },
  {
    case: 'end_cancel',
    name: 'Declared',
    text: 'It is hereby declared that, with effect from {when}, the cover is cancelled.'
  },
  {
    case: 'end_cancel_cards',
    name: 'Noted and agreed',
    text: 'It is hereby noted and agreed that, with effect from {when}, the certificate and the relative Blue Cards (BBC, WRC, MLC REG 2.5.2 & MLC REG 4.2) are cancelled.'
  },
  {
    case: 'end_cancel_cards',
    name: 'Declared',
    text: 'It is hereby declared that, with effect from {when}, the certificate and the relative Blue Cards (BBC, WRC, MLC REG 2.5.2 & MLC REG 4.2) are cancelled.'
  },
  {
    case: 'end_cancel_cards',
    name: 'Without the blue cards',
    text: 'It is hereby noted and agreed that, with effect from {when}, the certificate is cancelled.'
  },
  {
    case: 'end_credit',
    name: 'As per the Credit Advice',
    text: '{amount} as per attached Credit Advice.'
  },
  {
    case: 'end_credit',
    name: 'Due to the Insured',
    text: 'Credit Premium of {amount} is due to the Insured as per Credit Advice attached.'
  },
  {
    case: 'end_cancel_closing',
    name: 'Rights reserved',
    text: 'The Insurer reserves all rights in accordance with the terms, clauses, conditions and warranties of the cover.'
  },
  {
    case: 'end_cancel_closing',
    name: BALANCE_WORDING,
    text: 'The Insurer reserves all rights in accordance with the terms, clauses, conditions and warranties of the cover, including the Insurer’s right to secure the balance premium.'
  },
  // Never "the cover is cancelled" here: the scan reader would take it for a cancellation
  {
    case: 'end_reinstate',
    name: 'Without interruption',
    text: 'It is hereby noted and agreed that the notice of cancellation is withdrawn and that, with effect from {when}, the cover remains in force without interruption.'
  },
  {
    case: 'end_reinstate',
    name: 'In force again',
    text: 'It is hereby noted and agreed that the notice of cancellation is withdrawn and that the cover is in force again with effect from {when}.'
  }
]

const firstOf = (c: WordingCase): string => DEFAULT_WORDINGS.find((w) => w.case === c)?.text || ''

const fill = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m)

/** A filled text the user edited, back to a wording: it follows the values when they change */
export function asWording(text: string, values: Record<string, string>): string {
  return Object.entries(values)
    .filter(([, v]) => v.length > 2)
    .sort((a, b) => b[1].length - a[1].length)
    .reduce((t, [k, v]) => t.split(v).join(`{${k}}`), text)
}

/** The order the office lists them in, with its words for the table and the file name */
export const ENDORSED_FIELDS: {
  key: EndorsedField
  title: string
  subject: string
  /** "the flag of the vessel" */
  words: string
}[] = [
  { key: 'name', title: 'NAME OF VESSEL', subject: 'Name', words: 'name of the vessel' },
  { key: 'flag', title: 'FLAG', subject: 'Flag', words: 'flag of the vessel' },
  {
    key: 'classification',
    title: 'CLASSIFICATION',
    subject: 'Class',
    words: 'class of the vessel'
  },
  { key: 'builtYear', title: 'YEAR BUILT', subject: 'Year Built', words: 'year built' },
  { key: 'grossTonnage', title: 'GROSS TONNAGE', subject: 'Tonnage', words: 'gross tonnage' },
  { key: 'callSign', title: 'CALL SIGN', subject: 'Call Sign', words: 'call sign of the vessel' }
]

const words = (list: string[], last: string): string =>
  list.length > 1 ? `${list.slice(0, -1).join(', ')}${last}${list[list.length - 1]}` : list[0] || ''

const shown = (key: EndorsedField, v: string): string =>
  key === 'grossTonnage' && Number.isFinite(Number(v))
    ? Number(v).toLocaleString('en-US')
    : v.trim()

const fieldsOf = (page: Pick<EndorsementPage, 'fields'>): typeof ENDORSED_FIELDS =>
  ENDORSED_FIELDS.filter((f) => page.fields[f.key]?.trim())

/** The insured after the change: a new company takes the place of the one whose role it has */
export function insuredAfter(
  page: Pick<EndorsementPage, 'insured' | 'ends' | 'starts'>
): EndorsedCompany[] {
  const left = [...page.starts]
  const out = page.insured.flatMap((c) => {
    if (!page.ends.some((e) => sameAssured(e, c))) return [c]
    const at = left.findIndex((s) => sameRoleName(s.role, c.role))
    return at < 0 ? [] : left.splice(at, 1)
  })
  return [...out, ...left]
}

/**
 * The heading of the next endorsement: what the ones issued before it changed counts, also when
 * the vessel's record was not updated with them
 */
export function headingAfter(
  now: { vesselName: string; insured: EndorsedCompany[] },
  earlier: EndorsementPage[]
): { vesselName: string; insured: EndorsedCompany[] } {
  return earlier.reduce(
    (h, p) => ({
      vesselName: p.fields.name?.trim() || h.vesselName,
      insured: insuredAfter({
        insured: h.insured,
        ends: p.ends,
        starts: p.starts.filter((s) => !h.insured.some((c) => sameAssured(c, s)))
      })
    }),
    now
  )
}

/** Each role that changes is replaced as a whole ("MANAGERS   New Company") */
function replacedRoles(page: Pick<EndorsementPage, 'insured' | 'ends' | 'starts'>): boolean {
  const ending = (role: string): EndorsedCompany[] =>
    page.ends.filter((e) => sameRoleName(e.role, role))
  return (
    page.starts.length > 0 &&
    page.starts.every((s) => ending(s.role).length > 0) &&
    page.ends.every(
      (e) =>
        page.starts.filter((s) => sameRoleName(s.role, e.role)).length === 1 &&
        page.insured.filter((c) => sameRoleName(c.role, e.role)).length === ending(e.role).length
    )
  )
}

/** One that leaves keeps another role: "removed from the Insured" would take it off altogether */
const staysElsewhere = (page: Pick<EndorsementPage, 'insured' | 'ends'>): boolean =>
  page.insured.some(
    (c) =>
      !page.ends.some((e) => sameAssured(e, c)) &&
      page.ends.some((e) => sameAssured({ ...e, role: '' }, { ...c, role: '' }))
  )

/** In the order of the insured, so the owners stand before the managers */
export function inOrder(list: EndorsedCompany[], insured: EndorsedCompany[]): EndorsedCompany[] {
  const rank = (c: EndorsedCompany): number => {
    const at = insured.findIndex((x) => sameRoleName(x.role, c.role))
    return at < 0 ? 999 : at
  }
  return [...list].sort((a, b) => rank(a) - rank(b))
}

/** The case of the opening sentence; null = nothing listed changes (free text only) */
export function leadCase(page: EndorsementPage): WordingCase | null {
  if (page.cancel) return page.cancel === 'cards' ? 'end_cancel_cards' : 'end_cancel'
  if (page.reinstate) return 'end_reinstate'
  const fields = fieldsOf(page).length
  const { ends, starts } = page
  // A premium alone, or with free text: "the cover has been amended as follows:"
  const values = valuesOf(page).length > 0 || sectionsOf(page).length > 0
  if (!fields && !ends.length && !starts.length) return page.premium || values ? 'end_many' : null
  if (values) return 'end_many'
  if (!fields && !ends.length) return 'end_add'
  if (!fields && !starts.length && !staysElsewhere(page)) return 'end_remove'
  const classRow = !!page.fields.classification?.trim() && /[^{}]{8}/.test(page.classLine)
  return fields === 1 && !classRow && !ends.length && !starts.length ? 'end_one' : 'end_many'
}

/** The case of its premium, and of its closing sentence */
export const premiumCase = (isReturn: boolean, cancels: boolean): WordingCase =>
  cancels ? 'end_credit' : isReturn ? 'end_return' : 'end_premium'
export const closingCase = (page: Pick<EndorsementPage, 'cancel'>): WordingCase =>
  page.cancel ? 'end_cancel_closing' : 'end_closing'

/** What stands for the {placeholders} of the wordings */
export function wordingValues(page: EndorsementPage): Record<string, string> {
  const f = fieldsOf(page)[0]
  const names = [...new Set(page.ends.map((e) => e.name))]
  return {
    when: page.dates.length > 1 ? 'the above dates and times' : 'the above date and time',
    cover: page.cover,
    ...(f && { what: f.words, value: shown(f.key, page.fields[f.key] || '') }),
    ...(names.length && {
      companies: `${words(names, ' and ')} ${names.length > 1 ? 'are' : 'is'}`
    }),
    class: page.fields.classification?.trim() || '',
    ...premiumValues(page.premium),
    including: includingText(page.earlier)
  }
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/** "USD 175,000"; the pages print the currency as the design says */
export const moneyText = (amount: number, currency: string): string =>
  `${currency || 'USD'} ${round2(amount).toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(round2(amount)) ? 0 : 2,
    maximumFractionDigits: 2
  })}`

const COUNTS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ')
const MONTHS =
  'January February March April May June July August September October November December'.split(' ')
const longDate = (d: string): string =>
  d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}` : ''

/** What stands for the {placeholders} of the premium's wording */
function premiumValues(p: EndorsementPremium | null | undefined): Record<string, string> {
  if (!p) return {}
  const ncb = p.ncb ? `with ${p.ncb}% NCB` : ''
  const detail = !p.annual
    ? ncb
    : p.proRata
      ? `pro-rata of ${moneyText(p.annual, p.currency)} per annum${ncb && ` ${ncb}`}`
      : ncb && `${moneyText(p.annual, p.currency)} ${ncb}`
  const n = p.instalments.length
  return {
    amount: moneyText(p.amount, p.currency),
    detail: detail ? ` (${detail})` : '',
    ...(p.advice &&
      n > 0 && {
        payable:
          n === 1
            ? `on ${longDate(p.instalments[0].date)}`
            : `in ${COUNTS[n - 1] || n} Instalments as per the relative Debit Advice`
      })
  }
}

/** The premium payable: a yearly one less its NCB, for the days that are left */
export function premiumPayable(
  annual: number,
  ncb: number | null,
  days: { left: number; total: number } | null
): number {
  const net = annual * (1 - (ncb || 0) / 100)
  return round2(days && days.total > 0 ? (net * days.left) / days.total : net)
}

/** An amount in n payments; the cents left over go on the first */
export function splitAmount(amount: number, n: number): number[] {
  const each = Math.floor((amount * 100) / n) / 100
  return Array.from({ length: n }, (_, i) => (i ? each : round2(amount - each * (n - 1))))
}

/** The commission, and its part of each payment (they add up to it) */
export function commissionOf(p: EndorsementPremium): { total: number; parts: number[] } {
  const total = round2((p.amount * p.commission) / 100)
  const kept = p.instalments.map((i) => i.commission)
  if (kept.length && kept.every((c) => c != null))
    return {
      total: round2(kept.reduce<number>((s, c) => s + (c || 0), 0)),
      parts: kept.map(Number)
    }
  const later = p.instalments.slice(1).map((i) => round2((i.amount * p.commission) / 100))
  return {
    total,
    parts: p.instalments.length ? [round2(total - later.reduce((s, c) => s + c, 0)), ...later] : []
  }
}

/** The advices of a premium, by the name of their file and of their title */
export type AdviceKind = 'premium' | 'commission'
export function advicesOf(p: EndorsementPremium | null | undefined): Record<AdviceKind, string> {
  if (!p?.advice || !(p.amount > 0)) return { premium: '', commission: '' }
  return {
    premium: p.isReturn ? 'Credit Advice' : 'Debit Advice',
    commission: p.commission > 0 ? `${p.isReturn ? 'Debit' : 'Credit'} Advice Commission` : ''
  }
}

/** The cost of the stamps, in LL (user 2026-12-29). '0' = no Debit Advice for it */
export const STAMPS_SETTING_KEY = 'endorsement_stamps'
export const DEFAULT_STAMPS = 200000
export function stampsSetting(raw: string | null | undefined): number {
  const n = raw?.trim() ? Number(raw) : DEFAULT_STAMPS
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_STAMPS
}

/**
 * "And the relative Debit Advice" (user 2026-12-31): only when what changes is printed on it, the
 * name of the vessel, the insured or the premium. Flag, tonnage, class... are not, and a
 * cancellation or a reinstatement never says it
 */
export const changesAdvice = (
  page: Pick<EndorsementPage, 'fields' | 'ends' | 'starts' | 'premium' | 'cancel' | 'reinstate'>
): boolean =>
  !page.cancel &&
  !page.reinstate &&
  (!!page.fields.name?.trim() || page.ends.length + page.starts.length > 0 || !!page.premium)

/** What the Debit Advice for the stamps asks; 0 = none: the premium has its own advice */
export const stampsOf = (page: Pick<EndorsementPage, 'stamps' | 'premium'>): number =>
  advicesOf(page.premium).premium ? 0 : Math.max(0, Number(page.stamps) || 0)

/** A Word file made with the endorsement */
export interface AdviceFile {
  /** "Debit Advice" */
  title: string
  path: string
}
/** The Word files of one endorsement, as the window sends them */
export interface EndorsementFiles {
  endorsement: Uint8Array
  premium?: Uint8Array
  commission?: Uint8Array
}
/** Where they were saved: the endorsement (no title) first */
export type EndorsementWritten = AdviceFile[]
export function parseAdviceFiles(raw: unknown): AdviceFile[] {
  try {
    const list = typeof raw === 'string' && raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((f) => f?.title && f?.path) : []
  } catch {
    return []
  }
}

export function premiumProblem(p: EndorsementPremium): string {
  const label = p.isReturn ? 'return premium' : 'additional premium'
  if (!(p.amount > 0)) return `Enter the ${label}`
  if (!(p.commission >= 0 && p.commission <= 100)) return 'The commission is between 0 and 100%'
  if (p.ncb != null && !(p.ncb >= 0 && p.ncb < 100)) return 'The NCB is between 0 and 100%'
  if (!p.advice) return ''
  if (p.instalments.length > 12) return 'At most 12 payments'
  // Credited on an instalment of the policy: its number is enough
  if (
    p.instalments.some((i) => !/^\d{4}-\d\d-\d\d$/.test(i.date) && !(p.isReturn && i.no && !i.date))
  )
    return `Enter the payment date${p.instalments.length > 1 ? 's' : ''} of the ${label}`
  if (p.instalments.some((i) => !(i.amount > 0))) return 'Each payment needs its amount'
  const sum = round2(p.instalments.reduce((s, i) => s + i.amount, 0))
  if (p.instalments.length && sum !== round2(p.amount))
    return `The payments add up to ${moneyText(sum, p.currency)}, not ${moneyText(p.amount, p.currency)}`
  if (!p.isReturn) {
    if (!p.instalments.length) return `Enter the payment date of the ${label}`
    if (!p.bank.trim()) return 'Choose the bank: it is on the Debit Advice'
  }
  return ''
}

/** Only the {placeholders} of this case: the class is {value} in a sentence, {class} in its line */
export function valuesOfCase(
  kind: WordingCase,
  values: Record<string, string>
): Record<string, string> {
  const own = WORDING_CASES.find((c) => c.key === kind)?.hint || ''
  return Object.fromEntries(Object.entries(values).filter(([k]) => own.includes(`{${k}}`)))
}

/** The opening sentence and what stands under it */
export function endorsementBody(page: EndorsementPage): {
  lead: string
  blocks: EndorsementBlock[]
} {
  const kind = leadCase(page)
  const values = wordingValues(page)
  const starts = inOrder(page.starts, page.insured)
  const blocks: EndorsementBlock[] = []
  if (kind === 'end_add') blocks.push({ kind: 'companies', title: '', list: starts, note: '' })
  if (kind === 'end_many') {
    if (page.ends.length || starts.length) {
      if (replacedRoles(page))
        for (const s of starts)
          blocks.push({
            kind: 'row',
            title: s.role.toUpperCase(),
            lines: [s.name, ...addressLines(s.address)]
          })
      else
        blocks.push({
          kind: 'companies',
          title: 'INSURED',
          list: insuredAfter(page),
          note: page.insuredNote
        })
    }
    for (const f of fieldsOf(page))
      blocks.push({
        kind: 'row',
        title: f.title,
        lines: [
          f.key === 'classification' && page.classLine.trim()
            ? fill(page.classLine.trim(), values)
            : shown(f.key, page.fields[f.key] || '')
        ]
      })
    for (const v of valuesOf(page))
      blocks.push({
        kind: 'row',
        title: v.title,
        lines: [moneyText(page.values?.[v.key] || 0, page.currency || 'USD')]
      })
    for (const s of sectionsOf(page))
      blocks.push({
        kind: 'htmlRow',
        title: s.label.toUpperCase(),
        html: page.sections?.[s.key] || ''
      })
  }
  for (const text of page.paragraphs) if (text.trim()) blocks.push({ kind: 'text', text })
  if (hasText(page.extra)) blocks.push({ kind: 'html', html: page.extra })
  const p = page.premium
  if (p) {
    const text = p.text.trim() || firstOf(premiumCase(p.isReturn, !!page.cancel))
    blocks.push({
      kind: 'row',
      // The condition is on the Debit Advice when the sentence does not say when it is payable
      title: p.isReturn
        ? `${returnName(page).toUpperCase()}`
        : p.advice && text.includes('{payable}')
          ? 'ADDITIONAL PREMIUM PAYMENT CONDITION PRECEDENT'
          : 'ADDITIONAL PREMIUM',
      lines: [fill(text, values)]
    })
  }
  return { lead: kind ? fill(page.lead.trim() || firstOf(kind), values) : '', blocks }
}

/** What goes back to the client, in the office's words */
export const returnName = (page: Pick<EndorsementPage, 'cancel'>): string =>
  page.cancel ? 'Credit Premium' : 'Return Premium'

export const addressLines = (address: string): string[] =>
  address
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** " including Endorsement N° 1", '' = the first one */
function includingText(earlier: number[]): string {
  const list = [...earlier].sort((a, b) => a - b).map(String)
  return list.length
    ? ` including Endorsement${list.length > 1 ? 's' : ''} N° ${words(list, ' and ')}`
    : ''
}

/** "All other terms ... shall apply including Endorsement N° 1." */
export const closingText = (
  page: Pick<EndorsementPage, 'closing' | 'earlier' | 'cancel'>
): string =>
  fill(page.closing.trim() || firstOf(closingCase(page)), {
    including: includingText(page.earlier)
  })

/** The subject in the office's words: "Managers, Flag & Class" */
export function endorsementSubject(
  page: Pick<
    EndorsementPage,
    | 'insured'
    | 'fields'
    | 'ends'
    | 'starts'
    | 'premium'
    | 'values'
    | 'sections'
    | 'cancel'
    | 'reinstate'
  >
): string {
  if (page.cancel) return 'Cancellation'
  if (page.reinstate) return 'Reinstatement'
  const roles: string[] = []
  for (const c of inOrder([...page.ends, ...page.starts], page.insured))
    if (c.role && !roles.some((r) => sameRoleName(r, c.role))) roles.push(c.role)
  return (
    words(
      [
        ...(roles.length > 3 ? ['Insured'] : roles),
        ...fieldsOf(page).map((f) => f.subject),
        ...valuesOf(page).map((v) => v.subject),
        ...sectionsOf(page).map((s) => s.label)
      ],
      ' & '
    ) || (page.premium ? `${page.premium.isReturn ? 'Return' : 'Additional'} Premium` : '')
  )
}

/** Numbers under `next` that are nowhere in the app: they were issued before the app was used */
export function missingNumbers(next: number, known: number[]): number[] {
  const out: number[] = []
  for (let n = 1; n < next && out.length < 30; n++) if (!known.includes(n)) out.push(n)
  return out
}

/** Endorsement numbers are whole numbers; "2A" of an old scan counts as 2 */
export const endorsementNumberOf = (s: string | number | null | undefined): number =>
  parseInt(String(s ?? '').replace(/^\D+/, ''), 10) || 0

export const nextEndorsementNumber = (known: number[]): number => Math.max(0, ...known) + 1

/** Something to write on the page */
export function endorsementProblem(page: EndorsementPage): string {
  const { lead, blocks } = endorsementBody(page)
  if (!lead && !blocks.length) return 'Choose what changes, or write the text'
  if (page.dates.some((d) => !d.date)) return 'Enter the effective date'
  if (page.cancel && page.premium && !page.premium.isReturn)
    return 'A cancellation gives a premium back: choose Return premium'
  if (page.starts.some((s) => !s.name.trim() || !s.role.trim()))
    return 'Each new company needs its name and its role'
  const open = /\{\w+\}/.exec(
    `${lead} ${blocks.map((b) => (b.kind === 'row' ? b.lines[0] : '')).join(' ')}`
  )
  if (open) return `The wording has ${open[0]}, which this change does not fill: correct the text`
  if (!page.vesselName.trim()) return 'The vessel name of the heading is empty'
  if (!page.cover.trim()) return 'The name of the cover is empty'
  return page.premium ? premiumProblem(page.premium) : ''
}

export function parseEndorsementPage(raw: string | null | undefined): EndorsementPage | null {
  try {
    const p = raw ? (JSON.parse(raw) as EndorsementPage) : null
    return p && Array.isArray(p.dates) && Array.isArray(p.insured) ? p : null
  } catch {
    return null
  }
}

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** An endorsement as the window saves it, one per policy */
export interface EndorsementToSave {
  /** null = a new one */
  id: string | null
  vesselPolicyId: string
  number: number
  subject: string
  page: EndorsementPage
  /** Issued before the app was used: optional, only listed */
  earlier: { number: number; subject: string; date: string }[]
}

/** Where the Word file of an endorsement goes */
export interface EndorsementFolder {
  /** null = the vessel has no policy folder yet: the user chooses one */
  folder: string | null
  /** false = made when the file is written */
  exists: boolean
  error?: string
  suggestedFolder?: string | null
  startYear: number
  /** December and no folder for that year yet: the user chooses one of these */
  askYears: number[] | null
}
