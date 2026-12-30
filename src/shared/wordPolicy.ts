// A policy written by hand in Word: what its files say (policy, advices, blue cards, endorsements)
// and whether they agree with each other. One file can hold several papers: an endorsement with its
// debit and credit advices behind it. See also wordPolicyCheck.ts (vessel, quotation).

import { sameCompany, wordsToNumber } from './scanPolicies'
import { assuredLines, imosOf, type ScannedAssured } from './scanVessel'

export interface WordFile {
  name: string
  path: string
  /** ISO date and time of the last save */
  modified: string
  headers: string
  body: string
}

/** A file of the vessel's folder, by its name */
export interface WordPaper {
  name: string
  path: string
  /** "2026", '' = beside the year folders */
  folder: string
  modified: string
  /** The policy number its name starts with */
  number: string
}

export type WordKind = 'policy' | 'debit' | 'credit' | 'endorsement' | 'card' | 'other'

export interface WordPart {
  file: string
  kind: WordKind
  /** "Debit Advice", "Endorsement 2", "Blue card (BBC)" */
  title: string
  endorsement: number | null
  /** The policy numbers and vessels it names, each once */
  numbers: string[]
  vessels: string[]
  text: string
}

export interface Instalment {
  date: string
  amount: number | null
}

export interface CheckLine {
  /** diff = wrong or not the same; look = to read again; ok = the same */
  level: 'diff' | 'look' | 'ok'
  group: 'papers' | 'vessel' | 'insured' | 'period' | 'money' | 'cover'
  label: string
  /** The paper it is in */
  where: string
  /** What the Word file says, and what it should say or what it was compared with */
  says: string
  expected: string
}

export interface WordPolicyFolder {
  /** null = the vessel has none yet */
  folder: string | null
  papers: WordPaper[]
  /** Where was looked: the vessel's folder ('') and its newest years */
  looked?: string[]
  /** Word files there whose names do not start with a policy number */
  others?: string[]
  suggestedFolder?: string | null
}

/** One check of a policy's papers, kept on the vessel */
export interface WordPolicyCheck {
  id: string
  vesselId: string
  policyNumber: string
  quotationId: string | null
  quotationRef: string
  files: { name: string; modified: string }[]
  /** What was not the same */
  lines: CheckLine[]
  /** Those the user said are right as they are (lineKey) */
  accepted: string[]
  checkedBy: string
  checkedAt: string
}
export type WordPolicyCheckToSave = Omit<WordPolicyCheck, 'id' | 'checkedBy' | 'checkedAt'> & {
  /** Given = the same check, with what was marked right as it is */
  id?: string
}

export const lineKey = (l: CheckLine): string => [l.label, l.where, l.says, l.expected].join('|')

/** "P2621": a draft whose serial is still to be given (year and office only) */
const START = '2[1-9]2\\d'
const NUMBER = new RegExp(`\\b(?:([HPWFCRYL])\\s?(2\\d{7,9})|([HPWFCRYL])(${START}))\\b`, 'gi')
export const isDraftNumber = (n: string): boolean => new RegExp(`^[A-Z]${START}$`).test(n)
/** The same policy, checked before under its unfinished number */
export const samePolicyNumber = (earlier: string, now: string): boolean =>
  earlier === now || (isDraftNumber(earlier) && now.startsWith(earlier))
const CUR = '(?:US\\s?\\$|USD|EUR|€|GBP|£)'
const AMOUNT = `${CUR}\\s*(\\d[\\d,]*(?:\\.\\d+)?)`
const MONTHS =
  'january february march april may june july august september october november december'.split(' ')
export const DATE = `(?:${MONTHS.join('|')})[,.]?\\s*\\d{1,2}(?:st|nd|rd|th)?[,.]?\\s*\\d{4}`

export const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
export const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const unique = (l: string[]): string[] => [...new Set(l)]

