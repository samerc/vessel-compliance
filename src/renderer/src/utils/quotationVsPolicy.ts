import type {
  Quotation,
  QuotationAssured,
  QuotationAssuredGroup,
  QuotationVessel,
  VesselDynamicPolicy
} from '../../../shared/types'
import { readScannedVessel } from '../../../shared/scanVessel'
import { isTba } from '../../../shared/tba'
import {
  insuredOf,
  partsOf,
  nonRefundableOf,
  periodIn,
  type CheckLine,
  type WordFile
} from '../../../shared/wordPolicy'
import {
  amountsOf,
  compareClauses,
  moneyOfQuotation,
  quotationForVessel,
  startOfQuotation
} from '../../../shared/wordQuotation'
import { formatDate } from './dateUtils'
import { asArray, ok } from './ipc'
import { isCareOfRole } from './policyAssureds'
import { recordDate } from './scanPolicyForm'
import { compareWithScan, loadVesselRecord } from './scanVessel'
import { compareInsured, docxText } from './wordPolicyCheck'

// A quotation held against the policy its vessel has now, to see what changes: the figures and the
// insured of the vessel's record, and the wordings of the policy itself (made in the app, or typed
// in Word and read in the vessel's folder). It only reads and only tells.

export interface PolicyDifference {
  group: 'vessel' | 'insured' | 'period' | 'money' | 'cover'
  /** changed; policy = only the policy has it; quotation = only the quotation has it */
  kind: 'changed' | 'wording' | 'policy' | 'quotation' | 'note'
  label: string
  policy: string
  quotation: string
}

export interface VesselComparison {
  vesselId: string
  vesselName: string
  /** The policies of this type it can be compared with, the one in force first */
  policies: { id: string; label: string; active: boolean }[]
  /** null = the vessel has none */
  policyId: string | null
  number: string
  /** Where the wordings were read; null = only the record was compared */
  source: { kind: 'app' | 'word' | 'chosen'; name: string } | null
  /** Why the policy's wordings were not read */
  notRead: string
  endorsements: string[]
  differences: PolicyDifference[]
  same: { label: string; text: string }[]
}

export interface ComparisonBase {
  quotation: Quotation
  vessels: QuotationVessel[]
  assureds: QuotationAssured[]
  groups: QuotationAssuredGroup[]
  alternatives: { id: string; label: string }[]
  alternativeId: string | null
  /** As it prints now, for all its vessels */
  text: string
}

const DAY = 86_400_000
const number = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const nameOf = (v: QuotationVessel): string => v.name || v.vesselLabel

/** The quotation written out as it is now (its wordings change without its own date changing) */
export async function loadComparisonBase(
  quotationId: string,
  alternativeId?: string | null
): Promise<ComparisonBase> {
  const quotation = ok(await window.api.getQuotation(quotationId))
  if (!quotation) throw new Error('The quotation could not be loaded')
  const [vessels, assureds, groups, pi, hull] = await Promise.all([
    window.api.getQuotationVessels(quotationId),
    window.api.getQuotationAssureds(quotationId),
    window.api.getQuotationAssuredGroups(quotationId),
    window.api.piGetQuotationAlternatives(quotationId),
    window.api.hullGetQuotationAlternatives(quotationId)
  ])
  const alternatives = [...asArray(pi), ...asArray(hull).filter((a) => !a.vesselScopeId)].map(
    (a, i) => ({ id: a.id, label: a.label || `Alternative ${i + 1}` })
  )
  const chosen = alternatives.find((a) => a.id === alternativeId)?.id || alternatives[0]?.id || null
  return {
    quotation,
    vessels: asArray<QuotationVessel>(ok(vessels)),
    assureds: asArray<QuotationAssured>(ok(assureds)),
    groups: asArray<QuotationAssuredGroup>(groups),
    alternatives,
    alternativeId: chosen,
    // Last year's figures, "(previously USD 7,500)", are not what it says now
    text: (await docxText(quotation, alternatives.length > 1 ? chosen : null)).replace(
      /[ \t]*\(previously[^()\n]*\)/gi,
      ''
    )
  }
}

