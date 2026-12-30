import type {
  Quotation,
  QuotationVessel,
  VesselAssured,
  VesselDynamicPolicy,
  VesselQuotationRow
} from '../../../shared/types'
import type { ScanPageReading } from '../../../shared/scanReading'
import { readScannedVessel, wrongImoOf } from '../../../shared/scanVessel'
import { addressForRole, rolesIn, sameRole } from '../../../shared/assuredAddress'
import {
  checkPapers,
  insuredOf,
  periodIn,
  isDraftNumber,
  policiesOf,
  sameName,
  type CheckLine,
  type WordFile,
  type WordPart
} from '../../../shared/wordPolicy'
import {
  amountsOf,
  compareClauses,
  compareMoney,
  quotationForVessel,
  startOfQuotation
} from '../../../shared/wordQuotation'
import {
  DECLARATION_FIRST_KEY,
  declarationFirst,
  declarationFor
} from '../../../shared/warDeclaration'
import { isCareOfRole } from './policyAssureds'
import { loadAssuredLists, type AssuredLists } from './assuredDraft'
import { asArray, ok } from './ipc'
import { formatDate } from './dateUtils'
import { recordDate } from './scanPolicyForm'
import {
  compareWithScan,
  letters,
  loadVesselRecord,
  splitPlace,
  type VesselRecord
} from './scanVessel'

// A policy written by hand in Word, checked before it is printed: its papers with each other, with
// the vessel's record and with the quotation. The files are only read.

export interface WordCheckContext {
  record: VesselRecord
  links: VesselAssured[]
  lists: AssuredLists
  quotations: VesselQuotationRow[]
}

export async function loadWordCheckContext(vesselId: string): Promise<WordCheckContext> {
  const [record, links, lists, quotations] = await Promise.all([
    loadVesselRecord(vesselId),
    window.api.getVesselAssureds(vesselId),
    loadAssuredLists(),
    window.api.vesselGetQuotations(vesselId)
  ])
  if (!record || !Array.isArray(links) || !Array.isArray(quotations))
    throw new Error('The vessel could not be loaded')
  return { record, links, lists, quotations }
}

const page = (part: WordPart, number: string): ScanPageReading => ({
  kind: part.kind === 'card' ? 'bbc' : part.kind === 'policy' ? 'policy' : 'debit',
  policyNumber: number,
  endorsementNumber: '',
  forEndorsement: false,
  pageOf: null,
  blank: false,
  // A scan is read twice and both must agree; here the text is certain
  texts: [part.text, part.text]
})

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
/** The same address, a comma or an abbreviation apart */
const sameAddress = (a: string, b: string): boolean => {
  const [x, y] = [new Set(words(a)), new Set(words(b))]
  const both = [...x].filter((w) => y.has(w)).length
  return both / Math.min(x.size, y.size) >= 0.7
}

interface Named {
  name: string
  role: string
}
/** The companies of one list that are not in the other, with their roles */
export function compareInsured(
  a: Named[],
  b: Named[],
  flags: VesselRecord['lists']['flags']
): { onlyA: Named[]; onlyB: Named[]; rolesOnly: boolean } {
  // Two roles in one may be apart on the other side
  const split = (l: Named[], other: Named[]): Named[] =>
    l.flatMap((x) => {
      const roles = rolesIn(x.role)
      return roles.length > 1 && !other.some((o) => sameRole(o.role, x.role))
        ? roles.map((role) => ({ ...x, role }))
        : [x]
    })
  const [mine, theirs] = [split(a, b), split(b, a)]
  const isThis = (x: Named, y: Named): boolean => sameCompany(x.name, y.name, flags)
  const both = (x: Named, y: Named): boolean => isThis(x, y) && sameRole(x.role, y.role)
  const onlyA = mine.filter((x) => !theirs.some((y) => both(x, y)))
  const onlyB = theirs.filter((y) => !mine.some((x) => both(x, y)))
  return {
    onlyA,
    onlyB,
    // The same companies, one with another role: often on purpose
    rolesOnly:
      onlyA.every((x) => theirs.some((y) => isThis(x, y))) &&
      onlyB.every((y) => mine.some((x) => isThis(x, y)))
  }
}

