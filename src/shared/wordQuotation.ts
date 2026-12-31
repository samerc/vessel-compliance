// A policy written by hand in Word held against its quotation. Both are read as text and compared
// line by line: what the policy says and the quotation does not, what it left out, and the figures.

import type { CheckLine, Instalment } from './wordPolicy'
import {
  amountOf,
  annualOf,
  dmy,
  flat,
  instalmentsIn,
  isoDate,
  money,
  nonRefundableOf,
  periodIn,
  toNumber
} from './wordPolicy'
import { parsePeriodStart } from './periodText'

type Section =
  | 'conditions'
  | 'trading'
  | 'warranties'
  | 'deductibles'
  | 'exclusions'
  | 'subjectivities'
  | 'other'
  | 'skip'

const LABELS: Record<Exclude<Section, 'skip'>, string> = {
  conditions: 'Conditions',
  trading: 'Trading warranty',
  warranties: 'Warranties',
  deductibles: 'Deductibles',
  exclusions: 'Exclusions',
  subjectivities: 'Subjectivities',
  other: 'Other terms'
}

interface Clause {
  section: Exclude<Section, 'skip'>
  text: string
}

/** The section a title of the left column opens; null = not a title */
function sectionFor(title: string): Section | null {
  const t = title.toUpperCase()
  if (/^(?:EXPRESS\s+)?WARRANTIES$/.test(t)) return 'warranties'
  if (/^(?:TERMS\s+AND\s+)?CONDITIONS$/.test(t)) return 'conditions'
  if (/^TRADING\b/.test(t)) return 'trading'
  if (/^DEDUCTIBLES?$/.test(t)) return 'deductibles'
  if (/^EXCLUSIONS?$/.test(t)) return 'exclusions'
  if (/^SUBJECTIVIT/.test(t)) return 'subjectivities'
  if (
    /^(?:INSURED|AGREED|INCREASED|SUM\s+INSURED|VALUE|LIMIT|PERIOD|CLASS|INTEREST|SANCTION|AND\s+EXCLUSION|CLAUSE|PREMIUM|CONDITION\s+PRECEDENT|IMPORTANT|THE\s+INSUR|UPFRONT|NO\s+CLAIM|BONUS|OUR\s+ORDER|INFORMATION|VIA\s+ENDORSEMENT|BROKER)/.test(
      t
    )
  )
    return 'skip'
  return null
}

/** Printed on every policy and quotation, or told by another check */
const STANDARD =
  /^(?:in the event of any breach|the insurer may in its sole|cancel cover provided|continue the policy|note\b|the (?:following|below) documents|failure to supply|for their respective|under no circumstances|compliance with this clause|any outstanding premium|in consideration|the said vessel|drawn up|warranted insured vessel classed (?!and)|al-bahriah (?:protection|hull)|when one incident|in any collision|condition survey to be issued as per attached)/i