/** The policies the quotation may follow: the one in force (or last ended) first. Its own policy,
 *  once it is written, is not one */
function policiesFor(
  base: ComparisonBase,
  vessel: QuotationVessel,
  records: VesselDynamicPolicy[]
): VesselDynamicPolicy[] {
  const { quotation } = base
  const type = quotation.quotationTypeId || quotation.policyTypeId
  const start = startOfQuotation(base.text)
  const list = records.filter((p) => p.policyTypeId === type && p.status !== 'cancelled')
  const earlier = list.filter((p) => {
    const from = recordDate(p, 'inception').slice(0, 10)
    if (!from) return true
    if (start) return (Date.parse(start) - Date.parse(from)) / DAY > 45
    // "Date to be advised": a policy that began after the quotation was made is its own
    const made = String(quotation.quotationDate || quotation.createdAt || '').slice(0, 10)
    return !made || from < made
  })
  const rank = (p: VesselDynamicPolicy): number =>
    p.id === vessel.renewsVdpId ? 0 : p.status === 'active' ? 1 : 2
  return earlier.sort(
    (a, b) => rank(a) - rank(b) || recordDate(b, 'end').localeCompare(recordDate(a, 'end'))
  )
}

/** The policy's own text, or why there is none */
async function textOfPolicy(
  vesselId: string,
  record: VesselDynamicPolicy
): Promise<{ text: string; source: VesselComparison['source']; notRead: string }> {
  const none = (notRead: string): { text: string; source: null; notRead: string } => ({
    text: '',
    source: null,
    notRead
  })
  try {
    if (record.policyDocumentId) {
      const { policyWordBytes } = await import('../services/PolicyExportService')
      const text = ok(
        await window.api.wordPolicyText(await policyWordBytes(record.policyDocumentId))
      )
      return { text, source: { kind: 'app', name: 'made in the app' }, notRead: '' }
    }
    const no = (record.policyNumber || '').trim().toUpperCase().replace(/\s+/g, '')
    if (!no)
      return none('The policy has no number on the vessel, so its Word file was not looked for')
    const place = ok(await window.api.wordPolicyList(vesselId))
    if (!place.folder) return none('The vessel has no folder yet, so the Word file was not found')
    if (!place.papers.some((p) => p.number === no))
      return none(`There is no Word file of ${no} in ${place.folder}`)
    const { files, failed } = ok(await window.api.wordPolicyRead(vesselId, no))
    // The newest file that holds the policy itself
    for (const f of files) {
      const text = policyText(f)
      if (text) return { text, source: { kind: 'word', name: f.name }, notRead: '' }
    }
    return none(
      failed.length > 0
        ? `${failed.join(', ')} could not be read. If it is open in Word, close it and compare again`
        : `The policy itself was not in the Word files of ${no}`
    )
  } catch (e) {
    return none(e instanceof Error ? e.message : 'The policy could not be read')
  }
}

const policyText = (f: Pick<WordFile, 'name' | 'body'>): string =>
  partsOf({ path: '', modified: '', headers: '', ...f }).find((p) => p.kind === 'policy')?.text ||
  ''

const rate = (v: unknown): number | null => {
  const m = /\d+(?:\.\d+)?/.exec(String(v ?? ''))
  const n = m ? Number(m[0]) : 0
  // Some records have 0.1 for 10%
  return n > 0 ? (n < 1 ? Math.round(n * 10000) / 100 : n) : null
}