/** "December 21, 2026" -> 2026-12-21; '' = not a date */
export function isoDate(s: string): string {
  const m = /([a-z]+)[,.]?\s*(\d{1,2})\D{0,4}(\d{4})/i.exec(s)
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0
  if (!m || !month) return ''
  const iso = `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00Z`)
  return !isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : ''
}
export const dmy = (iso: string): string => iso.split('-').reverse().join('/')
export const toNumber = (s: string): number => Number(s.replace(/,/g, ''))
export const money = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Not the files Word keeps while a document is open */
export const isWordFile = (name: string): boolean => /\.docx?$/i.test(name) && !/^[~.]/.test(name)

/** "H26210239 - Example - Debit Advice.doc" -> H26210239, a draft "P2621- Example.doc" -> P2621 */
export function numberInName(name: string): string {
  const m = new RegExp(`^\\s*([HPWFCRYL])\\s?(2\\d{6,9}|${START})(?!\\d)`, 'i').exec(name)
  return m ? m[1].toUpperCase() + m[2] : ''
}

const vesselsIn = (text: string): string[] =>
  unique(
    [...text.matchAll(/\bM[/.]?[VTY]\b[.:]?\s+["“]?([^\n\t,;"”“()]{2,60})/g)].map((m) =>
      flat(m[1])
        .replace(/\s+(?:as|is|and|has|shall|with|from|to|at|be|only)\b.*$/, '')
        .replace(/[\s.:-]+$/, '')
        .toUpperCase()
    )
  ).filter((n) => /[A-Z]/.test(n))

const numbersIn = (text: string): string[] =>
  unique([...text.matchAll(NUMBER)].map((m) => (m[1] || m[3]).toUpperCase() + (m[2] || m[4])))

/** The papers in a file, in their order */
export function partsOf(file: WordFile): WordPart[] {
  const text = file.body.replace(/\r/g, '\n')
  const starts: { at: number; kind: WordKind; title: string; endorsement: number | null }[] = []
  const title =
    /^[ \t]*(?:(DEBIT|CREDIT)[ \t]+ADVICE|ENDORSEMENT[ \t]+N\s?[°ºo.]*[ \t]*(\d{1,2}))[ \t]*$/gim
  for (const m of text.matchAll(title)) {
    const before = starts[starts.length - 1]
    if (m[1]) {
      const kind = m[1].toLowerCase() as 'debit' | 'credit'
      starts.push({
        at: m.index,
        kind,
        title: kind === 'debit' ? 'Debit Advice' : 'Credit Advice',
        endorsement: before?.endorsement ?? null
      })
    }
    // "In connection with / Endorsement N° 2" is the advice's own heading
    else if (!before || before.kind === 'endorsement' || m.index - before.at > 200)
      starts.push({
        at: m.index,
        kind: 'endorsement',
        title: `Endorsement ${Number(m[2])}`,
        endorsement: Number(m[2])
      })
  }
  if (starts.length === 0) {
    const top = text.slice(0, 1500)
    // A P&I policy speaks of MLC and certificates too, but only a policy has this heading
    const heading = /^[ \t]*INSURED VESSEL[ \t:]*(?:\t|$)/m.test(text)
    const card =
      /\bREF\b[^\n]*\d\s*\/\s*(?:BBC|WRC|MLC)\b/i.test(top) ||
      (!heading &&
        /\b(?:BUNKERS|WRECK|MARITIME\s+LABOUR|MLC)\b/i.test(top) &&
        /DISTINCTIVE\s+NUMBER|CERTIFICATE\s+(?:FURNISHED|OF)/i.test(text))
    const policy = /^[ \t]*INSURED VESSEL\b|^[ \t]*THE INSURED\b/im.test(text) && !card
    starts.push({
      at: 0,
      kind: card ? 'card' : policy ? 'policy' : 'other',
      title: card ? cardTitle(file.name, text) : policy ? 'Policy' : 'Other paper',
      endorsement: null
    })
  }
  return starts.map((s, i) => {
    const from = i === 0 ? 0 : s.at
    const own = text.slice(from, starts[i + 1]?.at)
    // The policy's own number and vessel are in the header, beside older ones that do not print
    const all = s.kind === 'policy' ? `${file.headers}\n${own}` : own
    return {
      file: file.name,
      kind: s.kind,
      title: s.title,
      endorsement: s.endorsement,
      numbers: numbersIn(all),
      vessels: vesselsIn(all),
      text: own
    }
  })
}

