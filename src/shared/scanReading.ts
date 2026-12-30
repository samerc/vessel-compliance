// What a page of a signed scan is, from its text (OCR): the title and the reference line only,
// because the policy's own text names the blue cards, the MLC regulations and the debit advice.
// Numbers and dates count only when two readings agree (OCR takes one digit for another).

import { findDates } from './expiryDate'
import type { SignedScanType } from './signedScan'

export type ScanPageKind =
  'policy' | 'debit' | 'credit' | 'bbc' | 'wrc' | 'mlc42' | 'mlc252' | 'endorsement'

export interface ScanPageReading {
  kind: ScanPageKind | null
  /** The policy number printed on the page */
  policyNumber: string | null
  /** Of an endorsement; '' = not read, or two readings differ */
  endorsementNumber: string
  /** A debit advice that belongs to an endorsement */
  forEndorsement: boolean
  /** "Page 2 of 31" */
  pageOf: { n: number; total: number } | null
  blank: boolean
  /** Everything read, the second reading included */
  texts: string[]
}

const NUMBER = /(?<![A-Z0-9])([A-Z])\s?(\d{8})(?!\d)/
/** A policy's title that ends with its number: also a cut or mistyped one (P2600, C260000001 with a digit too many) */
const TITLE_NUMBER = /\b(?:CERTIFICATE|COVER|POLICY|REINSURANCE)\s+([A-Z])\s?(\d{4,12})\W{0,3}$/
/** "MARINE CARGO POLICY", its number further down */
const CARGO_TITLE = /^\W{0,3}(?:MARINE\s+)?CARGO\s+(?:POLICY|CERTIFICATE|COVER)\W{0,3}$/
const POLICY_NO = /\bPOLICY\s+N[O°º]?\s?[.:]*\s*([A-Z])[^\w\n]?\s?(\d{4,12})(?!\d)/i
/** Lines of a page looked at for its title (the letterhead takes the first six or so) */
const TITLE_LINES = 30

function titleOf(lines: string[]): { kind: ScanPageKind; endorsementNumber?: string } | null {
  for (let i = 0; i < Math.min(lines.length, TITLE_LINES); i++) {
    const l = lines[i]
    if (/^.{0,4}\bDEBIT\s+ADVICE\b.{0,6}$/.test(l)) return { kind: 'debit' }
    if (/^.{0,4}\bCREDIT\s+ADVICE\b.{0,20}$/.test(l)) return { kind: 'credit' }
    const end = /^.{0,4}\bENDORSEMENT\b(.{0,16})$/.exec(l)
    if (end) return { kind: 'endorsement', endorsementNumber: /\d{1,3}/.exec(end[1])?.[0] || '' }
    const ref = /[A-Z]\s?\d{8}(?:\s*-\s*\d{1,2})?\s*\/\s*(.+)$/.exec(l)?.[1] || ''
    if (/^BBC\b/.test(ref)) return { kind: 'bbc' }
    if (/^WRC\b/.test(ref)) return { kind: 'wrc' }
    const mlc = /^MLC\b/.test(ref) || /\bREGULATION\s+[24]\./.test(l)
    if (mlc && /2\.5\.2/.test(l)) return { kind: 'mlc252' }
    if (mlc && /(?<![\d.])4\.2/.test(l)) return { kind: 'mlc42' }
    if (/\bREMOVAL\s+OF\s+WRECKS?\b/.test(l)) return { kind: 'wrc' }
    if (/\bBUNKER\s+OIL\b/.test(l)) return { kind: 'bbc' }
    // "In connection with / ... Certificate P..." under a title that was not read: not a policy
    if (
      /\b(?:certificate|policy|cover|reinsurance)\b/i.test(l) &&
      (NUMBER.test(l) || TITLE_NUMBER.test(l)) &&
      l.length < 110 &&
      !/\bREF\b/.test(l)
    )
      return /connection\s+with/i.test(lines[i - 1] || '') || /connection\s+with|attached/i.test(l)
        ? null
        : { kind: 'policy' }
    if (CARGO_TITLE.test(l) && !/connection\s+with/i.test(lines[i - 1] || ''))
      return { kind: 'policy' }
  }
  return null
}

