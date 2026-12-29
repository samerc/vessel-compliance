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
  'end_one' | 'end_many' | 'end_add' | 'end_remove' | 'end_class' | 'end_paragraph' | 'end_closing'

export const WORDING_CASES: { key: WordingCase; label: string; hint: string }[] = [
  { key: 'end_one', label: 'One change', hint: '{when} {what} {value}' },
  { key: 'end_many', label: 'Several changes (table)', hint: '{when} {cover}' },
  { key: 'end_add', label: 'Company added', hint: '{when}' },
  { key: 'end_remove', label: 'Company removed', hint: '{when} {companies}' },
  { key: 'end_class', label: 'Class line', hint: '{class}' },
  { key: 'end_paragraph', label: 'Extra paragraph', hint: '' },
  { key: 'end_closing', label: 'Closing', hint: '{including}' }
]

export const DEFAULT_WORDINGS: { case: WordingCase; name: string; text: string }[] = [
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
  const fields = fieldsOf(page).length
  const { ends, starts } = page
  if (!fields && !ends.length && !starts.length) return null
  if (!fields && !ends.length) return 'end_add'
  if (!fields && !starts.length && !staysElsewhere(page)) return 'end_remove'
  const classRow = !!page.fields.classification?.trim() && /[^{}]{8}/.test(page.classLine)
  return fields === 1 && !classRow && !ends.length && !starts.length ? 'end_one' : 'end_many'
}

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
    including: includingText(page.earlier)
  }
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
  }
  for (const text of page.paragraphs) if (text.trim()) blocks.push({ kind: 'text', text })
  if (page.extra.replace(/<[^>]*>|&nbsp;|\s/g, '')) blocks.push({ kind: 'html', html: page.extra })
  return { lead: kind ? fill(page.lead.trim() || firstOf(kind), values) : '', blocks }
}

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
export const closingText = (page: Pick<EndorsementPage, 'closing' | 'earlier'>): string =>
  fill(page.closing.trim() || firstOf('end_closing'), { including: includingText(page.earlier) })

/** The subject in the office's words: "Managers, Flag & Class" */
export function endorsementSubject(
  page: Pick<EndorsementPage, 'insured' | 'fields' | 'ends' | 'starts'>
): string {
  const roles: string[] = []
  for (const c of inOrder([...page.ends, ...page.starts], page.insured))
    if (c.role && !roles.some((r) => sameRoleName(r, c.role))) roles.push(c.role)
  return words(
    [...(roles.length > 3 ? ['Insured'] : roles), ...fieldsOf(page).map((f) => f.subject)],
    ' & '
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
  if (page.starts.some((s) => !s.name.trim() || !s.role.trim()))
    return 'Each new company needs its name and its role'
  const open = /\{\w+\}/.exec(
    `${lead} ${blocks.map((b) => (b.kind === 'row' ? b.lines[0] : '')).join(' ')}`
  )
  if (open) return `The wording has ${open[0]}, which this change does not fill: correct the text`
  if (!page.vesselName.trim()) return 'The vessel name of the heading is empty'
  if (!page.cover.trim()) return 'The name of the cover is empty'
  return ''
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
