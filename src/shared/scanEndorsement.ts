// What a signed endorsement changes, as the office writes it: a sentence ("the flag of the vessel
// has been changed to "Panama"") or a table (FLAG, CLASSIFICATION, REGISTERED OWNERS, INSURED...).
// The user checks every value before it is written, so a value read once is offered too; one that
// two readings show differently is left empty.

import { findDates } from './expiryDate'
import { sameCompany } from './scanPolicies'
import { assuredLines, type ScannedAssured } from './scanVessel'

export type EndorsedField =
  'name' | 'flag' | 'classification' | 'builtYear' | 'grossTonnage' | 'callSign'

export interface EndorsedCompanies {
  /** all = the list replaces the vessel's; roles = only those of the same roles; add = added to it */
  mode: 'all' | 'roles' | 'add'
  list: ScannedAssured[]
}

export interface EndorsementReading {
  /** yyyy-mm-dd, '' = not read */
  date: string
  /** Dates of their own: "January 7, 2026 ... (Class change)" */
  dates: { date: string; about: string }[]
  fields: Partial<Record<EndorsedField, string>>
  companies: EndorsedCompanies | null
  /** "X is removed from the Insured", "To delete: X as Co-assured"; role '' = whatever it is */
  removed: { name: string; role: string }[]
  /** In the office's words: "Flag & Class"; '' = not known */
  subject: string
  /** Two readings show different companies: nothing is ended without the user */
  companiesUnsure: boolean
  /** What it changes, but could not be read for certain */
  unclear: string[]
  unclearFields: EndorsedField[]
}

type Section = { head: string; lines: string[] }

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Words of the left column, by what they stand for. A heading may take two lines there */
const HEADS: [RegExp, string][] = [
  [/^(?:ORIGINAL\s+)?INSURED(?!\s+(?:VESSEL|VALUE))\b/, 'insured'],
  [/^REGISTERED\s+OWNERS?\b/, 'Registered Owners'],
  [/^OWNERS?\b/, 'Registered Owners'],
  [/^((?:TECHNICAL|COMMERCIAL|ISM|CREW|FINANCIAL)\s+)?MANAGERS?\b/, 'managers'],
  [/^OPERATORS?\b/, 'Operators'],
  [/^(?:VESSEL\W{0,3}\s?S?\s+)?FLAG\b/, 'flag'],
  [/^(?:VESSEL\W{0,3}\s?S?\s+)?CLASS(?:IFICATION)?\b/, 'classification'],
  [/^(?:VESSEL\W{0,3}\s?S?\s+)?NAME\b(?:\s+OF\s+(?:THE\s+)?VESSEL\b)?/, 'name'],
  // "INSURED VESSEL  M/V EXAMPLE, General Cargo Ship, Panama Flag, Built 1990..."
  [/^INSURED\s+VESSEL\b/, 'vessel'],
  [/^(?:YEAR\s+BUILT|BUILT)\b/, 'builtYear'],
  [/^(?:GROSS\s+)?TONNAGE\b/, 'grossTonnage'],
  [/^CALL\s+SIGN\b/, 'callSign']
]
/** The first line of a heading of two: the value starts beside it */
const FIRST_HALF: [RegExp, RegExp, string][] = [
  [/^REGISTERED\s+(?!OWNER)/, /^OWNERS?\b\s*/, 'Registered Owners'],
  [/^VESSEL\W{0,3}\s?S?\s+(?!NAME|FLAG|CLASS)(?=\S)/, /^(?:NAME)\b\s*/, 'name'],
  [/^GROSS\s+(?!TONNAGE)/, /^TONNAGE\b\s*/, 'grossTonnage']
]
/** What stands behind the table */
const END_RE =
  /^\W*(?:All\s+other\s+terms|Drawn\s+up|This\s+endorsement|It\s+is\s+further|For\s+their\s+respective|Endorsement\s+Reference|THE\s+INSURED\b.*THE\s+INSURER|(?:ADDITIONAL|AGREED|CONDITIONS?|PREMIUM|PAYMENT|SUBJECT|INCREASED|LIMIT|PERIOD|TRADING|WARRANT\w*|SUM)\b)/

