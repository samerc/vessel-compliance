// A policy follows its quotation until it is signed. Clauses, warranties and texts are read from
// the quotation at every export; what the converter copied onto the policy (premium,
// instalments, insured, the chosen subjectivities, survey warranty wording) is compared here.
// The baseline is what the quotation said when the policy was made (or last updated from it):
// only a change of the QUOTATION since then is offered, so the policy's own edits never count.
import type {
  PolicyDocument,
  PolicyDocInstalment,
  PolicyDocAddress,
  QuotationVessel
} from '../../../shared/types'
import {
  breakdownForNewPayable,
  premiumBreakdown,
  vesselTechnical,
  splitInstalments,
  addMonthsISO,
  round2,
  PremiumBreakdown,
  PremiumContext
} from '../../../shared/premium'
import { isPiLike } from '../../../shared/quotationTypes'
import { policyCoverId } from '../../../shared/policyCover'
import { quotedAddress } from '../../../shared/assuredAddress'
import { particularsBefore } from '../../../shared/endorsementPage'
import { parsePeriodMonths, parsePeriodStart } from '../../../shared/periodText'
import { ADDED_WARRANTY_PREFIX, resolvePolicySurveyWarranty } from './surveyWarrantyText'
import { asArray, ok, isIpcError } from './ipc'

export interface QuotationBaseline {
  premium: number
  instalmentDays: number[]
  /** `entityId|role` of each insured */
  insured: string[]
  subjectivities: string[]
  surveyWarranties: string[]
  /** The vessel when the policy was made, and never brought up to date: the review shows what
   *  changed on it since. Not on policies made before 2026-12-29 */
  vessel?: Record<string, string>
}

/** Shown in the review under these names */
const VESSEL_LABELS: [string, string, (v: QuotationVessel) => unknown][] = [
  ['name', 'Vessel name', (v) => v.name],
  ['imoNumber', 'IMO number', (v) => v.imoNumber],
  ['flag', 'Flag', (v) => v.flag],
  ['classification', 'Class', (v) => v.classification],
  ['vesselType', 'Vessel type', (v) => v.vesselType],
  ['builtYear', 'Year built', (v) => v.builtYear],
  ['grossTonnage', 'Gross tonnage', (v) => v.grossTonnage],
  ['callSign', 'Call sign', (v) => v.callSign]
]
const vesselNow = (v: QuotationVessel): Record<string, string> =>
  Object.fromEntries(
    VESSEL_LABELS.map(([key, , of]) => {
      const x = of(v)
      return [key, x == null ? '' : key === 'grossTonnage' ? String(Number(x)) : String(x).trim()]
    })
  )

/** What the quotation says now for one policy, with what is needed to apply it */
interface QuotationView {
  policyId: string
  baseline: QuotationBaseline
  /** The yearly premium offered to the policy, taken apart */
  offer: PremiumBreakdown
  insuredRows: { entityId: string; entityName: string; role: string; addressText: string }[]
  subjectivities: { id: string; text: string }[]
  /** The period as worded for this vessel */
  periodText: string
  /** Its length, null = not worded */
  months: number | null
  nonRefundable: { type: string | null; percent: number }
}

export type QuotationChangeKey =
  'premium' | 'instalments' | 'insured' | 'subjectivities' | 'surveyWarranties'

export interface QuotationChange {
  key: QuotationChangeKey
  label: string
  policyValue: string
  quotationValue: string
}

export interface QuotationChanges {
  changes: QuotationChange[]
  view: QuotationView
}

/** The year's premium of the policy */
const yearPremium = (policy: PolicyDocument): number =>
  Number(
    policy.proRata && policy.perAnnumPremium ? policy.perAnnumPremium : policy.premiumAmount
  ) || 0