function policyNumberOf(text: string, lines: string[]): string | null {
  const m =
    NUMBER.exec(text) ||
    lines
      .slice(0, TITLE_LINES)
      .map((l) => TITLE_NUMBER.exec(l))
      .find(Boolean) ||
    POLICY_NO.exec(text)
  return m ? m[1].toUpperCase() + m[2] : null
}

/** 2 for a blue card with REF P26200001-2/BBC; 1 = the first one, or not read the same twice */
export function cardSuffixOf(page: ScanPageReading | undefined): number {
  if (!page?.kind || !['bbc', 'wrc', 'mlc42', 'mlc252'].includes(page.kind)) return 1
  const read = page.texts.map((t) =>
    Number(/[A-Z]\s?\d{8}(?:\s*-\s*(\d{1,2}))?\s*\/\s*(?:BBC|WRC|MLC)/i.exec(t)?.[1] || 1)
  )
  return read.every((n) => n === read[0]) ? read[0] || 1 : 1
}

/** `second` = another reading of the same page: the endorsement number must be the same in both */
export function readScanPage(text: string, blank = false, second?: string): ScanPageReading {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const title = titleOf(lines)
  const page = /\bPage\s+(\d{1,3})\s+of\s+(\d{1,3})\b/i.exec(text)
  let endorsementNumber = title?.endorsementNumber || ''
  if (endorsementNumber && second !== undefined) {
    const again = readScanPage(second)
    if (again.kind !== 'endorsement' || again.endorsementNumber !== endorsementNumber)
      endorsementNumber = ''
  }
  return {
    kind: title?.kind || null,
    policyNumber: policyNumberOf(text, lines),
    endorsementNumber,
    forEndorsement:
      title?.kind === 'debit' && /integral\s+part\s+of\s+(?:the\s+)?endorsement/i.test(text),
    pageOf: page ? { n: Number(page[1]), total: Number(page[2]) } : null,
    blank: blank && !title,
    texts: second === undefined ? [text] : [text, second]
  }
}

export interface ScanGroup {
  /** First page, 0-based; the group ends where the next one starts */
  start: number
  kind: ScanPageKind | 'blank' | null
  endorsementNumber: string
}

/** The same policy number but for one misread digit, or for one that is cut short */
export function nearNumber(a: string, b: string): boolean {
  if (a[0] !== b[0]) return false
  if (a.length !== b.length) return a.startsWith(b) || b.startsWith(a) || nearLong(a, b)
  return [...a].filter((c, i) => c !== b[i]).length <= 1
}
/** One digit typed twice or too many: C262012345 and C26212345 */
function nearLong(a: string, b: string): boolean {
  const [l, s] = a.length > b.length ? [a, b] : [b, a]
  return l.length === s.length + 1 && [...l].some((_, i) => l.slice(0, i) + l.slice(i + 1) === s)
}

/** Another policy starts here: a different number that is not a misread of the one before */
function otherPolicy(a: string | null, p: ScanPageReading): boolean {
  if (!a || !p.policyNumber || a === p.policyNumber) return false
  return !nearNumber(a, p.policyNumber) || p.pageOf?.n === 1
}

const signs = (p: ScanPageReading): boolean =>
  p.texts.some((t) => /\bDrawn\s+up\s+in\s+Duplicate\b/i.test(t))

/** The documents of a scan. A page without a title stays with the one before only as "Page 2 of 4" */
export function groupScanPages(pages: ScanPageReading[]): ScanGroup[] {
  const groups: ScanGroup[] = []
  const debits = (own: ScanPageReading): number =>
    pages.filter(
      (p) =>
        p.kind === 'debit' &&
        (!p.policyNumber || !own.policyNumber || nearNumber(p.policyNumber, own.policyNumber))
    ).length
  /** Policy number of the document being followed */
  let number: string | null = null
  pages.forEach((p, i) => {
    const last = groups[groups.length - 1]
    // An endorsement's debit advice next to the policy's would get the same file name
    const kind = p.blank ? 'blank' : p.forEndorsement && debits(p) > 1 ? null : p.kind
    if (last && last.kind !== 'blank' && !kind && p.pageOf && p.pageOf.n > 1) return
    // An endorsement's second page has no title: it ends with the signatures the first one lacks
    if (
      last?.kind === 'endorsement' &&
      !kind &&
      !p.policyNumber &&
      signs(p) &&
      !signs(pages[i - 1])
    )
      return
    if (last && last.kind === kind && !otherPolicy(number, p)) {
      // Two advices or two blue cards in a row are copies: each on its own, to leave one out
      if (!kind || kind === 'policy' || kind === 'blank' || (p.pageOf?.n || 1) > 1) return
      if (last.endorsementNumber === p.endorsementNumber && (p.pageOf?.n || 1) > 1) return
    }
    groups.push({
      start: i,
      kind,
      endorsementNumber: p.endorsementNumber
    })
    number = p.policyNumber
  })
  return groups
}

