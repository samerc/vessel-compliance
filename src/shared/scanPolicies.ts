// One scan can hold several policies of a vessel (Hull, P&I, War signed together). Which pages
// belong to which policy, and what a new policy record can take from its pages. A value counts
// when two readings agree, or when the amount in figures is the one written in words behind it.

import type { ScanGroup, ScanPageReading } from './scanReading'
import { agreed, nearNumber } from './scanReading'
import { validImo } from './scanVessel'

export interface ScanPolicy {
  number: string
  /** Seen in one reading only: to be checked */
  unsure: boolean
  /** First pages of its documents */
  starts: number[]
}

/** The policies of a scan with their documents; `known` = policy numbers of the vessel */
export function policiesOfScan(
  pages: ScanPageReading[],
  groups: ScanGroup[],
  known: string[] = []
): ScanPolicy[] {
  const knownSet = new Set(known.map(plainNumber))
  const pagesOf = (i: number): ScanPageReading[] =>
    pages.slice(groups[i].start, groups[i + 1]?.start ?? pages.length)
  // How often each number was read; a page read twice counts twice when both agree
  const seen = new Map<string, number>()
  for (const p of pages)
    if (p.policyNumber) {
      const again = p.texts.filter((t) =>
        t
          .replace(/[^\S\n]/g, '')
          .toUpperCase()
          .includes(p.policyNumber as string)
      ).length
      seen.set(p.policyNumber, (seen.get(p.policyNumber) || 0) + Math.max(1, again))
    }
  const weight = (n: string): number =>
    (knownSet.has(n) ? 1000 : 0) + (/^[A-Z]\d{8}$/.test(n) ? 100 : 0) + (seen.get(n) || 0)
  const best = (ns: string[]): string => [...ns].sort((a, b) => weight(b) - weight(a))[0]

  const clusters: { numbers: string[]; groups: number[]; hasPolicy: boolean }[] = []
  const loose: number[] = []
  groups.forEach((g, i) => {
    if (g.kind === 'blank') return
    const ns = pagesOf(i).flatMap((p) => (p.policyNumber ? [p.policyNumber] : []))
    if (!ns.length) {
      loose.push(i)
      return
    }
    const n = best(ns)
    const isPolicy = g.kind === 'policy'
    // A policy's own page 1 with another number is another policy, however close the numbers are
    const own = clusters.find((c) => c.numbers.includes(n))
    const near = clusters.find(
      (c) =>
        c.numbers.some((x) => nearNumber(x, n)) &&
        !(isPolicy && c.hasPolicy && (seen.get(n) || 0) > 1)
    )
    const c = own || near
    if (c) {
      c.numbers.push(...ns)
      c.groups.push(i)
      c.hasPolicy ||= isPolicy
    } else clusters.push({ numbers: ns, groups: [i], hasPolicy: isPolicy })
  })
  // An advice or a blue card with a mistyped number belongs to the policy of the same letter
  const policies = clusters.filter((c) => c.hasPolicy)
  const out = clusters.filter((c) => {
    if (c.hasPolicy) return true
    const same = policies.filter((p) => best(p.numbers)[0] === best(c.numbers)[0])
    if (same.length !== 1) return true
    same[0].groups.push(...c.groups)
    return false
  })
  // Pages without a number go with the document before them
  for (const i of loose) {
    const before = out
      .flatMap((c) => c.groups.map((g) => ({ c, g })))
      .sort((a, b) => a.g - b.g)
      .reduce<{ c: (typeof out)[number]; g: number } | undefined>(
        (last, x) => (x.g < i || !last ? x : last),
        undefined
      )
    before?.c.groups.push(i)
  }
  return out
    .map((c) => {
      const number = best(c.numbers)
      return {
        number,
        unsure: !knownSet.has(number) && (seen.get(number) || 0) < 2,
        starts: c.groups.sort((a, b) => a - b).map((i) => groups[i].start)
      }
    })
    .sort((a, b) => a.starts[0] - b.starts[0])
}

export const plainNumber = (n: string | null | undefined): string =>
  String(n || '')
    .replace(/\s/g, '')
    .toUpperCase()

/** The cover (policy type code) of a policy: from its number, else from the wording (R, Y, L) */
export function coverOf(number: string, pages: ScanPageReading[]): string {
  const letter = plainNumber(number)[0] || ''
  if ('HPWFC'.includes(letter) && letter) return letter
  const text = pages
    .filter((p) => p.kind && p.kind !== 'credit')
    .flatMap((p) => p.texts)
    .join('\n')
  const count = (re: RegExp): number => (text.match(re) || []).length
  const scores: [string, number][] = [
    ['L', count(/\bloss\s+of\s+hire\b/gi)],
    ['W', count(/\bwar\s+risks?\s+(?:cover|certificate|policy|facultative|reinsurance)/gi)],
    ['P', count(/\bprotection\s+(?:and|&)\s+indemnity\b/gi)],
    ['H', count(/\bmarine\s+hull\b|\bhull\s+(?:cover|terms|policy)\b|\bhull\s*&\s*machinery\b/gi)]
  ]
  const top = scores.sort((a, b) => b[1] - a[1])[0]
  return top[1] > 0 ? top[0] : letter === 'Y' ? 'H' : letter === 'L' ? 'L' : ''
}