/** The text under EFFECTIVE DATE, to the closing words */
function bodyOf(text: string): string[] {
  const at = text.search(/EFFECTIVE\s+DATES?\b/)
  const lines = (at >= 0 ? text.slice(at) : text).split('\n').map(flat).filter(Boolean)
  const end = lines.findIndex((l, i) => i > 0 && /^\W*(?:All\s+other\s+terms|Drawn\s+up)/i.test(l))
  return end > 0 ? lines.slice(0, end) : lines
}

function sectionsOf(lines: string[]): Section[] {
  const out: Section[] = []
  let open: Section | null = null
  let half: RegExp | null = null
  for (const l of lines) {
    if (open && half) {
      const m = half.exec(l)
      half = null
      if (m) {
        open.lines.push(l.slice(m[0].length))
        continue
      }
    }
    const first = FIRST_HALF.find(([re]) => re.test(l))
    const head = HEADS.find(([re]) => re.test(l))
    if (head) {
      const m = head[0].exec(l) as RegExpExecArray
      const role =
        head[1] === 'managers'
          ? flat(`${m[1] || ''}Managers`)
              .split(' ')
              .map((w) => (w === 'ISM' ? w : w[0] + w.slice(1).toLowerCase()))
              .join(' ')
          : head[1]
      open = { head: role, lines: [l.slice(m[0].length).replace(/^\W*[:]\s*/, '')] }
      out.push(open)
    } else if (first) {
      open = { head: first[2], lines: [l.replace(first[0], '')] }
      half = first[1]
      out.push(open)
    } else if (END_RE.test(l)) open = null
    else open?.lines.push(l)
  }
  return out.map((s) => ({ ...s, lines: s.lines.map(flat).filter(Boolean) }))
}