/** What the policy's own premium has more (or less) than the quotation's, before the discounts */
function ownPremiumDifference(policy: PolicyDocument): number {
  const base = parseBaseline(policy.quotationBaseline)
  const year = yearPremium(policy)
  if (!base || Math.abs(year - base.premium) < 0.005) return 0
  const b = policy.premiumBreakdown
  if (!b) return round2(year - base.premium)
  return round2(
    breakdownForNewPayable(b, year).technical - breakdownForNewPayable(b, base.premium).technical
  )
}

async function loadQuotationView(
  policy: PolicyDocument,
  qid = policyCoverId(policy)
): Promise<QuotationView | null> {
  const q = await window.api.getQuotation(qid)
  if (!q || isIpcError(q)) return null
  const code = q.quotationTypeCode || ''
  const [
    vesselsRaw,
    piAltsRaw,
    hullAltsRaw,
    lolRaw,
    discountsRaw,
    altPremsRaw,
    war,
    instalmentsRaw,
    assuredsRaw,
    entitiesRaw,
    addressesRaw,
    subjectivitiesRaw,
    surveysRaw,
    linksRaw
  ] = await Promise.all([
    window.api.getQuotationVessels(qid),
    window.api.piGetQuotationAlternatives(qid),
    window.api.hullGetQuotationAlternatives(qid),
    window.api.lolGetOptions(qid),
    window.api.quotationDiscountGetByQuotation(qid),
    code === 'H'
      ? window.api.hullGetAltVesselPremiums(qid)
      : isPiLike(code)
        ? window.api.piGetAltVesselPremiums(qid)
        : Promise.resolve([]),
    code === 'W' ? window.api.warGetSettings() : Promise.resolve(null),
    window.api.getQuotationInstalments(qid),
    window.api.getQuotationAssureds(qid),
    window.api.getEntities(),
    window.api.getEntityAddresses(),
    window.api.getQuotationSubjectivities(qid),
    window.api.quotationSurveyWarrantyGetAll(qid),
    window.api.getVesselAssureds(policy.vesselId)
  ])
  const vessels = asArray(vesselsRaw)
  const piAlts = asArray(piAltsRaw)
  const hullAlts = asArray(hullAltsRaw)
  const lolOptions = asArray(lolRaw)
  const discounts = asArray(discountsRaw)
  const altPrems = asArray(altPremsRaw)
  const instalments = asArray(instalmentsRaw)
  const assureds = asArray(assuredsRaw)
  const entities = asArray(entitiesRaw)
  const addresses = asArray(addressesRaw)
  const subjectivities = asArray(subjectivitiesRaw)
  const surveys = asArray(surveysRaw)
  const qv: QuotationVessel | undefined = vessels.find(
    (v) => (v.vesselId || v.id) === policy.vesselId
  )
  if (!qv) return null

  // Premium: the converter's maths for this vessel and the policy's alternative / LOL option
  const altVesselPrems: Record<string, number> = {}
  for (const r of altPrems as {
    alternativeId: string
    quotationVesselId: string
    premiumAmount: number | null
  }[])
    if (r.premiumAmount != null)
      altVesselPrems[`${r.alternativeId}:${r.quotationVesselId}`] = Number(r.premiumAmount)
  const ctx: PremiumContext = {
    quotation: q,
    vessels,
    piAlts,
    hullAlts,
    lolOptions,
    altVesselPrems,
    discounts,
    warDefaults:
      war && !isIpcError(war)
        ? { rate: war.defaultRate, excessRate: war.defaultExcessRate }
        : undefined
  }
  const altId = policy.selectedAlternativeId || ''
  const technical = vesselTechnical(ctx, qv, altId, policy.selectedLolOptionId || '')
  const quoted = premiumBreakdown(technical, q, discounts, qv)
  const premium = round2(quoted.payable)
  // A policy with its own cover may have its own premium (typed in Edit Policy): a discount
  // changed on the cover is taken off that one, not off the premium of the quotation
  const own = policy.coverQuotationId ? ownPremiumDifference(policy) : 0
  const offer = own ? premiumBreakdown(round2(technical + own), q, discounts, qv) : quoted

  // Insured: the quotation assureds for this vessel, each with the address of its role
  const links = asArray(linksRaw)
  const entName = (id: string): string => entities.find((e) => e.id === id)?.name || ''
  const insuredRows = assureds
    .filter((a) => !a.vesselLabel || a.vesselLabel === qv.vesselLabel)
    .map((a) => ({
      entityId: a.entityId || '',
      entityName: a.name || (a.entityId ? entName(a.entityId) : ''),
      role: a.role || '',
      addressText:
        (a.entityId ? quotedAddress(a, links, addresses)?.addressLine1 : a.addressText) || ''
    }))

  // Survey warranties that apply to this vessel and alternative, in the policy's wording
  const surveyWarranties = surveys
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .filter(
      (sw) =>
        (!sw.alternativeId || !altId || sw.alternativeId === altId) &&
        (!Array.isArray(sw.vesselScope) ||
          sw.vesselScope.length === 0 ||
          vessels.length <= 1 ||
          sw.vesselScope.includes(qv.id))
    )
    .map((sw) => resolvePolicySurveyWarranty(sw))
    .filter((t) => t.trim())

  return {
    policyId: policy.id,
    baseline: {
      premium,
      instalmentDays: instalments
        .slice()
        .sort((a, b) => a.instalmentNumber - b.instalmentNumber)
        .map((i) => i.daysFromInception),
      insured: insuredRows.map((r) => `${r.entityId}|${r.role}`),
      subjectivities: subjectivities.map((s) => s.text),
      surveyWarranties,
      vessel: vesselNow(qv)
    },
    offer,
    insuredRows,
    subjectivities: subjectivities.map((s) => ({ id: s.id, text: s.text })),
    periodText: periodFor(q.periodText, qv.vesselLabel),
    months:
      q.isProRata && Number(q.proRataMonths) > 0
        ? Number(q.proRataMonths)
        : parsePeriodMonths(periodFor(q.periodText, qv.vesselLabel)),
    nonRefundable: {
      type: q.nonRefundableType || null,
      percent: Number(q.nonRefundablePercent) || 0
    }
  }
}

