// The email that goes out with a policy's signed documents (Signed scan -> Prepare email). The
// app builds it and opens it in Outlook; the user adds the recipients and sends it.

import type { SignedScanKind } from './signedScan'

/** The fixed texts, edited in Policy Settings. [[...]] is printed only with the survey part. */
export interface SignedMailTexts {
  /** {vessel}, {cover}, {policy_number}, {year} */
  subject: string
  surveyBreach: string
  premiumIntro: string
  premiumClause: string
  failure: string
  documentsIntro: string
  notice: string
  closing: string
}

export const SIGNED_MAIL_LABELS: Record<keyof SignedMailTexts, string> = {
  subject: 'Subject',
  surveyBreach: 'Survey warranties: breach',
  premiumIntro: 'Premium payment: before the dates',
  premiumClause: 'Premium payment: condition precedent',
  failure: 'Failure to comply',
  documentsIntro: 'Documents to be provided',
  notice: 'Strict compliance notice',
  closing: 'Rights reserved'
}

export const DEFAULT_SIGNED_MAIL_TEXTS: SignedMailTexts = {
  subject: '{vessel} - {cover} Policy - {year}',
  surveyBreach:
    'In the event of breach of the above warranty the Insurer shall be discharged from all liability.',
  premiumIntro:
    'Premium shall be payable on the following dates, at Noon Lebanon LST, time being of the essence:',
  premiumClause:
    'Compliance with this clause shall be a condition precedent to coverage and/or the Insurer’s liability under this policy. Any failure to comply shall entitle the Insurer to reject claims whether arising before or after the breach and demand payment of the full premium including all unpaid instalments.',
  failure:
    'Failure to comply with [[survey warranties or ]]premium payment condition precedent clause shall prejudice Assured rights under the policy. It is the duty and responsibility of the Assured to comply with policy conditions.',
  documentsIntro: 'The following documents to be provided within 7 days:',
  notice:
    'The Assured must ensure strict compliance with all warranties, conditions precedent and policy terms. The Insurer is under no obligation to provide reminders. Any breach may discharge the Insurer from liability and this correspondence may be relied upon in any future discussion or correspondence concerning premium payment[[, survey compliance]] or claims.',
  closing:
    'For the avoidance of doubt, this notice is given without prejudice to any of the Insurer’s rights, remedies or discretions under the policy provisions, all of which are expressly reserved.'
}

export function parseSignedMailTexts(raw: unknown): SignedMailTexts {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...DEFAULT_SIGNED_MAIL_TEXTS }
  for (const k of Object.keys(out) as (keyof SignedMailTexts)[]) {
    const v = p[k]
    if (typeof v === 'string' && v.trim()) out[k] = v
  }
  return out
}

/** War and Cargo policies go out without the survey part and the missing documents */
export function mailHasSurvey(typeCode: string): boolean {
  return typeCode !== 'W' && typeCode !== 'C'
}

/** "A", "A and B", "A, B and C" */
export function joinAnd(items: string[]): string {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** One subject for all the policies of the email: "GOLDEN HIND - Hull and P&I Policies - 2026" */
export function signedMailSubject(
  texts: SignedMailTexts,
  v: { vesselName: string; policies: { typeName: string; policyNumber: string }[]; year: number }
): string {
  const values: Record<string, string> = {
    vessel: v.vesselName,
    cover: joinAnd([...new Set(v.policies.map((p) => p.typeName))]),
    policy_number: joinAnd(v.policies.map((p) => p.policyNumber)),
    year: String(v.year)
  }
  const subject =
    v.policies.length > 1 ? texts.subject.replace(/\bPolicy\b/g, 'Policies') : texts.subject
  return subject
    .replace(/\{(vessel|cover|policy_number|year)\}/gi, (_m, k: string) => values[k.toLowerCase()])
    .replace(/\s+/g, ' ')
    .trim()
}

export interface SignedMailFile {
  name: string
  typeId: string
  typeName: string
  kind: SignedScanKind
  endorsementNumber?: string
}

const POLICY_TITLES: Record<string, string> = {
  P: 'Protection and Indemnity Certificate',
  F: 'FD&D Certificate'
}

export function isDebitAdvice(f: SignedMailFile): boolean {
  return f.typeId === 'debit' || /debit/i.test(f.typeName)
}
/** The credit advice states the commission: it is not attached unless ticked */
export function isCreditAdvice(f: SignedMailFile): boolean {
  return f.typeId === 'credit' || /credit/i.test(f.typeName)
}

/** How a file is listed under "Please find attached" */
export function mailFileLine(
  f: SignedMailFile,
  typeCode: string,
  typeName: string,
  no: string
): string {
  if (f.kind === 'policy') return `${POLICY_TITLES[typeCode] || `${typeName} Policy`} ${no}`
  if (f.kind === 'endorsement') return `End.${(f.endorsementNumber || '').trim()} – ${no}`
  // A blue card that replaces another is P26200001-2, in the name of its file too
  const suffix = f.name.startsWith(`${no}-`) && /^-\d{1,2}(?= )/.exec(f.name.slice(no.length))
  if (suffix) no += suffix[0]
  switch (f.typeId) {
    case 'bbc':
      return `Bunker Blue Card ${no}/BBC`
    case 'wrc':
      return `Blue Card for Wreck Removal Certificate ${no}/WRC`
    case 'mlc252':
      return `Certificate MLC ${no}/MLC REG 2.5.2`
    case 'mlc42':
      return `Certificate MLC ${no}/MLC REG 4.2`
    default:
      return `${f.typeName} ${no}`
  }
}

/** ISO dates (YYYY-MM-DD) of n instalments spread over 12 months from the first one */
export function instalmentDates(first: string, n: number): string[] {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(first)
  if (!m || n < 1) return []
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
  return Array.from({ length: n }, (_, i) => {
    const month = mo + Math.round((12 / n) * i)
    // The 31st in a shorter month is its last day
    const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate()
    return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10)
  })
}