const unquote = (s: string): string =>
  flat(s)
    .replace(/^[\s"“”„'‘’«*:.,-]+|[\s"“”'‘’»*.,;:-]+$/g, '')
    .replace(/^the\s+(?=republic|union|commonwealth)/i, '')

const classOf = (s: string): string =>
  unquote(
    (/\bclassed\s+(?:with\s+|by\s+)?(.+?)[\s,]+and\s+that\b/i.exec(s)?.[1] || s).replace(
      /^.*\bclassed\s+(?:with\s+|by\s+)?/i,
      ''
    )
  )

const SENTENCES: [EndorsedField, RegExp][] = [
  ['flag', /\bflag\b(?:\s+state)?(?:\s+of\s+the\s+(?:insured\s+)?vessel)?/],
  [
    'classification',
    /\bclass(?:ification)?(?:\s+society)?\b(?:\s+of\s+the\s+(?:insured\s+)?vessel)?/
  ],
  [
    'name',
    /\b(?:vessel\W{0,3}s?\s+name|name\s+of\s+the\s+(?:insured\s+)?vessel|name(?=\s+(?:has|is|was)))\b/
  ],
  ['callSign', /\bcall\s+sign\b(?:\s+of\s+the\s+(?:insured\s+)?vessel(?:\s+insured)?)?/],
  [
    'builtYear',
    /\b(?:date|year)\s+(?:of\s+)?(?:built|build)\b(?:\s+of\s+the\s+(?:insured\s+)?vessel)?/
  ],
  ['grossTonnage', /\bgross\s+tonnage\b(?:\s+of\s+the\s+(?:insured\s+)?vessel)?/]
]
const CHANGED =
  '\\s+(?:has\\s+|have\\s+|is\\s+|was\\s+|are\\s+)?(?:been\\s+)?(?:hereby\\s+)?(?:changed|amended)\\s+(?:from\\s+.{2,60}?\\s+)?(?:to|into)\\s+(?:read\\s+)?(?:as\\s+)?:?\\s*(.{2,90}?)(?=["“”]|(?<!\\bSt)\\.\\s|\\.$|;|\\s+(?:with\\s+effect|instead|and\\s+that)\\b|$)'

/** A speck before the name, read as a sign */
const noSpeck = (s: string): string => s.replace(/^[^\p{L}\p{N}(]+/u, '')

/** "(100%)", "(64 shares)": not part of a company's name or address */
const noShare = (s: string): string =>
  flat(s.replace(/\(\s*\d{1,3}(?:[.,]\d+)?\s*(?:%|shares?)\s*\)/gi, ' '))

const FORM = '(?:LLC|LTD|INC|CO|CORP|LIMITED|S\\.A|COMPANY)\\b\\.?'
/** The name up to its legal form(s), then an address with a number */
const CUT_RE = new RegExp(
  `^(.{3,}?\\b${FORM}(?:[\\s,]+${FORM})*)(?:\\s*,\\s*|\\s+(?=[^,]*\\d[^,]*,))(.*\\d.*)$`,
  'i'
)

function companiesIn(section: Section): ScannedAssured[] {
  if (section.head === 'insured') {
    // "C/O ..." between two companies belongs to the address of the first, not to the end
    const last = section.lines.findLastIndex((l) => /["“”]\s*as\s/i.test(l))
    const lines = section.lines.map((l, i) => (i < last ? l.replace(/^c\/o\s+/i, 'Care of ') : l))
    return assuredLines(lines).map((a) => {
      // "EXAMPLE LTD. – Marshall Islands.": the country is no part of the name
      const place = /^(.*\b(?:ltd|inc|co|corp|llc|s\.a)\b\.?)\s*[–—-]\s*([\p{L} ]+)\W*$/iu.exec(
        a.name
      )
      return {
        ...a,
        name: noSpeck(noShare(place?.[1] || a.name)),
        address: noShare(a.address || place?.[2] || '').replace(/^Care of /, 'c/o ')
      }
    })
  }
  const [first, ...rest] = section.lines
  if (!first) return []
  // "EXAMPLE MARINE CO, 12 Harbour Street...": the address may start on the name's line
  const own = noShare(first)
  const cut = CUT_RE.exec(own)
  const role = /in\s+their\s+capacity\s+as\s+(.+?)\W*$/i.exec(rest.join(' '))?.[1]
  return [
    {
      name: noSpeck(flat(cut?.[1] || own)).replace(/[\s,;:]+$/, ''),
      role: role || section.head,
      address: noShare([cut?.[2] || '', ...rest].filter(Boolean).join(', '))
        .replace(/,?\s*in\s+their\s+capacity\s+as.*$/i, '')
        .replace(/,\s*,/g, ',')
        .replace(/[\s,.;]+$/, '')
    }
  ]
}

const ROLE_HEAD = /Owners$|Managers$|Operators$/

const DELETE_HEAD =
  /\bto\s+(?:be\s+)?(?:delete|remove)d?\b(?:\s+the\s+(?:below|following))?\s*:?\s*$/i
/** A company is taken off in words that were not understood: the user is told */
const REMOVES =
  /\b(?:delet|remov|withdr)\w+[^.]{0,80}\b(?:insured(?!\s+(?:vessel|value))|(?:co-?)?assureds?|managers?|owners?|operators?|charterers?|mortgagees?)\b|(?<!sum\s)\b(?:insured(?!\s+(?:vessel|value))|(?:co-?)?assureds?|managers?|owners?|operators?|charterers?|mortgagees?)\b[^.]{0,80}\b(?:delet|remov|withdr)(?:e|ed|ing|awn)\b/i

/** "1) To delete: ... 2) To include the below: ...": the first list apart from the rest */
function takeDeleted(lines: string[], from: number): { lines: string[]; deleted: string[] } {
  const at = lines.findIndex((l, i) => i >= from && DELETE_HEAD.test(l))
  if (at < 0) return { lines, deleted: [] }
  const next = lines.findIndex(
    (l, i) =>
      i > at && (/^\W*\d\s*[).]/.test(l) || /\bto\s+(?:include|add)\b/i.test(l) || END_RE.test(l))
  )
  const end = next < 0 ? lines.length : next
  return {
    lines: [...lines.slice(0, at), ...lines.slice(end)],
    deleted: lines.slice(at + 1, end)
  }
}

function readOnce(text: string): Omit<
  EndorsementReading,
  'subject' | 'companiesUnsure' | 'unclear' | 'unclearFields'
> & {
  removalMissed: boolean
} {
  const body = bodyOf(text)
  const starts = body.findIndex((l) => /\b(?:hereby|noted\s+and\s+agreed)\b/i.test(l))
  const { lines, deleted } = takeDeleted(body, Math.max(starts, 0))
  // The dates stand before the sentence, each with what it is of when there are several
  const top = (starts > 0 ? lines.slice(0, starts) : lines.slice(0, 4)).join(' ')
  const found = findDates(top)
  const dates = found.map((d, i) => ({
    date: d.date,
    about: /\(([^)]*\p{L}[^)]*)\)/u.exec(top.slice(d.end, found[i + 1]?.at ?? undefined))?.[1] || ''
  }))
  const fields: Partial<Record<EndorsedField, string>> = {}
  const sections = sectionsOf(lines.slice(Math.max(starts, 0)))
  const joined = flat(lines.slice(Math.max(starts, 0)).join(' '))
  for (const s of sections) {
    const all = s.lines.join(' ')
    if (!all) continue
    if (s.head === 'vessel') {
      fields.name ??= unquote(all.split(',')[0]).toUpperCase()
      const flag = /,\s*([^,]{3,40}?)\s+Flag\b/i.exec(all)?.[1]
      if (flag) fields.flag ??= unquote(flag)
    }
    if (s.head === 'flag') fields.flag ??= unquote(s.lines[0])
    if (s.head === 'classification') fields.classification ??= classOf(all)
    if (s.head === 'name') fields.name ??= unquote(s.lines[0]).toUpperCase()
    if (s.head === 'callSign') fields.callSign ??= unquote(s.lines[0]).toUpperCase()
    if (s.head === 'builtYear') {
      const y = /\b(?:19|20)\d\d\b/.exec(s.lines[0])?.[0]
      if (y) fields.builtYear ??= y
    }
    if (s.head === 'grossTonnage') {
      const n = /^\W*(\d{1,3}(?:,\d{3})+|\d{2,6})(?![\d,])/.exec(s.lines[0])?.[1]
      if (n) fields.grossTonnage ??= n.replace(/,/g, '')
    }
  }
  for (const [field, re] of SENTENCES) {
    const m = new RegExp(`(?:${re.source})${CHANGED}`, 'i').exec(joined)
    if (!m || fields[field]) continue
    const v = unquote(m[1])
    if (field === 'classification') fields.classification = classOf(v)
    else if (field === 'builtYear') fields.builtYear = /\b(?:19|20)\d\d\b/.exec(v)?.[0]
    else if (field === 'grossTonnage')
      fields.grossTonnage = /^\d[\d,]*/.exec(v)?.[0].replace(/,/g, '')
    else fields[field] = field === 'callSign' ? v.toUpperCase() : v
  }
  if (fields.name) fields.name = fields.name.toUpperCase().replace(/^M\s*[/.]?\s*[VT]\b\.?\s+/, '')

  let companies: EndorsedCompanies | null = null
  const insured = sections.find((s) => s.head === 'insured' && s.lines.length)
  const byRole = sections.filter((s) => ROLE_HEAD.test(s.head)).flatMap(companiesIn)
  const adds = /\binclude\s+the\s+below/i.test(joined)
  const swap = /["“”']\s*([^"“”']{4,40})\s*["“”']\s+(?:is|are)\s+deleted\s+and\s+replaced/i.exec(
    joined
  )
  // "...has been amended as follows:" with the companies under it, without a heading
  const listed = (): ScannedAssured[] => {
    const from = lines.findIndex(
      (l, i) => i >= starts && /(?:follows|read|below|replaced\s+by)\s*:?\s*$/i.test(l)
    )
    return from >= 0
      ? companiesIn({ head: 'insured', lines: lines.slice(from + 1) }).filter((a) => a.role)
      : []
  }
  const managers =
    /\b((?:technical\s+|commercial\s+|ism\s+|crew\s+|financial\s+)?managers)\s+(?:has|have)\s+been\s+changed\s+to\s+["“]?(.{4,80}?)["”.]*\s*$/i.exec(
      joined
    )
  if (insured) {
    const list = companiesIn(insured).filter((a) => a.name)
    // One name without a role: the owner
    companies = {
      mode: adds ? 'add' : list.some((a) => a.role) ? 'all' : 'roles',
      list: list.map((a) => ({ ...a, role: a.role || 'Registered Owners' }))
    }
  } else if (byRole.length) companies = { mode: 'roles', list: byRole }
  else if (managers) {
    const role = managers[1].replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bIsm\b/, 'ISM')
    companies = { mode: 'roles', list: [{ name: unquote(managers[2]), role, address: '' }] }
  } else if (
    /\b(?:insured|managers?|owners?|operators?)\b.{0,60}(?:amended|deleted|changed)/i.test(joined)
  ) {
    const list = listed()
    if (list.length)
      companies = {
        mode: adds ? 'add' : swap || !/\binsured\b.{0,30}amended/i.test(joined) ? 'roles' : 'all',
        list
      }
  }
  if (companies && !companies.list.length) companies = null
  const gone =
    /(?:time|date|agreed|that)\b\W+([^,"“”]{4,70}?)\s+(?:is|are|has\s+been)\s+(?:hereby\s+)?(?:removed|deleted)\s+from\s+the\s+insured\b/i.exec(
      joined
    )
  const removed = gone
    ? [{ name: flat(gone[1]), role: '' }]
    : companiesIn({ head: 'insured', lines: deleted })
        .filter((a) => a.name)
        .map(({ name, role }) => ({ name, role }))
  return {
    date: dates[0]?.date || '',
    dates: dates.length > 1 ? dates : [],
    fields,
    companies,
    removed,
    removalMissed:
      !removed.length && !swap && REMOVES.test(flat(body.slice(Math.max(starts, 0)).join(' ')))
  }
}

/** Two readings of one value: the same, or the only one; two that differ = '' */
const both = (a: string | undefined, b: string | undefined): string =>
  !a || !b ? a || b || '' : plain(a) === plain(b) ? a : ''

const LABELS: Record<EndorsedField, string> = {
  name: 'Name',
  flag: 'Flag',
  classification: 'Class',
  builtYear: 'Year Built',
  grossTonnage: 'Tonnage',
  callSign: 'Call Sign'
}

/** What the office calls the others in its file names */
const OTHER_SUBJECTS: [RegExp, string][] = [
  [
    /\b(?:cover|policy|certificate|cards?\b[\s\S]{0,70}?)\s+(?:is|are|has\s+been|have\s+been)\s+(?:hereby\s+)?cancel/i,
    'Cancellation'
  ],
  [
    /condition\s+survey[\s\S]*reserv|reserv[\s\S]*condition\s+survey/i,
    'Condition Survey Reservations'
  ],
  [/condition\s+survey/i, 'Condition Survey'],
  [/\bpollution\b/i, 'Pollution']
]

/** `texts` = the readings of an endorsement, each with all its pages */
export function readEndorsement(texts: string[]): EndorsementReading {
  const [a, second] = texts.map(readOnce)
  const out: EndorsementReading = {
    date: '',
    dates: [],
    fields: {},
    companies: null,
    removed: [],
    subject: '',
    companiesUnsure: false,
    unclear: [],
    unclearFields: []
  }
  if (!a) return out
  const b = second || a
  const names = Object.keys(LABELS) as EndorsedField[]
  for (const f of names) {
    const [x, y] = [a.fields[f], b.fields[f]]
    // Digits and letters of a code only count when both readings have them
    const code = f === 'builtYear' || f === 'grossTonnage' || f === 'callSign'
    const v = code ? (x === y ? x : '') : both(x, y)
    if (v) out.fields[f] = v
    else if (x || y) {
      out.unclearFields.push(f)
      out.unclear.push(
        `${LABELS[f]} was read as ${[x, y].filter(Boolean).join(' and as ')}, not for certain.`
      )
    }
  }
  const keyOf = (c: EndorsedCompanies | null): string =>
    c ? [c.mode, ...c.list.map((x) => `${plain(x.name)}|${plain(x.role)}`).sort()].join() : ''
  const removedOf = (r: typeof a): string =>
    r.removed.map((x) => `${plain(x.name)}|${plain(x.role)}`).join()
  out.companiesUnsure =
    keyOf(a.companies) !== keyOf(b.companies) ||
    removedOf(a) !== removedOf(b) ||
    a.removalMissed ||
    b.removalMissed
  if (out.companiesUnsure) out.unclear.push('The companies were not read for certain.')
  // The reading with more companies missed none
  const [most, least] =
    (b.companies?.list.length || 0) > (a.companies?.list.length || 0)
      ? [b.companies, a.companies]
      : [a.companies, b.companies]
  out.companies = most && {
    mode: most.mode,
    list: most.list.map((x) => {
      const same = least?.list.find((y) => plain(y.name) === plain(x.name) && y.role === x.role)
      return same && same.address.length > x.address.length ? { ...x, address: same.address } : x
    })
  }
  out.removed = a.removed.length ? a.removed : b.removed
  out.dates = a.dates.length >= b.dates.length ? a.dates : b.dates
  out.date = both(a.date, b.date)
  const about = [
    ...new Set([
      ...(out.companies?.mode === 'all' || out.removed.length ? ['Insured'] : []),
      ...(out.companies && out.companies.mode !== 'all'
        ? out.companies.list.map((x) => x.role)
        : []),
      ...names.filter((f) => a.fields[f] || b.fields[f]).map((f) => LABELS[f])
    ])
  ]
  const last = about.pop()
  out.subject = last
    ? [about.join(', '), last].filter(Boolean).join(' & ')
    : OTHER_SUBJECTS.find(([re]) => re.test(bodyOf(texts[0]).join('\n')))?.[1] || ''
  return out
}

/** Whether it changes something of the vessel's record */
export const changesVessel = (r: EndorsementReading): boolean =>
  Object.keys(r.fields).length > 0 || !!r.companies || r.removed.length > 0 || r.unclear.length > 0

/** The date a change is from: its own when the endorsement gives several */
export function dateOfChange(r: EndorsementReading, about: RegExp): string {
  return r.dates.find((d) => about.test(d.about))?.date || r.date
}

/** "Manager" and "Managers" are one role */
export const sameRoleName = (a: string, b: string): boolean =>
  plain(a).replace(/s$/, '') === plain(b).replace(/s$/, '')

/** "EXAMPLE LTD - Abu Dhabi": the Directory may hold the place with the name */
const PLACED = new RegExp(`^(.{3,}?\\b${FORM})\\s*[,–—-]\\s*[\\p{L} ]+$`, 'iu')
const sameCompanyName = (a: string, b: string): boolean => {
  const eq = (x: string, y: string): boolean => plain(x) === plain(y) || sameCompany(x, y)
  if (eq(a, b)) return true
  const [x, y] = [PLACED.exec(a.trim())?.[1], PLACED.exec(b.trim())?.[1]]
  // Two places are two companies
  return !!x !== !!y && eq(x || a, y || b)
}
export const sameAssured = (
  a: { name: string; role: string },
  b: { name: string; role: string }
): boolean => sameCompanyName(a.name, b.name) && sameRoleName(a.role, b.role)

/** Which of today's companies end and which are new, for the user to check */
export function companyChanges<T extends { name: string; role: string }>(
  r: Pick<EndorsementReading, 'companies' | 'removed'>,
  now: T[]
): { ends: T[]; starts: ScannedAssured[] } {
  const c = r.companies
  const same = sameCompanyName
  const isThere = sameAssured
  const ends = now.filter((n) => {
    if (/^\W*c\W*o\W*$/i.test(n.role)) return false // the broker: not a party
    if (r.removed.some((x) => (x.role ? isThere(x, n) : same(x.name, n.name)))) return true
    if (!c || c.mode === 'add' || c.list.some((a) => isThere(a, n))) return false
    return c.mode === 'all' || c.list.some((a) => sameRoleName(a.role, n.role))
  })
  return { ends, starts: c ? c.list.filter((a) => !now.some((n) => isThere(a, n))) : [] }
}