const CARD_REF =
  /\b[HPWFCRYL]\s?2\d{3,9}(?:\s*-\s*(\d{1,2}))?\s*\/\s*(BBC|WRC|MLC)\b[^\n\d]*(2\.5\.2|4\.2)?/i
/** "REF: P26200001-2/MLC REG 4.2": the type as in the app, and 2 */
export function cardRef(text: string): { cardType: string; suffix: number } | null {
  const m = CARD_REF.exec(text)
  if (!m) return null
  const kind = m[2].toUpperCase()
  const cardType = kind === 'MLC' ? (m[3] ? `MLC${m[3]}` : '') : kind
  return cardType ? { cardType, suffix: Number(m[1] || 1) } : null
}

function cardTitle(name: string, text: string): string {
  const ref = cardRef(text)
  if (ref) return `Blue card ${ref.cardType.replace('MLC', 'MLC ')}`
  const s = `${name}\n${text.slice(0, 600)}`
  const kind = /MLC\D{0,4}2\.?5/i.test(name)
    ? 'MLC 2.5.2'
    : /MLC\D{0,4}4\.?2/i.test(name)
      ? 'MLC 4.2'
      : /\bWRC\b|WRECK/i.test(s)
        ? 'WRC'
        : 'BBC'
  return `Blue card ${kind}`
}