/** The clauses of a policy or a quotation, each on its line */
export function clausesOf(text: string): Clause[] {
  const out: Clause[] = []
  let section: Section = 'skip'
  for (const raw of text.split('\n')) {
    let line = raw
    const m = /^\s{0,2}([A-Za-z][A-Za-z&'’()/ -]{3,45}?)(?=\t|\s*$)/.exec(raw)
    const next =
      m && (m[1] === m[1].toUpperCase() || /\t/.test(raw)) ? sectionFor(flat(m[1])) : null
    if (m && next) {
      section = next
      line = raw.slice(m[0].length)
    }
    if (section === 'skip') continue
    const t = flat(line)
      .replace(/^(?:[-–•.]\s*)+/, '')
      .replace(/^\(?(?:\d{1,2}|[a-z])[).]\s*/i, '')
      .trim()
    if (t.length < 12 || STANDARD.test(t)) continue
    out.push({ section, text: t })
  }
  return out
}

/** The words of a clause, written one way: "US$100,000" and "USD 100,000", "7th of October" */
function wordsOf(s: string): string[] {
  return (
    s
      .toLowerCase()
      // "Including General Average Absorption Clause" is that clause
      .replace(/^\W*including\s+/, '')
      // British or American: labour / labor, organisation / organization
      .replace(/\b(lab|harb|col|hon|neighb|endeav|fav|vap|behavi)our/g, '$1or')
      .replace(/(\w{3})is(e[ds]?|ing|ations?)\b/g, '$1iz$2')
      .replace(/us\s?\$|\busd\b/g, ' usd ')
      .replace(/€|\beur\b|\beuros?\b/g, ' eur ')
      .replace(/(\d),(?=\d{3})/g, '$1')
      .replace(/(\d)\.00\b/g, '$1')
      .replace(/(\d+)(?:st|nd|rd|th)\b/g, '$1')
      .replace(/\bone third\b(?:\s*\(1\/3\))?|\b1\/3(?:rd)?\b/g, ' third ')
      .replace(/\((?:m\/v|previously)[^)]*\)/g, ' ')
      // "2 c" and "2c", "JH2005/46" and "JH 2005/046"
      .replace(/(\d)(?=[a-z])|([a-z])(?=\d)/g, '$1$2 ')
      .replace(/\b0+(?=\d)/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .split(' ')
      .map((w) => (w.length > 3 ? w.replace(/s$/, '') : w))
      .filter(
        (w) =>
          w &&
          !/^(?:the|of|a|an|and|or|to|be|is|as|per|in|by|for|on|any|all|up|whichever|greater|maximum|respect)$/.test(
            w
          )
      )
  )
}

/** How much of `a` is in `b`, 0 to 1 */
function shareOf(a: string[], b: Set<string>): number {
  return a.length ? a.filter((w) => b.has(w)).length / a.length : 1
}
function likeness(a: string[], b: string[]): number {
  const left = new Map<string, number>()
  for (const w of b) left.set(w, (left.get(w) || 0) + 1)
  let both = 0
  for (const w of a) {
    const n = left.get(w) || 0
    if (n) {
      both++
      left.set(w, n - 1)
    }
  }
  return a.length + b.length ? (2 * both) / (a.length + b.length) : 0
}
/** The words of `a` that are not in `b`, one for one */
function leftOver(a: string[], b: string[]): string[] {
  const rest = [...b]
  return a.filter((w) => {
    const i = rest.indexOf(w)
    if (i >= 0) rest.splice(i, 1)
    return i < 0
  })
}
/** Those words as they are written in the clause: "Registry", not "registry" */
function asWritten(text: string, words: string[]): string {
  const left = [...words]
  const out = text.split(/\s+/).flatMap((raw) => {
    const mine = wordsOf(raw).filter((w) => left.includes(w))
    if (!mine.length) return []
    mine.forEach((w) => left.splice(left.indexOf(w), 1))
    return [raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')]
  })
  return [...out, ...left].map((w) => `“${w}”`).join(', ')
}
/** One of these more or less turns a clause around: "Warranted no hot works" */
const TURNS =
  /^(?:not?|nor|never|none|without|except|unless|only|exclu\w*|exten\w*|inclu\w*|delet\w*|waive\w*|before|after|prior)$/
const pairs = (w: string[]): string[] => w.slice(1).map((x, i) => `${w[i]} ${x}`)

const COUNTRY_LIST = /^excluding\s+([A-Z][^;:]{2,200}?)[.,\s]*$/i
/** "Excluding Iran, Israel." -> the names; null = a clause, not a list */
function countriesOf(t: string): string[] | null {
  const m = COUNTRY_LIST.exec(t)
  if (!m || m[1].split(' ').length > 40) return null
  const names = m[1]
    .split(/\s*[,.]\s*(?:and\s+)?|\s+and\s+|\s*&\s*/)
    .map((x) => x.trim())
    .filter(Boolean)
  return names.every((n) => n.split(' ').length <= 4 && /^[A-Z]/.test(n)) ? names : null
}

export function compareClauses(policy: string, quotation: string): CheckLine[] {
  const out: CheckLine[] = []
  const mine = clausesOf(policy)
  const theirs = clausesOf(quotation)
  const push = (
    level: CheckLine['level'],
    c: Clause,
    what: string,
    says: string,
    expected: string
  ): void => {
    out.push({
      level,
      group: 'cover',
      label: `${LABELS[c.section]}: ${what}`,
      where: 'Policy',
      says,
      expected
    })
  }

  // The excluded countries, whatever their order and their lines
  const lists = (l: Clause[]): string[] =>
    l.filter((c) => c.section === 'trading').flatMap((c) => countriesOf(c.text) || [])
  const [a, b] = [lists(mine), lists(theirs)]
  const key = (s: string): string => wordsOf(s).join(' ')
  if (b.length > 0) {
    // Two names without their comma ("Russia North Korea") are still both there
    const joined = ` ${a.map(key).join(' ')} `
    const gone = b.filter((x) => !joined.includes(` ${key(x)} `))
    const extra = a.filter((x) =>
      b.reduce((left, y) => left.replace(` ${key(y)} `, ' '), ` ${key(x)} `).trim()
    )
    if (extra.length || gone.length)
      out.push({
        level: 'diff',
        group: 'cover',
        label: 'Excluded countries',
        where: 'Policy',
        says: extra.length ? `also ${[...new Set(extra)].join(', ')}` : '',
        expected: gone.length ? `also ${[...new Set(gone)].join(', ')}` : ''
      })
    else
      out.push({
        level: 'ok',
        group: 'cover',
        label: 'Excluded countries',
        where: 'Policy',
        says: [...new Set(a)].join(', '),
        expected: ''
      })
  }
  const text = (l: Clause[]): Clause[] => l.filter((c) => !countriesOf(c.text))
  const [p, q] = [text(mine), text(theirs)]
  const allP = new Set(pairs(p.flatMap((c) => wordsOf(c.text))))
  const allQ = new Set(pairs(q.flatMap((c) => wordsOf(c.text))))
  const best = (c: Clause, l: Clause[]): { c: Clause; n: number } | null => {
    const w = wordsOf(c.text)
    return l
      .map((x) => ({ c: x, n: likeness(w, wordsOf(x.text)) }))
      .reduce<{ c: Clause; n: number } | null>((m, x) => (!m || x.n > m.n ? x : m), null)
  }
  const used = new Set<Clause>()
  /** Clause by clause: what one has and the other has not */
  const small: { clause: string; mine: string; theirs: string; asked: boolean }[] = []
  const received: string[] = []
  const added: string[] = []
  for (const c of p) {
    const w = wordsOf(c.text)
    const hit = best(c, q)
    const same = hit && hit.n >= 0.6 ? hit : null
    if (same) used.add(same.c)
    const their = same ? wordsOf(same.c.text) : []
    // Without the s of "Owner's"
    const [more, less] = (same ? [leftOver(w, their), leftOver(their, w)] : [[], []]).map((l) =>
      l.filter((x) => x !== 's')
    )
    const nums = more.filter((x) => /\d/.test(x))
    const theirNums = less.filter((x) => /\d/.test(x))
    // Clauses cut in other places are not one beside the other: then its pairs of words tell
    const turned =
      same && same.n >= 0.85
        ? [...more, ...less].some((x) => TURNS.test(x))
        : pairs(w).some((x) => !allQ.has(x) && x.split(' ').some((y) => TURNS.test(y)))
    if (same && nums.length > 0 && theirNums.length > 0)
      push('diff', c, 'other figures', c.text, same.c.text)
    else if ((same && same.n >= 0.85) || shareOf(pairs(w), allQ) >= 0.85) {
      if (turned) push('look', c, 'a word changes the meaning', c.text, same?.c.text || '')
      else {
        push('ok', c, 'the same', c.text, '')
        if (same && same.n >= 0.85 && more.length + less.length > 0)
          small.push({
            clause: c.text.length > 70 ? `${c.text.slice(0, 70)}...` : c.text.replace(/[.:]$/, ''),
            mine: asWritten(c.text, more),
            theirs: asWritten(same.c.text, less),
            asked: [c, same.c].some((x) => x.section === 'subjectivities')
          })
      }
    } else if (same)
      push(
        c.section === 'subjectivities' ? 'ok' : 'look',
        c,
        'worded differently',
        c.text,
        same.c.text
      )
    else if (c.section === 'subjectivities') added.push(c.text)
    else push('look', c, 'not in the quotation', c.text, '')
  }
  for (const c of q) {
    if (used.has(c) || shareOf(pairs(wordsOf(c.text)), allP) >= 0.8) continue
    const hit = best(c, p)
    if (hit && hit.n >= 0.6) continue
    if (c.section === 'subjectivities') received.push(c.text)
    // One that comes by endorsement is not in the policy itself
    else push(/\(via endorsement\)\W*$/i.test(c.text) ? 'look' : 'diff', c, 'left out', '', c.text)
  }
  for (const asked of [false, true]) {
    const list = small.filter((x) => x.asked === asked)
    const lines = (of: (x: (typeof small)[number]) => string): string =>
      list.map((x, i) => `${list.length > 1 ? `${i + 1}. ` : ''}${of(x)}`).join('\n')
    if (list.length > 0)
      out.push({
        level: 'look',
        group: 'cover',
        label: asked ? 'Subjectivities: small differences' : 'Small differences in the words',
        where: 'Policy',
        says: lines((x) => `${x.clause}: ${x.mine || 'not there'}`),
        expected: lines((x) => x.theirs || 'not there')
      })
  }
  // Those received before the policy is written are left out on purpose
  if (received.length > 0 || added.length > 0)
    out.push({
      level: 'look',
      group: 'cover',
      label: 'Subjectivities',
      where: 'Policy',
      says: added.length > 0 ? `also ${added.join('\n')}` : '',
      expected: received.length > 0 ? `also ${received.join('\n')}` : ''
    })
  return out
}

/** "within 120 days of inception": 30 days are a month, as on a policy of the app */
function dueAfter(start: string, days: number): string {
  const d = new Date(`${start}T00:00:00Z`)
  if (days % 30 === 0) {
    const day = d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + days / 30)
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    d.setUTCDate(Math.min(day, last))
  } else d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const allAmounts = (text: string): number[] =>
  [
    ...text
      .replace(/\(\s*previously[^)]*\)/gi, '')
      .matchAll(/(?:US\s?\$|USD|EUR|€|GBP|£)\s*(\d[\d,]*(?:\.\d+)?)/g)
  ].map((m) => toNumber(m[1]))

/** From a title of the quotation up to the next one it has */
function quotationPart(text: string, title: RegExp, end: RegExp): string {
  const at = title.exec(text)
  if (!at) return ''
  const rest = text.slice(at.index)
  const stop = end.exec(rest.slice(at[0].length))
  return stop ? rest.slice(0, at[0].length + stop.index) : rest
}

/**
 * A fleet's quotation as it stands for one vessel: without the clauses under "M/V ANOTHER:", the
 * lines ending in "(M/V ANOTHER)", and the values and premiums of the others and of them all.
 */
export function quotationForVessel(text: string, vessel: string, fleet: string[]): string {
  const norm = (x: string): string =>
    ` ${x
      .toUpperCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()} `
  const own = norm(vessel)
  const names = fleet.map(norm)
  const named = (x: string): boolean => names.some((n) => norm(x).includes(n))
  const isOwn = (x: string): boolean => norm(x).includes(own)
  let skip = false
  return text
    .split('\n')
    .flatMap((raw) => {
      if (!raw.trim()) {
        skip = false
        return [raw]
      }
      // The title of the section stays, whatever becomes of its first line
      const title = /^\s{0,2}[A-Za-z][A-Za-z&'’()/ -]{3,45}\t(?=\S)/.exec(raw)?.[0] || ''
      const section = title && sectionFor(flat(title)) ? title : ''
      const line = raw.slice(section.length)
      const gone = section ? [section] : []
      if (section) skip = false
      const heading = /^\s*(.+?):\s*$/.exec(line)?.[1]
      if (heading && (/^(?:M\/V|All vessels)\b/i.test(heading) || names.includes(norm(heading)))) {
        const except = /\bexcept\b(.*)/i.exec(heading)?.[1]
        skip = except !== undefined ? isOwn(except) : named(heading) && !isOwn(heading)
        return gone
      }
      if (skip) return gone
      const cells = line.split('\t').map((c) => c.trim())
      if (cells.length > 1 && allAmounts(line).length > 0) {
        if (/^total$/i.test(cells[0])) return gone
        if (names.includes(norm(cells[0])) && norm(cells[0]) !== own) return gone
      }
      const last = /\(([^()]*)\)\W*$/.exec(line)?.[1]
      if (!last || !named(last)) return [raw]
      return isOwn(last) ? [raw.replace(/\s*\([^()]*\)(?=\W*$)/, '')] : gone
    })
    .join('\n')
}

/** The premium of a policy, and its insured value or limit */
export const amountsOf = (
  policy: string,
  debit: string
): { premium: number | null; value: number | null } => ({
  premium:
    amountOf(policy, /\bPremium\s+of\b/) ??
    amountOf(debit, /^[ \t]*(?:TOTAL\s+)?(?:DEPOSIT\s+)?PREMIUM(?!\s+PAYMENT)\b/),
  value: amountOf(
    policy,
    /^[ \t]*(?:AGREED\s+INSURED|INSURED\s+VALUE|AGREED\s+VALUE|SUM\s+INSURED|LIMIT\s+OF\s+LIABILITY)\b/
  )
})

/** When the quotation says the cover starts */
export function startOfQuotation(text: string): string | null {
  const line = /^Period\s+([^\n]+)/im.exec(text)?.[1] || ''
  return parsePeriodStart(line) || isoDate(line) || null
}

export interface QuotationMoney {
  /** Payable, else as it is; more than one when it gives a choice */
  premiums: number[]
  /** Before the discounts, when they were taken off */
  technical: number[]
  dueDays: number[]
  values: number[]
}

export function moneyOfQuotation(text: string): QuotationMoney {
  const part = quotationPart(
    text,
    /^Premium Payment[^\n]*/im,
    /^(?:Premium shall be payable|Information|IMPORTANT NOTICE)\b/im
  )
  const lines = part.split('\n')
  const payable = lines.filter((l) => /payable\s+premium/i.test(l)).flatMap(allAmounts)
  const technical = lines.filter((l) => /technical\s+premium/i.test(l)).flatMap(allAmounts)
  return {
    premiums: payable.length ? payable : allAmounts(part),
    technical: payable.length ? technical : [],
    dueDays: [
      ...text.matchAll(
        /\bInstal\w+\s+(?:within\s+(\d{1,3})\s+days\s+of|prior(?:\s+to)?|at|on)\s+inception/gi
      )
    ].map((m) => Number(m[1] || 0)),
    values: allAmounts(
      quotationPart(
        text,
        /^(?:Agreed Insured Value|Insured Value|Sum Insured|Limit of Liability)[^\n]*/im,
        /^(?:Period|Conditions)\b/im
      )
    )
  }
}

export function compareMoney(policy: string, debit: string, quotation: string): CheckLine[] {
  const out: CheckLine[] = []
  const q = moneyOfQuotation(quotation)
  // A premium is rounded to divide into its instalments
  const near = (l: number[], n: number): boolean => l.some((x) => Math.abs(x - n) <= 3)
  const add = (
    same: boolean,
    label: string,
    says: string,
    expected: string,
    group: CheckLine['group'] = 'money',
    level: CheckLine['level'] = 'diff'
  ): void => {
    out.push({ level: same ? 'ok' : level, group, label, where: 'Policy', says, expected })
  }
  const { premium, value } = amountsOf(policy, debit)
  const annual = annualOf(debit) ?? annualOf(policy)
  if (premium && q.premiums.length > 0) {
    const n = annual || premium
    const label = annual ? 'Premium for the year' : 'Premium'
    const before = !near(q.premiums, n) && near(q.technical, n)
    add(
      near(q.premiums, n) || near(q.premiums, premium),
      label,
      money(n),
      `${q.premiums.map(money).join(' or ')}${before ? ' (the policy has it before the discount)' : ''}`
    )
  }
  if (value && q.values.length > 0)
    add(
      near(q.values, value) || near([q.values.reduce((s, x) => s + x, 0)], value),
      /^[ \t]*LIMIT\s+OF\s+LIABILITY/m.test(policy) ? 'Limit of liability' : 'Insured value',
      money(value),
      [...new Set(q.values)].map(money).join(' or ')
    )
  const kept = nonRefundableOf(policy)
  const quoted = nonRefundableOf(quotation)
  if (kept || quoted)
    add(
      kept === quoted,
      'Non-refundable part',
      kept || 'nothing said',
      quoted || 'nothing said',
      'money',
      quoted ? 'diff' : 'look'
    )
  const period = periodIn(policy)
  const start = startOfQuotation(quotation)
  if (period && start)
    add(start === period.from, 'Start of the period', dmy(period.from), dmy(start), 'period')
  const list: Instalment[] = instalmentsIn(policy)
  if (period && q.dueDays.length > 0 && list.length > 0 && list.every((i) => i.date)) {
    const due = q.dueDays.map((d) => dueAfter(period.from, d))
    if (due.length !== list.length)
      add(false, 'Number of instalments', String(list.length), String(due.length))
    else {
      // Some take the days as they are
      const near2 = (x: string, y: string): boolean =>
        Math.abs(Date.parse(x) - Date.parse(y)) <= 3 * 86_400_000
      add(
        due.every((d, i) => near2(d, list[i].date)),
        'Dates of the instalments',
        list.map((i) => dmy(i.date)).join(', '),
        due.map(dmy).join(', '),
        'money',
        'look'
      )
    }
  }
  // Never silent about what was not compared
  const unread = (x: [unknown, string][]): string =>
    x.flatMap(([found, what]) => (found ? [] : [what])).join(', ')
  const here = unread([
    [premium, 'premium'],
    [value, 'insured value or limit']
  ])
  const there = unread([
    [q.premiums.length, 'premium'],
    [q.values.length, 'insured value or limit'],
    [start, 'start of the period']
  ])
  if (here || there)
    out.push({
      level: 'look',
      group: 'money',
      label: 'Not compared, check by eye',
      where: 'Policy',
      says: here ? `could not read: ${here}` : 'read',
      expected: there ? `could not read in the quotation: ${there}` : 'read in the quotation'
    })
  return out
}