/** One vessel of the quotation with one of its policies. `chosen` = a Word file the user gave */
export async function compareVessel(
  base: ComparisonBase,
  vessel: QuotationVessel,
  want: { policyId?: string | null; chosen?: { name: string; body: string } } = {}
): Promise<VesselComparison> {
  const { quotation, vessels } = base
  const vesselId = vessel.vesselId!
  const records = policiesFor(
    base,
    vessel,
    asArray<VesselDynamicPolicy>(ok(await window.api.getVesselDynamicPolicies(vesselId)))
  )
  const record = records.find((p) => p.id === want.policyId) || records[0]
  const numberOf = (p: VesselDynamicPolicy): string =>
    p.linkedPolicyNumber || p.policyNumber || 'without a number'
  const out: VesselComparison = {
    vesselId,
    vesselName: nameOf(vessel),
    policies: records.map((p) => {
      const end = recordDate(p, 'end')
      return {
        id: p.id,
        active: p.status === 'active',
        label: `${numberOf(p)}${end ? `, until ${formatDate(end)}` : ''}${p.status === 'active' ? '' : ' (not active)'}`
      }
    }),
    policyId: record?.id || null,
    number: record ? numberOf(record) : '',
    source: null,
    notRead: '',
    endorsements: [],
    differences: [],
    same: []
  }
  if (!record) return out
  const [read, vesselRecord, issued] = await Promise.all([
    want.chosen
      ? { text: policyText(want.chosen), source: null, notRead: '' }
      : textOfPolicy(vesselId, record),
    loadVesselRecord(vesselId),
    window.api.endorsementOfRecord(record.id)
  ])
  out.source = read.source
  out.notRead = read.notRead.replace(/\.$/, '')
  if (want.chosen) {
    if (read.text) out.source = { kind: 'chosen', name: want.chosen.name }
    else out.notRead = `No policy was found in ${want.chosen.name}`
  }
  const text =
    vessels.length > 1
      ? quotationForVessel(base.text, nameOf(vessel), vessels.map(nameOf))
      : base.text
  const add = (
    group: PolicyDifference['group'],
    label: string,
    policy: string,
    quoted: string,
    kind?: PolicyDifference['kind']
  ): void => {
    out.differences.push({
      group,
      label,
      policy,
      quotation: quoted,
      kind: kind || (policy && quoted ? 'changed' : policy ? 'policy' : 'quotation')
    })
  }
  const same = (label: string, t: string): void => void out.same.push({ label, text: t })

  // ---- Endorsements: they changed the policy after it was written ----
  const seen = new Set<string>()
  for (const e of [
    ...(record.endorsements || [])
      .filter((x) => x.state !== 'draft')
      .map((x) => ({ no: x.number, subject: x.subject })),
    ...asArray(issued)
      .filter((x) => x.status !== 'draft')
      .map((x) => ({ no: String(x.endorsementNumber), subject: x.subject || '' }))
  ]) {
    const no = e.no.replace(/^0+/, '')
    if (seen.has(no)) continue
    seen.add(no)
    out.endorsements.push(`No. ${no}${e.subject ? ` ${e.subject}` : ''}`)
  }

  // ---- Period ----
  const start = startOfQuotation(text)
  const end = (recordDate(record, 'end') || periodIn(read.text)?.to || '').slice(0, 10)
  if (start && end) {
    const gap = Math.round((Date.parse(start) - Date.parse(end)) / DAY)
    // To 9 June, then from 10 June
    if (gap === 0 || gap === 1) same('Period', `starts when the policy ends, ${formatDate(end)}`)
    else
      add(
        'period',
        'Start of the cover',
        `ends on ${formatDate(end)}`,
        `starts on ${formatDate(start)}`
      )
  }

  // ---- Premium, values and discounts ----
  const values = record.values || []
  const sum = (name: RegExp): number =>
    values
      .filter((v) => name.test((v.characteristicName || '').trim()))
      .reduce((t, v) => t + (Number(v.valueAmount) || 0), 0)
  const textOf = (name: RegExp): string => {
    const v = values.find((x) => name.test((x.characteristicName || '').trim()))
    return String(v?.valueText || v?.valueAmount || '').trim()
  }
  const printed = amountsOf(read.text, '')
  const quoted = moneyOfQuotation(text)
  // Without the sub-limits beside a limit
  const list = (l: number[]): string =>
    [...new Set(l)]
      .filter((n) => n >= Math.max(...l) / 10)
      .map(number)
      .join(' or ')
  // Rounded to divide into the instalments
  const near = (l: number[], n: number): boolean => l.some((x) => Math.abs(x - n) <= 3)
  const missing: string[] = []
  const notThere = (what: string, onPolicy: boolean, inQuotation: boolean): void =>
    void missing.push(
      `${what} (none ${onPolicy ? 'in the quotation' : inQuotation ? 'on the policy' : 'on either'})`
    )

  const premium = sum(/^(?:h&m |iv |war )?premium$/i) || printed.premium || 0
  const known = [
    premium,
    Number(record.annualPremium),
    Number(record.premiumBeforeDiscount)
  ].filter((n) => n > 0)
  const all = [...quoted.premiums, ...quoted.technical]
  if (known.length === 0 || all.length === 0) notThere('premium', known.length > 0, all.length > 0)
  else if (known.some((n) => near(all, n))) same('Premium', number(premium || known[0]))
  else
    add(
      'money',
      'Premium',
      [
        premium ? number(premium) : '',
        record.annualPremium ? `${number(Number(record.annualPremium))} for the year` : '',
        record.premiumBeforeDiscount
          ? `${number(Number(record.premiumBeforeDiscount))} before the discounts`
          : ''
      ]
        .filter(Boolean)
        .join(', '),
      quoted.technical.length
        ? `${list(quoted.technical)} before the discounts, ${list(quoted.premiums)} payable`
        : list(quoted.premiums)
    )

  const code = quotation.quotationTypeCode || 'P'
  const main = sum(/^(?:limit of liability|sum insured|h&m value)$/i) || printed.value || 0
  const iv = sum(/^iv value$/i)
  const mainLabel = code === 'P' || code === 'F' ? 'Limit of liability' : 'Insured value'
  if (!main || quoted.values.length === 0)
    notThere(mainLabel.toLowerCase(), main > 0, quoted.values.length > 0)
  else if (
    near(quoted.values, main) ||
    near(quoted.values, main + iv) ||
    near(
      [main, main + iv],
      quoted.values.reduce((s, x) => s + x, 0)
    )
  )
    same(mainLabel, number(main))
  else
    add('money', mainLabel, `${number(main)}${iv ? `, IV ${number(iv)}` : ''}`, list(quoted.values))

  // Percentages; an amount is not compared
  for (const [label, name, on, own, shared] of [
    [
      'NCB',
      /^ncb$/i,
      quotation.ncbEnabled && !vessel.ncbExcluded,
      vessel.ncbPercent,
      quotation.ncbDiscountPercent
    ],
    [
      'UPCC',
      /^upcc$/i,
      quotation.upccEnabled && !vessel.upccExcluded,
      vessel.upccPercent,
      quotation.upccDiscountPercent
    ]
  ] as const) {
    const before = rate(textOf(name))
    const now = on ? rate(own ?? shared) : null
    if (before != null && before > 100) continue
    if (before === now) {
      if (now != null) same(label, `${now}%`)
    } else
      add('money', label, before == null ? 'none' : `${before}%`, now == null ? 'none' : `${now}%`)
  }

  if (read.text) {
    const [kept, asked] = [nonRefundableOf(read.text), nonRefundableOf(text)]
    if (kept !== asked) add('money', 'Non-refundable part', kept, asked)
    else if (kept) same('Non-refundable part', kept)
  }

  // ---- Insured: the vessel's record of the policy, which its endorsements update ----
  const open = (record.assureds || []).filter((a) => !a.toDate)
  const written = insuredOf(read.text)
  const before = (
    open.length
      ? open.map((a) => ({ name: a.entityName, role: a.role }))
      : written.map((a) => ({ name: a.name, role: a.role }))
  ).filter((a) => a.name && !isCareOfRole(a.role))
  const group = base.groups.find((g) => g.name === vessel.vesselLabel)?.id
  const now = base.assureds
    .filter(
      (a) =>
        a.name &&
        !isCareOfRole(a.role) &&
        (vessels.length < 2 ||
          (a.groupId
            ? a.groupId === group ||
              !base.groups.some((g) => vessels.some((v) => v.vesselLabel === g.name))
            : !a.vesselLabel || a.vesselLabel === vessel.vesselLabel))
    )
    .map((a) => ({ name: a.name, role: a.role || '' }))
  const line = (l: { name: string; role: string }[]): string =>
    l.map((a) => `${a.name}${a.role ? ` as ${a.role}` : ''}`).join('\n')
  if (before.length === 0 || now.length === 0)
    notThere('insured', before.length > 0, now.length > 0)
  else {
    const { onlyA, onlyB, rolesOnly } = compareInsured(before, now, vesselRecord?.lists.flags || [])
    if (onlyA.length || onlyB.length)
      add(
        'insured',
        rolesOnly ? 'Role of the insured' : 'Insured',
        line(onlyA),
        line(onlyB),
        onlyB.length > 0 && onlyB.every((x) => isTba(x.name)) ? 'changed' : undefined
      )
    else same('Insured', line(now).replace(/\n/g, '; '))
  }

  if (read.text) {
    // ---- The vessel, as the policy describes it and as it is now ----
    if (vesselRecord) {
      const scan = readScannedVessel([
        {
          kind: 'policy',
          policyNumber: out.number,
          endorsementNumber: '',
          forEndorsement: false,
          pageOf: null,
          blank: false,
          texts: [read.text, read.text]
        }
      ])
      for (const d of compareWithScan(vesselRecord, scan).different)
        add('vessel', d.label, d.scan, d.now)
    }
    // ---- Wordings ----
    for (const l of compareClauses(read.text, text)) {
      const label = l.label.replace(
        /: (?:the same|other figures|worded differently|a word changes the meaning|not in the quotation|left out)$/,
        ''
      )
      if (l.level === 'ok') same(label, l.says)
      else if (label.startsWith('Subjectivities') || HEADING.test(l.expected)) continue
      else {
        // "also Israel" makes sense only beside what the other one has
        const alone = !l.says || !l.expected
        const say = (t: string): string => (alone ? t.replace(/^also /, '') : t)
        add('cover', label, say(l.says), say(l.expected), wordingKind(l))
      }
    }
  } else {
    const deductible = textOf(/^deductible$/i)
    if (deductible) add('cover', 'Deductible on the vessel, check by eye', deductible, '', 'note')
  }
  if (missing.length > 0)
    add(
      missing[0].startsWith('insured') ? 'insured' : 'money',
      'Not compared, check by eye',
      missing.join(', '),
      '',
      'note'
    )
  return out
}

/** Over the terms of one vessel or of all, in a fleet's quotation */
const HEADING = /^(?:applicable to all vessels|all vessels|M\/V [^,.;]{2,50}):?$/i

const wordingKind = (l: CheckLine): PolicyDifference['kind'] | undefined =>
  /worded differently|a word changes the meaning|^Small differences/.test(l.label)
    ? 'wording'
    : undefined

/** Every vessel of the quotation that is in the vessel list, one after the other */
export async function compareAll(base: ComparisonBase): Promise<VesselComparison[]> {
  const out: VesselComparison[] = []
  for (const v of base.vessels) if (v.vesselId) out.push(await compareVessel(base, v))
  return out
}

export const countOf = (c: VesselComparison): number =>
  c.differences.filter((d) => d.kind !== 'note').length