/** Without the share "(100%)" and the country behind the name */
function sameCompany(a: string, b: string, flags: VesselRecord['lists']['flags']): boolean {
  const bare = (n: string): string =>
    splitPlace(
      n
        .replace(/\s*\(\d{1,3}\s?%\)/g, '')
        .replace(/([-,]\s*)the\s+/i, '$1')
        .trim(),
      flags
    ).name
  const [x, y] = [bare(a), bare(b)]
  return sameName(x, y) || letters(x) === letters(y)
}

/** Against the vessel's record */
function checkVessel(ctx: WordCheckContext, policy: WordPart, parts: WordPart[]): CheckLine[] {
  const out: CheckLine[] = []
  const { record, links, lists } = ctx
  const add = (
    level: CheckLine['level'],
    group: CheckLine['group'],
    label: string,
    says: string,
    expected: string
  ): void => {
    out.push({ level, group, label, where: 'Policy', says, expected })
  }
  const pages = [policy, ...parts.filter((p) => p.kind === 'card')].map((p) =>
    page(p, policy.numbers[0] || '')
  )
  const scan = readScannedVessel(pages)
  const { different, fill } = compareWithScan(record, scan)
  if (scan.imo && record.now.imoNumber && scan.imo !== record.now.imoNumber)
    add('diff', 'vessel', 'IMO number', scan.imo, `${record.now.imoNumber} on the vessel`)
  for (const part of [policy, ...parts.filter((p) => p.kind === 'card')]) {
    const typed = wrongImoOf(part.text)
    if (typed && typed !== record.now.imoNumber)
      out.push({
        level: 'diff',
        group: 'vessel',
        label: 'IMO number',
        where: part === policy ? 'Policy' : 'Blue Card',
        says: `${typed}, which is not a valid IMO number`,
        expected: record.now.imoNumber ? `${record.now.imoNumber} on the vessel` : ''
      })
  }
  for (const d of different) add('diff', 'vessel', d.label, d.scan, `${d.now} on the vessel`)
  const wrong = new Set(different.map((d) => d.label))
  const told: [string, string, string][] = [
    ['IMO number', scan.imo, record.now.imoNumber],
    ['Flag', scan.flag, record.now.flag],
    ['Built year', scan.builtYear, record.now.builtYear],
    ['Gross tonnage', scan.grossTonnage, record.now.grossTonnage],
    ['Classification', scan.classText, record.now.classification]
  ]
  for (const [label, says, now] of told)
    if (says && now && !wrong.has(label) && !out.some((o) => o.label === label))
      add('ok', 'vessel', label, says, '')
  for (const [key, value] of Object.entries(fill))
    if (['flag', 'builtYear', 'grossTonnage', 'classification'].includes(key))
      add(
        'look',
        'vessel',
        `${key === 'builtYear' ? 'Built year' : key === 'grossTonnage' ? 'Gross tonnage' : key === 'flag' ? 'Flag' : 'Classification'}`,
        value,
        'nothing on the vessel'
      )

  const own = links.filter((l) => !isCareOfRole(l.role))
  // Two roles in one on the policy may be apart on the vessel
  const insured = insuredOf(policy.text).flatMap((a) => {
    const roles = rolesIn(a.role)
    return roles.length > 1 && !own.some((l) => sameRole(l.role, a.role))
      ? roles.map((role) => ({ ...a, role }))
      : [a]
  })
  if (insured.length === 0 || own.length === 0) return out
  const isThis = (l: VesselAssured, a: (typeof insured)[number]): boolean =>
    sameCompany(l.entityName || '', a.name, record.lists.flags)
  const extra = insured.filter((a) => !own.some((l) => isThis(l, a) && sameRole(l.role, a.role)))
  const gone = own.filter((l) => !insured.some((a) => isThis(l, a) && sameRole(l.role, a.role)))
  const line = (n: string, r: string): string => `${n}${r ? ` as ${r}` : ''}`
  // The same companies, one with another role: often on purpose
  const rolesOnly =
    extra.every((a) => own.some((l) => isThis(l, a))) &&
    gone.every((l) => insured.some((a) => isThis(l, a)))
  if (extra.length || gone.length)
    add(
      rolesOnly ? 'look' : 'diff',
      'insured',
      rolesOnly ? 'Role of the insured' : 'Insured',
      extra.map((a) => line(a.name, a.role)).join('; ') || 'left out',
      gone.length
        ? `${gone.map((l) => line(l.entityName || '', l.role)).join('; ')} on the vessel`
        : 'not on the vessel'
    )
  else add('ok', 'insured', 'Insured', insured.map((a) => line(a.name, a.role)).join('; '), '')
  for (const a of insured) {
    const l = own.find((x) => isThis(x, a) && sameRole(x.role, a.role))
    const address = l && addressForRole(l.entityId, l.role, links, lists.addresses)?.addressLine1
    if (address && a.address && !sameAddress(address, a.address))
      add('look', 'insured', `Address of ${a.name}`, a.address, `${address} in the Directory`)
  }
  return out
}