const UNITS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' '
  )
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')

/** "Two Million Five Hundred Thousand" -> 2500000; null when a word is not a number */
export function wordsToNumber(s: string): number | null {
  let total = 0
  let part = 0
  let any = false
  for (const w of s
    .toLowerCase()
    .split(/[\s-]+/)
    .filter((x) => x && x !== 'and' && x !== 'only')) {
    const u = UNITS.indexOf(w)
    const t = TENS.indexOf(w)
    if (u >= 0) part += u
    else if (t >= 0) part += (t + 2) * 10
    else if (w === 'hundred') part *= 100
    else if (w === 'thousand' || w === 'million' || w === 'billion') {
      total += part * { thousand: 1e3, million: 1e6, billion: 1e9 }[w]
      part = 0
    } else return null
    any = true
  }
  return any ? total + part : null
}

const CUR = '(?:US\\s?\\$|USD|EUR|€|GBP|£)'
const AMOUNT = `${CUR}\\s?([\\d,]+)(?:\\.00)?(?![\\d,])`

function toAmount(s: string): number | null {
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(s)) return null
  return Number(s.replace(/,/g, '')) || null
}

/** The amount after a label: right by its words, else by two readings */
function amountAfter(texts: string[], label: string): number | null {
  const re = new RegExp(`${label}\\W{0,4}${AMOUNT}\\s*(?:\\(([^)]{5,160})\\))?`)
  const read = texts.flatMap((t) => {
    const m = re.exec(t)
    const n = m && toAmount(m[1])
    if (!m || !n) return []
    const words = m[2]?.replace(/^\s*(?:US\s+Dollars?|Euros?|EURO|Pounds?(?:\s+Sterling)?)\s+/i, '')
    return [{ n, sure: !!words && wordsToNumber(words) === n }]
  })
  const sure = new Set(read.filter((r) => r.sure).map((r) => r.n))
  if (sure.size === 1) return [...sure][0]
  if (sure.size > 1) return null
  const twice = agreed(read.map((r) => String(r.n)))
  return twice ? Number(twice) : null
}

const PI_RISKS = 17

/** The office's coverage code from the numbers of the P&I risks insured; null = no known one */
export function piCoverage(risks: number[]): string | null {
  const key = risks.join(',')
  if (key === '1,5,7') return 'Restricted'
  if (key === '1,5,6,7') return 'Restricted + Cargo'
  const missing = Array.from({ length: PI_RISKS }, (_, i) => i + 1).filter(
    (n) => !risks.includes(n)
  )
  if (!missing.length) return 'Full'
  return missing.length <= 4 ? `Full (Ex. ${missing.join('-')})` : null
}

/** "1,5,7": the risks listed on a P&I certificate; null unless the whole list is on the page */
function piRisksOf(text: string): string | null {
  const list = /Risks\s+Insured\s*:?([\s\S]*?)(?:\n\W*Excluding\b|\n\W*J[HL]\s?20\d\d)/i.exec(
    text
  )?.[1]
  if (!list) return null
  const n = [...list.matchAll(/^\W{0,4}Section\s*B\s*C[l1I|]{1,2}\s?[.,]?\s*(\d{1,2})\b/gim)].map(
    (m) => Number(m[1])
  )
  return n.length && n.every((x, i) => x <= PI_RISKS && (!i || x > n[i - 1])) ? n.join(',') : null
}

export interface ScanPolicyDetails {
  /** Hull: agreed / insured value; War: sum insured */
  insuredValue: number | null
  ivValue: number | null
  limitOfLiability: number | null
  deductible: number | null
  /** Institute clause number, "UCB" behind it for "unless caused by": 280UCB */
  hullClause: string | null
  /** P&I: Full, Restricted, Full (Ex. 6-13-14)... */
  piCoverage: string | null
  ncb: string | null
  ourShare: string | null
  /** The broker or customer named on the pages ("c/o ...", "REINSURED ...") */
  customer: string | null
}