/** The lines behind a title of the left column, up to the next one */
export function sectionOf(text: string, title: RegExp): string {
  const lines = text.split('\n')
  const at = lines.findIndex((l) => title.test(l))
  if (at < 0) return ''
  const next = lines.findIndex(
    (l, i) =>
      i > at && /^[A-Z][A-Z&'’/ -]{5,}(?=\t|\s*$)/.test(l) && !/^(?:VALUE|CLAUSE|BONUS)\b/.test(l)
  )
  return lines.slice(at, next < 0 ? undefined : next).join('\n')
}

/** The insured, with a company and the next one's name on one line taken apart */
export function insuredOf(text: string): ScannedAssured[] {
  const m = /^[ \t]*(?:\w[ \t]+)?(?:ORIGINAL\s+)?INSURED\b(?!\s*(?:VESSEL|VALUE))[ \t:]*/m.exec(
    text
  )
  const from = m
    ? m.index + m[0].length
    : // An endorsement names them under the vessel, without a title
      (/^[ \t]*M[/.]?[VTY]\b.*\n/m.exec(text)?.index ?? -1)
  if (from < 0) return []
  let rest = text.slice(from)
  if (!m) rest = rest.slice(rest.indexOf('\n') + 1)
  const lines = rest
    .split('\n')
    .slice(0, 40)
    .flatMap((l) => l.split(/(?<=["”’'])\s*\t+\s*(?=[A-Z])|\t{4,}(?!\s*["“”'‘’]?\s*as\b)/i))
    .map(flat)
    .filter(Boolean)
  return assuredLines(lines, true).map((a) => ({
    ...a,
    name: a.name.replace(/\s*\(\d{1,3}\s?%\)/, '')
  }))
}

export function periodIn(text: string): { from: string; to: string } | null {
  const m = new RegExp(
    `\\bPERIOD\\b[\\s\\S]{0,30}?From\\W*(${DATE})[\\s\\S]{0,120}?\\bTo\\W*(${DATE})`,
    'i'
  ).exec(text)
  const from = m && isoDate(m[1])
  const to = m && isoDate(m[2])
  return from && to ? { from, to } : null
}

/** "1st Instalment due December 28, 2026   US$6,055.27" */
export function instalmentsIn(text: string): Instalment[] {
  const re = new RegExp(
    `\\b\\d{1,2}\\s*(?:st|nd|rd|th)\\s+Instal\\w*[^\\n]{0,24}?(${DATE})(?:[^\\n\\d]{0,20}?${AMOUNT})?`,
    'gi'
  )
  return [...text.matchAll(re)].map((m) => ({
    date: isoDate(m[1]),
    amount: m[2] ? toNumber(m[2]) : null
  }))
}

/** The part of the premium that is not given back: "25%", "instalment 1", "the premium"; '' = none */
export function nonRefundableOf(text: string): string {
  const found = text.split('\n').flatMap((l) => {
    // "The first instalment is deemed to be non-refundable", under or beside its line
    const m = /^(.*?)non[\s-]?refundable/i.exec(l)
    if (!m) return []
    const percent = /(\d+(?:\.\d+)?)\s*%/.exec(m[1])
    if (percent) return [`${Number(percent[1])}%`]
    const no = /\b(\d{1,2})\s*(?:st|nd|rd|th)\s+Instal/i.exec(m[1])
    if (no) return [`instalment ${no[1]}`]
    if (/\bfirst\s+instal/i.test(m[1])) return ['instalment 1']
    return /premium/i.test(m[1]) || !m[1].trim() ? ['the premium'] : []
  })
  // One payment is the whole premium
  const alone = instalmentsIn(text).length < 2 && !/\b2nd\s+Instal/i.test(text)
  return unique(found.map((f) => (alone && f === 'instalment 1' ? 'the premium' : f)))
    .sort()
    .join(', ')
}

const COUNTS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ')
/** "in four Instalments" -> 4 */
export function instalmentCount(text: string): number | null {
  const m = /\bin\s+(?:(\d{1,2})|([a-z]+))\s*(?:\(\d+\)\s*)?(?:equal\s+)?Instal/i.exec(text)
  if (!m) return null
  const n = m[1] ? Number(m[1]) : COUNTS.indexOf(m[2].toLowerCase()) + 1
  return n || null
}

/** The amount behind a label, on its line or the next */
export function amountOf(text: string, label: RegExp): number | null {
  const m = new RegExp(`${label.source}[^\\d\\n]{0,40}?${AMOUNT}`, 'im').exec(text)
  return m ? toNumber(m[1]) : null
}

/** "US$ 89,300 per annum" */
export function annualOf(text: string): number | null {
  const m = new RegExp(
    `pro[\\s-]*rata[^\\d\\n]{0,30}?${AMOUNT}\\s*(?:\\/-)?\\s*(?:per|/)`,
    'i'
  ).exec(text)
  return m ? toNumber(m[1]) : null
}

/** Amounts written in words that are not the figures before them */
export function wrongWords(text: string): { figures: string; words: string }[] {
  const re = new RegExp(`(${AMOUNT})\\s*\\(([A-Za-z][^()\\n]{6,170}?)\\)`, 'g')
  return [...text.matchAll(re)].flatMap((m) => {
    if (!/\b(?:hundred|thousand|million)\b/i.test(m[3])) return []
    const cents = /(?:and|&)?\s*(\d{1,2})\s*\/\s*100/i.exec(m[3])
    const words = m[3]
      .replace(/(?:(?:and|&)\s*)?\d{1,2}\s*\/\s*100/i, ' ')
      .replace(
        /\b(?:US|U\.S\.|United States)?\s*Dollars?\b|\bEuros?\b|\bPounds?\b|\bSterling\b/gi,
        ' '
      )
      .replace(/\bonly\b/gi, ' ')
      .replace(/[^A-Za-z\s-]/g, ' ')
      .trim()
    const n = wordsToNumber(words)
    if (n === null) return []
    const said = n + (cents ? Number(cents[1]) / 100 : 0)
    const figures = toNumber(m[2])
    // Without the cents in words, the figures may still have them
    const same = cents ? Math.abs(said - figures) < 0.005 : Math.floor(figures) === said
    return same ? [] : [{ figures: flat(m[1]), words: flat(m[3]) }]
  })
}

const dayCount = (a: string, b: string): number =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export const whereOf = (p: WordPart): string =>
  p.endorsement && p.kind !== 'endorsement' ? `${p.title} of endorsement ${p.endorsement}` : p.title

const headersOf = (p: WordPolicy, part: WordPart): string =>
  p.files.find((f) => f.name === part.file)?.headers || ''

const who = (a: ScannedAssured): string => `${a.name}${a.role ? ` as ${a.role}` : ''}`

export interface WordPolicy {
  /** The number of the files' names */
  number: string
  files: WordFile[]
  parts: WordPart[]
}

/** The papers of a folder by policy: the newest file of each paper, by the number in its name */
export function policiesOf(files: WordFile[]): WordPolicy[] {
  const by = new Map<string, WordFile[]>()
  for (const f of files) {
    const n = numberInName(f.name)
    if (n) by.set(n, [...(by.get(n) || []), f])
  }
  return [...by].map(([number, own]) => {
    const parts = own.flatMap(partsOf)
    // A blue card with -2 replaces the one before: only the last of a type is valid
    const last = (p: WordPart): boolean => {
      const ref = p.kind === 'card' && cardRef(p.text)
      if (!ref) return true
      return !parts.some((o) => {
        const other = o.kind === 'card' && cardRef(o.text)
        return other && other.cardType === ref.cardType && other.suffix > ref.suffix
      })
    }
    return { number, files: own, parts: parts.filter(last) }
  })
}

/** "JWLA033 and JWLA035": a war policy names one list of areas, everywhere; '' = one or none */
export function twoAreaLists(text: string): string {
  const lists = unique(
    [...text.matchAll(/JWLA\s*-?\s*0*(\d+)/gi)].map((m) => `JWLA${m[1].padStart(3, '0')}`)
  )
  return lists.length > 1 ? lists.sort().join(' and ') : ''
}

/** Policies written in Word are asked to be checked since this day, not the older ones */
export const CHECKS_SINCE = '2026-12-31'

/** Where a Word policy stands with its check before signing */
export interface WordCheckState {
  number: string
  /** changed = saved in Word after the check; open = the check left something to correct */
  state: 'never' | 'changed' | 'open' | 'ok'
  checkedBy: string
  /** yyyy-mm-dd hh:mm */
  checkedAt: string
  /** What was left to correct */
  left: number
}

/** `checks` = the vessel's, the last one first */
export function checkStateOf(
  number: string,
  papers: Pick<WordPaper, 'name' | 'modified'>[],
  checks: Pick<
    WordPolicyCheck,
    'policyNumber' | 'files' | 'lines' | 'accepted' | 'checkedBy' | 'checkedAt'
  >[]
): WordCheckState {
  const last =
    checks.find((c) => c.policyNumber === number) ||
    checks.find((c) => samePolicyNumber(c.policyNumber, number))
  if (!last) return { number, state: 'never', checkedBy: '', checkedAt: '', left: 0 }
  const left = last.lines.filter(
    (l) => l.level === 'diff' && !last.accepted.includes(lineKey(l))
  ).length
  // Checked as a draft, it was changed since: it has its number now
  const changed =
    last.policyNumber !== number ||
    papers.some((p) => last.files.some((f) => f.name === p.name && f.modified < p.modified))
  return {
    number,
    state: changed ? 'changed' : left > 0 ? 'open' : 'ok',
    checkedBy: last.checkedBy,
    checkedAt: last.checkedAt,
    left
  }
}

/** The policy itself, by the name of its file: not an advice, a blue card or an endorsement */
export const isPolicyPaper = (name: string): boolean =>
  !/\badvice\b|\bend(?:orsement|r|t)?\b|\b(?:BBC|WRC|MLC|LOU|COF)\b|blue\s*card|declaration|invoice/i.test(
    name
  )

/** In words, without the number; '' = nothing to say */
export function checkStateText(s: WordCheckState): string {
  const when = `on ${dmy(s.checkedAt.slice(0, 10))}${s.checkedBy ? ` by ${s.checkedBy}` : ''}`
  if (s.state === 'never') return 'not checked before signing yet'
  if (s.state === 'changed') return `changed in Word after it was checked ${when}`
  if (s.state === 'open')
    return `${s.left === 1 ? '1 thing' : `${s.left} things`} left to correct from the check ${when}`
  return ''
}

/** Whether the papers of one policy agree with each other */
export function checkPapers(p: WordPolicy, vesselName: string): CheckLine[] {
  const out: CheckLine[] = []
  const add = (
    level: CheckLine['level'],
    group: CheckLine['group'],
    label: string,
    where: string,
    says: string,
    expected: string
  ): void => {
    if (!out.some((o) => o.label === label && o.where === where && o.says === says))
      out.push({ level, group, label, where, says, expected })
  }
  const policy = p.parts.find((x) => x.kind === 'policy')
  const main = policy || p.parts[0]
  const name = vesselName.toUpperCase()
  if (isDraftNumber(p.number))
    add(
      'look',
      'papers',
      'Policy number',
      'The papers',
      p.number,
      'the full number, before signing'
    )

  for (const part of p.parts) {
    const where = whereOf(part)
    if (part.kind === 'other') continue
    // Its own number must be there; another one of the same cover is left from an older paper
    const others = part.numbers.filter((n) => n !== p.number)
    if (part.kind !== 'card' && !part.numbers.includes(p.number)) {
      // The first header is the one that prints; it may have the number without some digits
      const printed =
        part.kind === 'policy' &&
        /\b(?:COVER|CERTIFICATE|POLICY)\s+([A-Z]\s?\d+)/i.exec(headersOf(p, part))
      add(
        'diff',
        'papers',
        'Policy number',
        where,
        (printed && printed[1].toUpperCase()) || others.join(', ') || 'none',
        p.number
      )
    } else if (part.kind !== 'policy' || others.some((n) => part.text.toUpperCase().includes(n)))
      for (const n of others.filter((x) => x[0] === p.number[0]))
        add('diff', 'papers', 'Another policy number', where, n, p.number)
    const inText = vesselsIn(part.text)
    const here = part.vessels.some((v) => plain(v) === plain(name))
    if (part.vessels.length > 0 && !here)
      add('diff', 'papers', 'Vessel name', where, part.vessels.join(', '), name)
    else
      for (const v of inText)
        if (!plain(v).startsWith(plain(name)))
          add('diff', 'papers', 'Another vessel name', where, v, name)
    for (const w of wrongWords(part.text))
      add('diff', 'money', 'Amount in words', where, w.words, w.figures)
  }

  const imos = unique(p.parts.flatMap((x) => imosOf(x.text)))
  if (imos.length > 1)
    add('diff', 'vessel', 'IMO number', 'The papers', imos.join(', '), 'one number')

  if (policy) {
    const insured = insuredOf(policy.text)
    for (const part of p.parts.filter(
      (x) => (x.kind === 'debit' || x.kind === 'credit') && !x.endorsement
    )) {
      const where = whereOf(part)
      const theirs = insuredOf(part.text)
      if (insured.length && theirs.length) {
        const has = (l: ScannedAssured[], a: ScannedAssured): boolean =>
          l.some((b) => sameName(a.name, b.name) && plain(a.role) === plain(b.role))
        const missing = insured.filter((a) => !has(theirs, a))
        const extra = theirs.filter((a) => !has(insured, a))
        if (missing.length || extra.length)
          add(
            'diff',
            'insured',
            'Insured',
            where,
            extra.map(who).join('; ') || 'left out',
            missing.map(who).join('; ') || 'not on the policy'
          )
      }
    }
  }
  const lists = policy ? twoAreaLists(policy.text) : ''
  if (lists) add('diff', 'cover', 'List of areas (JWC)', 'Policy', lists, 'the same one everywhere')
  if (main) out.push(...checkMoney(p, main))
  // An endorsement repeats the period of the policy and takes effect in it
  const period = policy && periodIn(policy.text)
  for (const part of p.parts.filter((x) => x.kind === 'endorsement')) {
    const own = periodIn(part.text)
    const range = period || own
    const effective = isoDate(
      new RegExp(`EFFECTIVE\\s+DATE\\W*(${DATE})`, 'i').exec(part.text)?.[1] || ''
    )
    if (own && period && (own.from !== period.from || own.to !== period.to))
      add(
        'look',
        'period',
        'Period',
        whereOf(part),
        `${dmy(own.from)} to ${dmy(own.to)}`,
        `${dmy(period.from)} to ${dmy(period.to)}`
      )
    if (effective && range && (effective < range.from || effective > range.to))
      add(
        'look',
        'period',
        'Effective date',
        whereOf(part),
        dmy(effective),
        `${dmy(range.from)} to ${dmy(range.to)}`
      )
  }
  return out
}

/** The same name but for the case, the dots and the spaces; the legal form counts on paper */
export const sameName = (a: string, b: string): boolean =>
  plain(a) === plain(b) || (sameCompany(a, b) && plain(a).slice(-3) === plain(b).slice(-3))

function checkMoney(p: WordPolicy, main: WordPart): CheckLine[] {
  const out: CheckLine[] = []
  const add = (l: Omit<CheckLine, 'level'> & { level?: CheckLine['level'] }): void => {
    out.push({ level: 'diff', ...l })
  }
  const debit = p.parts.find((x) => x.kind === 'debit' && !x.endorsement)
  const credits = p.parts.filter((x) => x.kind === 'credit' && !x.endorsement)
  const period = periodIn(main.text)
  if (main.kind === 'policy') {
    if (!period)
      add({
        level: 'look',
        group: 'period',
        label: 'Period',
        where: 'Policy',
        says: 'not read',
        expected: ''
      })
    else {
      const days = dayCount(period.from, period.to)
      const annual = debit && annualOf(debit.text)
      const says = `${dmy(period.from)} to ${dmy(period.to)}`
      if (days <= 0)
        add({
          group: 'period',
          label: 'Period',
          where: 'Policy',
          says,
          expected: 'an end after the start'
        })
      else if ((days < 364 || days > 367) && !annual)
        add({
          level: 'look',
          group: 'period',
          label: 'Period',
          where: 'Policy',
          says: `${says} (${days} days)`,
          expected: 'a year'
        })
    }
    for (const part of [debit, ...credits]) {
      const own = part && periodIn(part.text)
      if (own && period && (own.from !== period.from || own.to !== period.to))
        add({
          group: 'period',
          label: 'Period',
          where: whereOf(part),
          says: `${dmy(own.from)} to ${dmy(own.to)}`,
          expected: `${dmy(period.from)} to ${dmy(period.to)}`
        })
    }
  }
  const premiumOn = (t: string): number | null =>
    amountOf(t, /^[ \t]*(?:TOTAL\s+)?(?:DEPOSIT\s+)?PREMIUM(?!\s+PAYMENT)\b/) ??
    amountOf(t, /\bPremium\s+of\b/)
  const premium = debit ? premiumOn(debit.text) : null
  const said = main.kind === 'policy' ? amountOf(main.text, /\bPremium\s+of\b/) : null
  if (premium && said && Math.abs(premium - said) >= 0.005)
    add({
      group: 'money',
      label: 'Premium',
      where: 'Debit Advice',
      says: money(premium),
      expected: `${money(said)} on the policy`
    })
  const total = premium || said
  const annual = debit && annualOf(debit.text)
  if (annual && total && period) {
    const days = dayCount(period.from, period.to)
    const due = (annual * days) / 365
    if (Math.abs(due - total) > (annual / 365) * 1.5 + 1)
      add({
        level: 'look',
        group: 'money',
        label: 'Pro-rata premium',
        where: 'Debit Advice',
        says: money(total),
        expected: `${money(due)} (${money(annual)} for ${days} days)`
      })
  }

  const dates = (l: Instalment[]): string => l.map((i) => dmy(i.date) || '?').join(', ')
  const onPolicy = main.kind === 'policy' ? instalmentsIn(main.text) : []
  for (const part of [main.kind === 'policy' ? main : undefined, debit, ...credits]) {
    if (!part) continue
    const where = whereOf(part)
    const list = instalmentsIn(part.text)
    const count = instalmentCount(part.text)
    if (count && list.length > 1 && count !== list.length)
      add({
        group: 'money',
        label: 'Number of instalments',
        where,
        says: `${count} in words`,
        expected: `${list.length} listed`
      })
    const numbers = [
      ...part.text.matchAll(/^\s*(\d{1,2})\s*(?:st|nd|rd|th)\s+Instal\w*\s+due\b([^\n]*)/gim)
    ]
    if (part.kind === 'policy' && numbers.some((m, i) => Number(m[1]) !== i + 1))
      add({
        group: 'money',
        label: 'Numbers of the instalments',
        where,
        says: numbers.map((m) => m[1]).join(', '),
        expected: numbers.map((_, i) => i + 1).join(', ')
      })
    if (part.kind === 'policy' && numbers.some((m) => !/\b20\d\d\b/.test(m[2])))
      add({
        group: 'money',
        label: 'Date without its year',
        where,
        says: flat(numbers.find((m) => !/\b20\d\d\b/.test(m[2]))?.[0] || ''),
        expected: ''
      })
    if (list.some((x, i) => i > 0 && x.date && list[i - 1].date && x.date <= list[i - 1].date))
      add({
        group: 'money',
        label: 'Order of the instalments',
        where,
        says: dates(list),
        expected: 'one after the other'
      })
    if (period && list.some((x) => x.date && x.date > period.to))
      add({
        group: 'money',
        label: 'Instalments after the period',
        where,
        says: dates(list),
        expected: `until ${dmy(period.to)}`
      })
    const kept = part.kind === 'debit' && main.kind === 'policy' ? nonRefundableOf(part.text) : ''
    const agreed = part.kind === 'debit' && main.kind === 'policy' ? nonRefundableOf(main.text) : ''
    if (kept !== agreed)
      add({
        // Some advices leave it to the policy
        level: kept ? 'diff' : 'look',
        group: 'money',
        label: 'Non-refundable part',
        where,
        says: kept || 'nothing said',
        expected: `${agreed || 'nothing said'} on the policy`
      })
    if (part !== main && onPolicy.length && list.length && dates(list) !== dates(onPolicy))
      add({
        group: 'money',
        label: 'Dates of the instalments',
        where,
        says: dates(list),
        expected: `${dates(onPolicy)} on the policy`
      })
    const amounts = list.map((x) => x.amount)
    const whole =
      part.kind === 'credit'
        ? amountOf(part.text, /\b(?:CREDIT\s+AMOUNT|CREDIT\s+PREMIUM|AMOUNT)\b/)
        : total
    if (whole && amounts.length > 1 && amounts.every((a) => a !== null)) {
      const sum = amounts.reduce<number>((s, a) => s + (a || 0), 0)
      if (Math.abs(sum - whole) > 0.05)
        add({
          group: 'money',
          label: 'Total of the instalments',
          where,
          says: money(sum),
          expected: money(whole)
        })
    }
    if (part.kind === 'credit') {
      const m = /\bBeing\s+(\d{1,2}(?:\.\d+)?)\s*%/i.exec(part.text)
      const base = new RegExp(`\\bon\\b[^\\d\\n]{0,40}?${AMOUNT}`, 'i').exec(part.text)
      if (base && total && Math.abs(toNumber(base[1]) - total) >= 0.005)
        add({
          group: 'money',
          label: 'Premium of the commission',
          where,
          says: money(toNumber(base[1])),
          expected: money(total)
        })
      if (m && base && whole) {
        const due = (toNumber(base[1]) * Number(m[1])) / 100
        if (Math.abs(due - whole) > 0.05)
          add({
            group: 'money',
            label: 'Commission',
            where,
            says: money(whole),
            expected: `${money(due)} (${m[1]}% of ${base[1]})`
          })
      }
    }
  }
  return out
}