/** The period, premium and value of the policy's record on the vessel: the renewals and the reports
 *  take them from there, so also when a quotation is compared */
async function checkRecord(
  ctx: WordCheckContext,
  number: string,
  policy: string,
  debit: string
): Promise<CheckLine[]> {
  const records = asArray<VesselDynamicPolicy>(
    await window.api.getVesselDynamicPolicies(ctx.record.vessel.id)
  )
  const period = periodIn(policy)
  const record =
    records.find((r) => (r.policyNumber || '').trim() === number) ||
    // A draft has no number of its own yet: the policy of its type that starts the same day
    (isDraftNumber(number) && period
      ? records.find(
          (r) =>
            (r.policyNumber || '').trim()[0]?.toUpperCase() === number[0] &&
            recordDate(r, 'inception') === period.from
        )
      : undefined)
  if (!record) return []
  const out: CheckLine[] = []
  const add = (
    same: boolean,
    group: CheckLine['group'],
    label: string,
    says: string,
    expected: string,
    level: CheckLine['level'] = 'diff'
  ): void => {
    out.push({
      level: same ? 'ok' : level,
      group,
      label: `${label} on the vessel`,
      where: 'Policy',
      says,
      expected: same ? '' : `${expected} on the vessel`
    })
  }
  const [from, to] = [recordDate(record, 'inception'), recordDate(record, 'end')]
  if (period && from && to)
    add(
      period.from === from && period.to === to,
      'period',
      'Period',
      `${formatDate(period.from)} to ${formatDate(period.to)}`,
      `${formatDate(from)} to ${formatDate(to)}`
    )
  const sum = (name: RegExp): number =>
    (record.values || [])
      .filter((v) => name.test((v.characteristicName || '').trim()))
      .reduce((t, v) => t + (Number(v.valueAmount) || 0), 0)
  const text = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  // The premium is rounded to divide into its instalments
  const near = (list: number[], n: number): boolean => list.some((x) => Math.abs(x - n) <= 3)
  const { premium, value } = amountsOf(policy, debit)
  const own = sum(/^(?:h&m |iv |war )?premium$/i)
  const known = [own, Number(record.premiumBeforeDiscount), Number(record.annualPremium)].filter(
    (n) => n > 0
  )
  if (premium && own)
    // Some records have it before the NCB
    add(near(known, premium), 'money', 'Premium', text(premium), text(own), 'look')
  const main = sum(/^(?:limit of liability|sum insured|h&m value)$/i)
  if (value && main)
    add(
      near([main, main + sum(/^iv value$/i)], value),
      'money',
      number[0] === 'P' ? 'Limit of liability' : 'Insured value',
      text(value),
      text(main)
    )
  return out
}

export const docxText = async (q: Quotation, alternativeId?: string | null): Promise<string> => {
  const { quotationWord } = await import('../services/QuotationExportService')
  // Without what changed since last year, which is not a term of the cover
  const { blob } = await quotationWord({ ...q, renewedFromPolicyId: null } as Quotation, {
    onlyRead: true,
    alternativeId
  })
  return ok(await window.api.wordPolicyText(new Uint8Array(await blob.arrayBuffer())))
}
const quotationTexts = new Map<string, Promise<string>>()
/** As it stands for this vessel */
async function textOfQuotation(id: string, vesselId: string): Promise<string> {
  const q = ok(await window.api.getQuotation(id))
  if (!q) throw new Error('The quotation could not be loaded')
  const key = `${id}|${q.updatedAt}`
  if (!quotationTexts.has(key)) quotationTexts.set(key, docxText(q))
  try {
    const text = await quotationTexts.get(key)!
    const fleet = asArray<QuotationVessel>(await window.api.getQuotationVessels(id))
    const nameOf = (v: QuotationVessel): string => v.name || v.vesselLabel
    const own = fleet.find((v) => v.vesselId === vesselId)
    return own ? quotationForVessel(text, nameOf(own), fleet.map(nameOf)) : text
  } catch (e) {
    quotationTexts.delete(key)
    throw e
  }
}