const MONTHS =
  'January February March April May June July August September October November December'.split(' ')
function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}, ${y}`
}
function ordinal(n: number): string {
  const t = n % 100
  const s = t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'
  return `${n}<sup>${s}</sup>`
}

export interface SignedMailContent {
  /** The lines under "Please find attached"; the policy's says whether the debit advice is with it */
  attached: { line: string; withDebit?: boolean }[]
  /** Survey warranties; the label names the policy when they differ. null = the part is left out */
  warranties: { label?: string; lines: string[] }[] | null
  /** The due dates (ISO) of each policy; the label names it when there are several. null = left out */
  instalments: { label?: string; dates: string[] }[] | null
  /** Documents to be provided; null = left out */
  documents: string[] | null
  /** The compliance notices (failure to comply, strict compliance, rights reserved) */
  notices: boolean
}

/**
 * Policies paid on the same dates share one list. The heading is left out when that one list is
 * for every policy of the email (`policyCount`), and names the policies otherwise.
 */
export function joinInstalments(
  list: { label: string; dates: string[] }[],
  policyCount: number
): { label?: string; dates: string[] }[] {
  const groups = new Map<string, { labels: string[]; dates: string[] }>()
  for (const { label, dates } of list) {
    const had = groups.get(dates.join())
    if (had) had.labels.push(label)
    else groups.set(dates.join(), { labels: [label], dates })
  }
  return [...groups.values()].map((g) => ({
    label: g.labels.length === policyCount ? undefined : joinAnd(g.labels),
    dates: g.dates
  }))
}

/** Policies with the same warranties share one list; like the instalments, named when they differ */
export function joinWarranties(
  list: { label: string; lines: string[] }[],
  policyCount: number
): { label?: string; lines: string[] }[] {
  const groups = new Map<string, { labels: string[]; lines: string[] }>()
  for (const { label, lines } of list) {
    const key = lines.join('\n')
    const had = groups.get(key)
    if (had) had.labels.push(label)
    else groups.set(key, { labels: [label], lines })
  }
  return [...groups.values()].map((g) => ({
    label: g.labels.length === policyCount ? undefined : joinAnd(g.labels),
    lines: g.lines
  }))
}

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, '<br>')

/** The message as HTML with inline styles (Outlook renders with Word: plain blocks only) */
export function buildSignedMailHtml(texts: SignedMailTexts, c: SignedMailContent): string {
  const survey = (s: string): string =>
    s.replace(/\[\[([\s\S]*?)\]\]/g, (_m, inner: string) => (c.warranties ? inner : ''))
  const p = (html: string): string => `<p style="margin:0 0 12pt 0">${html}</p>`
  const head = (s: string): string => `<p style="margin:0"><b><u>${s}</u></b></p>`
  const list = (items: string[]): string =>
    `<ul style="margin-top:0;margin-bottom:12pt">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`
  const out: string[] = [p('Dear Sirs,')]
  if (c.attached.length)
    out.push(
      p('Please find attached:'),
      list(
        c.attached.map((a) =>
          a.withDebit
            ? `${esc(a.line)} together with the relative debit advice <b>(please stamp/sign and return these documents)</b>`
            : esc(a.line)
        )
      )
    )
  if (c.warranties || c.instalments || c.documents)
    out.push(p('We draw your attention to the following:'))
  if (c.warranties)
    out.push(
      head('Condition Survey Warranties:'),
      ...c.warranties.flatMap((g) => [
        ...(g.label ? [`<p style="margin:0"><b>${esc(g.label)}</b></p>`] : []),
        list(g.lines.map(esc))
      ]),
      p(`<u>${esc(survey(texts.surveyBreach))}</u>`)
    )
  if (c.instalments) {
    const dueLines = (dates: string[]): string[] =>
      dates.map((d, i) =>
        dates.length === 1
          ? `Premium due ${longDate(d)}`
          : `${ordinal(i + 1)} Instalment due ${longDate(d)}`
      )
    const intro = esc(survey(texts.premiumIntro))
    out.push(
      head('Premium Payment Condition Precedent:'),
      ...(c.instalments.some((g) => g.label)
        ? [
            p(intro),
            ...c.instalments.map((g) =>
              p([`<b>${esc(g.label || '')}</b>`, ...dueLines(g.dates)].join('<br>'))
            )
          ]
        : [p([intro, ...c.instalments.flatMap((g) => dueLines(g.dates))].join('<br>'))]),
      p(`<b><u>${esc(survey(texts.premiumClause))}</u></b>`)
    )
  }
  if (c.notices && (c.warranties || c.instalments)) out.push(p(esc(survey(texts.failure))))
  if (c.documents) out.push(p(esc(survey(texts.documentsIntro))), list(c.documents.map(esc)))
  if (c.notices)
    out.push(p(`<b><u>${esc(survey(texts.notice))}</u></b>`), p(esc(survey(texts.closing))))
  out.push('<p style="margin:0">Best regards,</p>')
  return `<div style="font-family:Arial,sans-serif;font-size:10pt">${out.join('')}</div>`
}