/** What the policy's own pages say beyond the period and the premium */
export function readPolicyDetails(pages: ScanPageReading[]): ScanPolicyDetails {
  const texts = pages.filter((p) => p.kind === 'policy').flatMap((p) => p.texts)
  // The debit advice repeats the customer
  const all = pages.filter((p) => p.kind === 'policy' || p.kind === 'debit').flatMap((p) => p.texts)
  const twice = (re: RegExp, from = texts): string | null =>
    agreed(from.map((t) => re.exec(t)?.slice(1).find(Boolean)?.replace(/\s+/g, ' ').trim() || null))
  const clause = twice(/Institute\s+Time\s+Clauses[^\n]{0,30}?C[L1I]\.?\s?(?:N[°ºo]\s?)?(\d{3})\b/i)
  const ucb =
    texts.filter((t) =>
      /Institute\s+Time\s+Clauses[\s\S]{0,200}?free\s+of\s+particular\s+average[\s\S]{0,90}?unless\s+caused\s+by/i.test(
        t
      )
    ).length >= 2
  const share = twice(/\bOUR\s+ORDER\W{0,3}(\d{1,3}(?:\.\d{1,2})?)\s?%/)
  const ncb = twice(
    /No\s+Claims?\s+Bonus\s+of\s+(\d{1,2}(?:\.\d{1,2})?)\s?%|\b(\d{1,2}(?:\.\d{1,2})?)\s?%\s+(?:Upfront\s+)?No\s+Claims?\s+Bonus/i
  )
  const deductible = twice(
    new RegExp(`12\\.\\d\\W{1,3}Deductible\\s+(?:of\\s+)?${CUR}\\s?([\\d,]+)(?![\\d,])`, 'i')
  )
  const risks = agreed(texts.map(piRisksOf))
  const customer =
    twice(/^\W{0,3}c\/o\s+(.{4,80})$/m, all) || twice(/^\W{0,3}REINSURED\s+(.{4,80})$/m, all)
  return {
    insuredValue: amountAfter(
      texts,
      '\\b(?:AGREED\\s+INSURED(?:\\s+VALUE)?|INSURED\\s+VALUE|AGREED\\s+VALUE|SUM\\s+INSURED)\\b'
    ),
    ivValue: amountAfter(texts, '\\bINCREASED\\s+VALUE\\b'),
    limitOfLiability: amountAfter(texts, '\\bLIMIT\\s+OF\\s+LIABILITY\\b'),
    deductible: deductible ? toAmount(deductible) : null,
    hullClause: clause ? clause + (ucb ? 'UCB' : '') : null,
    piCoverage: risks ? piCoverage(risks.split(',').map(Number)) : null,
    ncb: ncb ? `${ncb}%` : null,
    ourShare: share && Number(share) > 0 && Number(share) <= 100 ? `${share}%` : null,
    customer: customer ? customer.replace(/[\s,;.]+$/, '') : null
  }
}

/**
 * Whether a policy's pages are of this vessel, '' = they are. Its IMO number decides; without it
 * its name. Another valid IMO number on two readings = another vessel. Checked per policy: in one
 * PDF the papers of the right vessel must not hide those of another one.
 */
export function vesselProblem(
  pages: ScanPageReading[],
  /** `former` = names it had: the page of a rename shows the old one */
  vessel: { name: string; imo: string | null; former?: string[] }
): string {
  const texts = pages.flatMap((p) => p.texts)
  const own = String(vessel.imo || '').replace(/\D/g, '')
  const found = texts.flatMap((t) =>
    [...t.matchAll(/\bIMO\b[^\d]{0,14}?(\d(?: ?\d){6})(?! ?\d)/gi)]
      .map((m) => m[1].replace(/ /g, ''))
      .filter(validImo)
  )
  if (own && found.includes(own)) return ''
  const other = agreed(found)
  if (other && own)
    return `These pages show IMO ${other}, but ${vessel.name} is IMO ${own}. Check that it is the right vessel.`
  const words = (t: string): string =>
    ` ${t
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim()} `
  const names = [vessel.name, ...(vessel.former || [])].map(words).filter((n) => n.trim())
  if (names.some((n) => texts.some((t) => words(t).includes(n)))) return ''
  return other
    ? `These pages show IMO ${other} and not the name ${vessel.name}. Check that it is the right vessel.`
    : `${vessel.name} was not found on these pages. Check that it is the right vessel.`
}

/** Whether two company names are the same but for the case, the dots and the legal form */
export function sameCompany(a: string, b: string): boolean {
  const plain = (s: string): string =>
    s
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/\./g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\b(?:ltd|limited|inc|incorporated|sa|sal|sarl|llc|co|company|corp|wll)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  return plain(a).length > 2 && plain(a) === plain(b)
}

export type ScanValueKey =
  | 'inception'
  | 'end'
  | 'premium'
  | 'ivPremium'
  | 'value'
  | 'ivValue'
  | 'limit'
  | 'deductible'
  | 'coverage'
  | 'ncb'
  | 'share'

/** Which value of the scan a field of the policy type takes; null = none is read for it */
export function scanKeyOf(field: { name: string; fieldType: string }): ScanValueKey | null {
  const n = field.name
  if (field.fieldType === 'date') {
    if (/inception|start/i.test(n)) return 'inception'
    return /\b(?:end|expiry|expiration)\b/i.test(n) ? 'end' : null
  }
  if (field.fieldType === 'amount') {
    const iv = /\bIV\b|increased/i.test(n)
    if (/premium/i.test(n)) return iv ? 'ivPremium' : 'premium'
    if (/\bvalue\b|sum\s+insured/i.test(n)) return iv ? 'ivValue' : 'value'
    if (/limit\s+of\s+liability/i.test(n)) return 'limit'
    return /^deductible$/i.test(n.trim()) ? 'deductible' : null
  }
  if (field.fieldType !== 'text') return null
  if (/coverage\s+code/i.test(n)) return 'coverage'
  if (/^NCB$/i.test(n.trim())) return 'ncb'
  return /our\s+share/i.test(n) ? 'share' : null
}