const DAY = 86_400_000
/** The quotations of the policy's type, those made before it started first */
export async function quotationsFor(
  ctx: WordCheckContext,
  number: string,
  files: WordFile[]
): Promise<{ list: VesselQuotationRow[]; suggested: string | null }> {
  const list = ctx.quotations.filter((q) => q.quotationTypeCode === number[0])
  const parts = policiesOf(files).flatMap((p) => p.parts)
  const policy = parts.find((p) => p.kind === 'policy')
  const start = policy && periodIn(policy.text)?.from
  const made = (q: VesselQuotationRow): number =>
    Date.parse(String(q.quotationDate || q.createdAt).slice(0, 10))
  // Last year's quotation is not this policy's
  const near = start
    ? list.filter((q) => {
        const before = (Date.parse(start) - made(q)) / DAY
        return before <= 150 && before >= -45
      })
    : []
  near.sort(
    (a, b) => Number(a.status === 'draft') - Number(b.status === 'draft') || made(b) - made(a)
  )
  for (const q of near) {
    const from = await textOfQuotation(q.id, ctx.record.vessel.id)
      .then(startOfQuotation)
      // One that cannot be written out is not suggested, the rest of the check goes on
      .catch(() => undefined)
    if (from === undefined) continue
    const off = from ? Math.abs(Date.parse(from) - Date.parse(start!)) / DAY : 0
    // Months apart is another cover; a year apart is a year typed wrong, which is told
    if (off <= 60 || (off > 335 && off < 400)) return { list, suggested: q.id }
  }
  return { list, suggested: null }
}

export async function checkWordPolicy(
  ctx: WordCheckContext,
  number: string,
  files: WordFile[],
  quotationId: string | null
): Promise<CheckLine[]> {
  const mine = policiesOf(files).find((p) => p.number === number)
  if (!mine) return []
  const out = checkPapers(mine, ctx.record.vessel.name)
  const policy = mine.parts.find((p) => p.kind === 'policy')
  if (!policy) return out
  out.push(...checkVessel(ctx, policy, mine.parts))
  // Never silent about what was not compared
  const unread = [
    ...(periodIn(policy.text) ? [] : ['period']),
    ...(insuredOf(policy.text).length > 0 ? [] : ['insured'])
  ]
  if (unread.length > 0)
    out.push({
      level: 'look',
      group: 'period',
      label: 'Not compared, check by eye',
      where: 'Policy',
      says: `could not read: ${unread.join(', ')}`,
      expected: ''
    })
  const debit = mine.parts.find((p) => p.kind === 'debit' && !p.endorsement)
  out.push(...(await checkRecord(ctx, number, policy.text, debit?.text || '')))
  if (quotationId) {
    const text = await textOfQuotation(quotationId, ctx.record.vessel.id)
    out.push(...compareMoney(policy.text, debit?.text || '', text))
    out.push(...compareClauses(policy.text, text))
  }
  return out
}

/** A war policy goes out after the reinsurer approved its declaration (a setting) */
export async function declarationLines(
  ctx: WordCheckContext,
  number: string,
  files: WordFile[],
  quotationId: string | null
): Promise<CheckLine[]> {
  if (!/^W/i.test(number)) return []
  if (!declarationFirst(await window.api.getSetting(DECLARATION_FIRST_KEY))) return []
  const list = ok(await window.api.warDeclarations([ctx.record.vessel.id]))
  const policy = policiesOf(files)
    .find((p) => p.number === number)
    ?.parts.find((p) => p.kind === 'policy')
  const start = policy && periodIn(policy.text)?.from
  const q = ctx.quotations.find((x) => x.id === quotationId)
  const d =
    declarationFor(list, ctx.record.vessel.id, q?.revisionGroupId || q?.id || '-', start) ||
    // Made from another quotation of the vessel
    list.find((x) => x.status === 'active' && !!start && x.content.fromDate === start)
  const line = (level: CheckLine['level'], says: string, expected = ''): CheckLine => ({
    level,
    group: 'papers',
    label: 'War declaration',
    where: 'App',
    says,
    expected
  })
  if (!d) return [line('look', 'none in the app for this policy')]
  if (!d.approvedOn) return [line('diff', 'not approved yet', 'approved before the policy')]
  if (start && start !== d.content.fromDate)
    return [line('diff', `starts on ${d.content.fromDate}`, `${start} on the policy`)]
  return [line('ok', `approved on ${d.approvedOn}`)]
}