/** The documents of a scan with added PDFs: a new document starts with each file (`starts`) */
export function groupJoinedPages(pages: ScanPageReading[], starts: number[]): ScanGroup[] {
  const from = [0, ...starts].filter((s, i, l) => s < pages.length && l.indexOf(s) === i)
  return from.flatMap((s, i) =>
    groupScanPages(pages.slice(s, from[i + 1])).map((g) => ({ ...g, start: g.start + s }))
  )
}

/** The type in the settings for a kind of page: by its id, else by its name */
export function typeForKind(
  types: SignedScanType[],
  kind: ScanPageKind | null
): SignedScanType | null {
  if (!kind) return null
  if (kind === 'policy' || kind === 'endorsement') return types.find((t) => t.kind === kind) || null
  const name: Record<typeof kind, RegExp> = {
    debit: /debit/i,
    credit: /credit/i,
    bbc: /\bBBC\b|bunker/i,
    wrc: /\bWRC\b|wreck/i,
    mlc42: /4\.2/,
    mlc252: /2\.5\.2/
  }
  const docs = types.filter((t) => t.kind === 'document')
  return docs.find((t) => t.id === kind) || docs.find((t) => name[kind].test(t.name)) || null
}

/** Pages that show another policy number than the record's, with the number they show */
export function otherPolicyNumbers(
  pages: ScanPageReading[],
  recordNumber: string
): { number: string; pages: number[] }[] {
  const own = /^[A-Z]\d{6,}/.exec(recordNumber.replace(/\s/g, '').toUpperCase())?.[0]
  if (!own) return []
  const isOwn = new RegExp(`${own}(?!\\d)`)
  const m = new Map<string, number[]>()
  const odd = pages.map((p) =>
    p.policyNumber && !p.texts.some((t) => isOwn.test(t.replace(/[^\S\n]/g, '').toUpperCase()))
      ? p.policyNumber
      : null
  )
  const pagesWith = (n: string): number => odd.filter((x) => x === n).length
  odd.forEach((n, i) => {
    if (!n) return
    // One digit off a number that several pages show: a misread of it
    const same = odd.find(
      (o): o is string =>
        !!o &&
        o.length === n.length &&
        pagesWith(o) > pagesWith(n) &&
        [...o].filter((c, k) => c !== n[k]).length === 1
    )
    m.set(same || n, [...(m.get(same || n) || []), i + 1])
  })
  return [...m].map(([number, pp]) => ({ number, pages: pp }))
}

/** A value read the same way at least twice, when no other was; null otherwise */
export function agreed(values: (string | null)[]): string | null {
  const n = new Map<string, number>()
  for (const v of values) if (v) n.set(v, (n.get(v) || 0) + 1)
  const twice = [...n].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])
  if (!twice.length || (twice[1] && twice[1][1] === twice[0][1])) return null
  return twice[0][0]
}

function periodOf(text: string): string | null {
  const dates = findDates(text)
  const after = (word: RegExp, from: number): (typeof dates)[number] | undefined =>
    dates.find((d) => d.at >= from && word.test(text.slice(Math.max(0, d.at - 12), d.at)))
  const a = after(/\bFrom\b[\s:]*$/i, 0)
  const b = a && after(/\bTo\b[\s:]*$/i, a.end)
  return a && b && b.at - a.end < 160 && b.date > a.date ? `${a.date}|${b.date}` : null
}