/** "V1: 12 months from ...", a line for each vessel: the line of this one */
function periodFor(text: string | null | undefined, label: string | null | undefined): string {
  const lines = (text || '').split('\n')
  const own = label
    ? lines.find((l) => l.trim().toUpperCase().startsWith(`${label.toUpperCase()}:`))
    : undefined
  return own ? own.slice(own.indexOf(':') + 1) : text || ''
}

const lettersOf = (s: string | null | undefined): string =>
  (s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

function parseBaseline(raw: string | null | undefined): QuotationBaseline | null {
  if (!raw) return null
  try {
    const b = JSON.parse(raw)
    return b && typeof b.premium === 'number' ? (b as QuotationBaseline) : null
  } catch {
    return null
  }
}

async function storeBaseline(policyId: string, baseline: QuotationBaseline): Promise<void> {
  ok(await window.api.policyUpdate(policyId, { quotationBaseline: JSON.stringify(baseline) }))
}

/** Right after a conversion: what the quotation said, for every new policy */
export async function captureQuotationBaseline(policyId: string): Promise<void> {
  const policy = await window.api.policyGetById(policyId)
  if (!policy || isIpcError(policy)) return
  const view = await loadQuotationView(policy)
  if (view) await storeBaseline(policyId, view.baseline)
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const money = (n: number, ccy?: string): string =>
  `${ccy || 'USD'} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const shortDate = (iso: string): string => (iso || '').slice(0, 10).split('-').reverse().join('/')
const days = (d: number[]): string =>
  `${d.length} instalment${d.length === 1 ? '' : 's'}${d.length ? ` (day ${d.join(', ')})` : ''}`
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()
const nonRefundableText = (
  type: string | null | undefined,
  percent: number,
  instalments: number[]
): string =>
  type === 'percentage' && percent
    ? `${percent}% of the premium`
    : instalments.length
      ? `instalment ${[...instalments].sort((a, b) => a - b).join(', ')}`
      : 'nothing'
const list = (items: string[]): string => (items.length ? items.join('; ') : 'none')

/**
 * The quotation's changes since the baseline. An unsigned policy without a baseline (made
 * before this check) takes the quotation as it is now and shows nothing.
 */
export async function findQuotationChanges(
  policy: PolicyDocument,
  instalments: PolicyDocInstalment[],
  addresses: PolicyDocAddress[]
): Promise<QuotationChanges | null> {
  const view = await loadQuotationView(policy)
  if (!view) return null
  const base = parseBaseline(policy.quotationBaseline)
  if (!base) {
    await storeBaseline(policy.id, view.baseline)
    return { changes: [], view }
  }
  // The vessel stays as it was when the policy was made
  const now = { ...view.baseline, vessel: base.vessel }
  const changes: QuotationChange[] = []
  if (Math.abs(now.premium - base.premium) >= 0.005)
    changes.push({
      key: 'premium',
      label: 'Premium',
      policyValue: money(yearPremium(policy), policy.premiumCurrency),
      quotationValue: money(view.offer.payable, policy.premiumCurrency)
    })
  if (!same(now.instalmentDays, base.instalmentDays))
    changes.push({
      key: 'instalments',
      label: 'Instalments',
      policyValue: `${instalments.length} instalment${instalments.length === 1 ? '' : 's'}${
        instalments.length
          ? ` (due ${instalments
              .slice()
              .sort((a, b) => a.instalmentNumber - b.instalmentNumber)
              .map((i) => i.dueDate)
              .join(', ')})`
          : ''
      }`,
      quotationValue: days(now.instalmentDays)
    })
  if (!same([...now.insured].sort(), [...base.insured].sort()))
    changes.push({
      key: 'insured',
      label: 'Insured',
      policyValue: list(addresses.map((a) => `${a.entityName || ''} (${a.role})`)),
      quotationValue: list(view.insuredRows.map((r) => `${r.entityName} (${r.role})`))
    })
  // A policy keeping every subjectivity (no selection) already follows the quotation
  const added = view.subjectivities.filter((s) => !base.subjectivities.includes(s.text))
  if (policy.selectedSubjectivityIds && !policy.coverQuotationId && added.length > 0)
    changes.push({
      key: 'subjectivities',
      label: 'New subjectivities',
      policyValue: 'not on the policy',
      quotationValue: list(added.map((s) => s.text))
    })
  // Wording edited in the converter is stored on the policy; none stored = follows already
  if (
    policy.surveyWarrantyTexts &&
    !policy.coverQuotationId &&
    !same(now.surveyWarranties, base.surveyWarranties)
  )
    changes.push({
      key: 'surveyWarranties',
      label: 'Survey warranties',
      policyValue: list(policy.surveyWarrantyTexts.map((w) => w.text)),
      quotationValue: list(now.surveyWarranties)
    })
  if (changes.length === 0 && !same(now, base)) await storeBaseline(policy.id, now)
  return { changes, view }
}

export interface PolicyDifference {
  label: string
  /** Empty: only on the other side */
  quotation: string
  policy: string
}

/** For the review: what the policy itself says differently from the quotation the client received
 *  (its own cover is compared in main/mysql/policyCover.ts) */
export async function compareWithQuotation(
  policy: PolicyDocument,
  instalments: PolicyDocInstalment[],
  addresses: PolicyDocAddress[],
  chosen: { alternativeId: string | null; lolOptionId: string | null }
): Promise<PolicyDifference[]> {
  const [view, cover] = await Promise.all([
    loadQuotationView(
      {
        ...policy,
        selectedAlternativeId: chosen.alternativeId,
        selectedLolOptionId: chosen.lolOptionId
      },
      policy.quotationId
    ),
    loadQuotationView(policy)
  ])
  if (!view || !cover) throw new Error('The vessel is not on the quotation')
  const out: PolicyDifference[] = []
  const made = parseBaseline(policy.quotationBaseline)?.vessel
  const now = view.baseline.vessel
  if (made && now) {
    // One changed by an endorsement is printed as it was: nothing to look at
    const endorsed = particularsBefore(ok(await window.api.endorsementList(policy.id)))
    for (const [key, label] of VESSEL_LABELS)
      if ((made[key] || '') !== (now[key] || '') && !endorsed[key as keyof typeof endorsed])
        out.push({ label, quotation: made[key] || 'empty', policy: now[key] || 'empty' })
  }
  const add = (label: string, quotation: string, now: string): void => {
    if (quotation !== now) out.push({ label, quotation, policy: now })
  }
  const ccy = policy.premiumCurrency
  add(
    policy.proRata ? 'Premium for the year' : 'Premium',
    money(view.baseline.premium, ccy),
    money(yearPremium(policy), ccy)
  )
  const [from, to] = [policy.inceptionDate, policy.expiryDate].map((d) => (d || '').slice(0, 10))
  const start = parsePeriodStart(view.periodText)
  const end = from && view.months ? addMonthsISO(from, view.months) : ''
  if (
    (start && from && start !== from) ||
    // To the day before, or the same day
    (end && to && Math.abs(Date.parse(end) - Date.parse(to)) > 3 * 86_400_000)
  )
    add('Period', oneLine(view.periodText), `${shortDate(from)} - ${shortDate(to)}`)
  add(
    'Non-refundable',
    nonRefundableText(
      view.nonRefundable.type,
      view.nonRefundable.percent,
      view.nonRefundable.type === 'first_instalment' ? [1] : []
    ),
    nonRefundableText(
      policy.nonRefundableType,
      Number(policy.nonRefundablePercent) || 0,
      instalments.filter((i) => i.isNonRefundable).map((i) => i.instalmentNumber)
    )
  )
  const due = (d: number): string =>
    shortDate(addMonthsISO((policy.inceptionDate || '').slice(0, 10), Math.round(d / 30)))
  // A policy without instalments is one of the checks already
  if (view.baseline.instalmentDays.length > 0 && instalments.length > 0)
    add(
      'Instalments due',
      view.baseline.instalmentDays.map(due).join(', '),
      instalments
        .slice()
        .sort((a, b) => a.instalmentNumber - b.instalmentNumber)
        .map((i) => shortDate(i.dueDate))
        .join(', ')
    )
  const who = (name: string | null | undefined, role: string | null | undefined): string =>
    `${name || 'No name'} (${role || 'no role'})`
  const quoted = view.insuredRows.map((r) => who(r.entityName, r.role))
  const named = addresses.map((a) => who(a.entityName, a.role))
  // "Co" and "Co." are one company
  const onIt = (l: string[], n: string): boolean => l.some((x) => lettersOf(x) === lettersOf(n))
  const gone = quoted.filter((n) => !onIt(named, n))
  const added = named.filter((n) => !onIt(quoted, n))
  if (gone.length + added.length > 0)
    out.push({ label: 'Insured', quotation: gone.join('; '), policy: added.join('; ') })
  // One without an address is a check already
  for (const [i, a] of addresses.entries()) {
    const of = view.insuredRows[quoted.findIndex((n) => lettersOf(n) === lettersOf(named[i]))]
    if (
      of?.addressText.trim() &&
      a.addressText?.trim() &&
      lettersOf(of.addressText) !== lettersOf(a.addressText)
    )
      add(`Address of ${named[i]}`, oneLine(of.addressText), oneLine(a.addressText))
  }
  // With its own cover both are read there (coverChanges)
  if (policy.coverQuotationId) return out
  if (policy.selectedSubjectivityIds) {
    const left = cover.subjectivities.filter((s) => !policy.selectedSubjectivityIds!.includes(s.id))
    if (left.length) add('Subjectivities left out', list(left.map((s) => s.text)), 'left out')
  }
  if (policy.surveyWarrantyTexts)
    add(
      'Survey warranties',
      list(view.baseline.surveyWarranties),
      list(policy.surveyWarrantyTexts.map((w) => w.text).filter((t) => t.trim()))
    )
  return out
}

/** Applies the chosen changes; the rest are dismissed (the baseline moves to the quotation) */
export async function applyQuotationChanges(
  policy: PolicyDocument,
  instalments: PolicyDocInstalment[],
  found: QuotationChanges,
  keys: QuotationChangeKey[],
  /** Only the premium was asked: the other changes stay open */
  premiumOnly = false
): Promise<void> {
  const { view } = found
  const before = parseBaseline(policy.quotationBaseline)
  const now =
    premiumOnly && before
      ? { ...before, premium: view.baseline.premium }
      : { ...view.baseline, vessel: before?.vessel }
  const fields: Record<string, unknown> = {}
  let premium = policy.premiumAmount
  if (keys.includes('premium')) {
    if (policy.proRata && policy.perAnnumPremium && policy.perAnnumPremium > 0) {
      premium = round2(view.offer.payable * (policy.premiumAmount / policy.perAnnumPremium))
      fields.perAnnumPremium = view.offer.payable
    } else premium = view.offer.payable
    fields.premiumAmount = premium
    // With the discounts of now, not those the policy was made with
    const b = breakdownForNewPayable(view.offer, premium)
    fields.technicalPremium = b.technical
    fields.ncbPercent = b.ncbPercent
    fields.ncbAmount = b.ncbAmount
    fields.upccPercent = b.upccPercent
    fields.upccAmount = b.upccAmount
    fields.otherDiscountAmount = b.otherDiscount
  }
  if (keys.includes('subjectivities') && policy.selectedSubjectivityIds) {
    const base = parseBaseline(policy.quotationBaseline)
    const added = view.subjectivities
      .filter((s) => !(base?.subjectivities || []).includes(s.text))
      .map((s) => s.id)
    fields.selectedSubjectivityIds = [...new Set([...policy.selectedSubjectivityIds, ...added])]
  }
  if (keys.includes('surveyWarranties')) {
    // The quotation's wording comes back; points added in the converter stay
    const added = (policy.surveyWarrantyTexts || []).filter((w) =>
      w.id.startsWith(ADDED_WARRANTY_PREFIX)
    )
    fields.surveyWarrantyTexts = added.length
      ? [...now.surveyWarranties.map((text, i) => ({ id: `quotation-${i}`, text })), ...added]
      : null
  }
  fields.quotationBaseline = JSON.stringify(now)
  ok(await window.api.policyUpdate(policy.id, fields))

  if (keys.includes('premium') || keys.includes('instalments')) {
    const sorted = instalments.slice().sort((a, b) => a.instalmentNumber - b.instalmentNumber)
    const dates = keys.includes('instalments')
      ? now.instalmentDays.map((d) => addMonthsISO(policy.inceptionDate || '', Math.round(d / 30)))
      : sorted.map((i) => i.dueDate)
    const amounts = splitInstalments(premium, dates.length)
    const pct = Number(policy.commissionPercent) || 0
    ok(
      await window.api.policySetInstalments(
        policy.id,
        dates.map((dueDate, i) => ({
          instalmentNumber: i + 1,
          dueDate,
          premiumAmount: amounts[i] || 0,
          commissionAmount: round2(((amounts[i] || 0) * pct) / 100),
          isNonRefundable: sorted[i]
            ? !!sorted[i].isNonRefundable
            : policy.nonRefundableType === 'first_instalment' && i === 0
        }))
      )
    )
  }
  if (keys.includes('insured')) ok(await window.api.policySetAddresses(policy.id, view.insuredRows))
}