const CURRENCY = '(US\\$|USD|EUR|€|GBP|£)'
function premiumOf(text: string): string | null {
  const m =
    new RegExp(`^\\W{0,3}PREMIUM\\s+${CURRENCY}\\s?([\\d,]+(?:\\.\\d\\d)?)(?![\\d,])`, 'm').exec(
      text
    ) ||
    new RegExp(`Premium\\s+(?:of\\s+)?${CURRENCY}\\s?([\\d,]+(?:\\.\\d\\d)?)\\s+shall\\s+be`).exec(
      text
    )
  // 40,000 or 40000: a comma in another place is a misread
  if (!m || !/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d\d)?$/.test(m[2])) return null
  const cur = /US/.test(m[1]) ? 'USD' : /EUR|€/.test(m[1]) ? 'EUR' : 'GBP'
  const n = Number(m[2].replace(/,/g, ''))
  return n > 0 ? `${n}|${cur}` : null
}

/** "50000|USD": the yearly premium a pro-rata premium comes from */
function annualPremiumOf(text: string): string | null {
  const m = new RegExp(
    `Pro[-\\s]{0,2}Rata\\W{0,3}(?:of\\s+)?${CURRENCY}\\s?([\\d,]+(?:\\.\\d\\d)?)\\s*per\\s+(?:annum|year)`,
    'i'
  ).exec(text)
  if (!m || !/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d\d)?$/.test(m[2])) return null
  const cur = /US/i.test(m[1]) ? 'USD' : /EUR|€/i.test(m[1]) ? 'EUR' : 'GBP'
  const n = Number(m[2].replace(/,/g, ''))
  return n > 0 ? `${n}|${cur}` : null
}

function instalmentsOf(text: string): string | null {
  const dates = findDates(text)
  const near = (re: RegExp): string[] =>
    dates.filter((d) => re.test(text.slice(Math.max(0, d.at - 40), d.at))).map((d) => d.date)
  let list = near(/Instal+ments?\s+(?:due|payable)(?:\s+on)?[\s:]*$/i)
  if (!list.length) list = near(/\bpayment\s+due[\s:]*$/i).slice(0, 1)
  if (!list.length) list = near(/\bshall\s+be\s+payable\s+(?:in\s+full\s+)?on[\s:]*$/i).slice(0, 1)
  return list.length && list.every((d, i) => !i || d > list[i - 1]) ? list.join('|') : null
}

export interface ScanValues {
  inception: string | null
  end: string | null
  premium: number | null
  currency: string | null
  /** Due dates of the premium */
  instalments: string[]
  /** The policy speaks of an increased value: its premium may be the total of two */
  increasedValue: boolean
  /** "(Pro-Rata USD 50,000 per annum)" beside the premium of a policy shorter than a year */
  annualPremium: number | null
}

/** Period, premium and due dates, from the policy and its debit advice (never the credit advice) */
export function readScanValues(pages: ScanPageReading[]): ScanValues {
  const texts = (kinds: ScanPageKind[]): string[] =>
    pages
      .filter((p) => p.kind && kinds.includes(p.kind) && !p.forEndorsement)
      .flatMap((p) => p.texts)
  const money = texts(['policy', 'debit'])
  // Blue cards alone may be re-issued ones (change of flag, of owner): not the policy's period
  const period = !money.length
    ? undefined
    : agreed(texts(['policy', 'debit', 'bbc', 'wrc', 'mlc42', 'mlc252']).map(periodOf))?.split('|')
  const premium = agreed(money.map(premiumOf))?.split('|')
  const annual = agreed(money.map(annualPremiumOf))?.split('|')
  return {
    inception: period?.[0] || null,
    end: period?.[1] || null,
    premium: premium ? Number(premium[0]) : null,
    currency: premium?.[1] || null,
    instalments: agreed(money.map(instalmentsOf))?.split('|') || [],
    increasedValue: money.some((t) => /\bincreased\s+value\b/i.test(t)),
    annualPremium: annual && annual[1] === premium?.[1] ? Number(annual[0]) : null
  }
}

/** A policy page with amounts a new record takes: read twice, like the debit advice */
export function hasPolicyValues(text: string): boolean {
  return /\b(?:INSURED\s+VALUE|AGREED\s+INSURED|SUM\s+INSURED|LIMIT\s+OF\s+LIABILITY|OUR\s+ORDER)\b|No\s+Claims?\s+Bonus/.test(
    text
  )
}
