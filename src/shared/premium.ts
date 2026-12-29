import type {
  Quotation,
  QuotationVessel,
  QuotationPIAlternative,
  QuotationHullAlternative,
  QuotationDiscount
} from './types'

// Shared premium maths — the single source of truth for technical → payable conversion.
// Mirrors the quotation PremiumTab: NCB first, then UPCC on the remainder, then each extra
// quotation discount in order. Disabled NCB/UPCC never reduce the premium, even if a stale
// percent/amount is still stored. Fixed-amount discounts apply per vessel / per policy.

export interface PremiumDiscountSource {
  ncbEnabled?: boolean | null
  ncbDiscountType?: 'percentage' | 'amount' | null
  ncbDiscountPercent?: number | null
  ncbDiscountAmount?: number | null
  upccEnabled?: boolean | null
  upccDiscountType?: 'percentage' | 'amount' | null
  upccDiscountPercent?: number | null
  upccDiscountAmount?: number | null
}

export interface ExtraDiscount {
  discountType: 'percentage' | 'amount'
  percent?: number | null
  amount?: number | null
  /** Conditional discount: wording only, never deducted from the payable premium */
  excludeFromPremium?: boolean | null
}

/** The extra discounts that actually reduce the payable premium (skips conditional ones). */
export function deductedDiscounts<T extends ExtraDiscount>(extra: T[] = []): T[] {
  return extra.filter((d) => !d.excludeFromPremium)
}

export interface VesselDiscountFlags {
  ncbExcluded?: boolean | null
  upccExcluded?: boolean | null
  /** This vessel's own UPCC rate (null = the quotation's rate) */
  upccPercent?: number | null
  /** This vessel's own NCB rate (null = the quotation's rate) */
  ncbPercent?: number | null
}

/** The NCB rate that applies to a vessel: its own rate, else the quotation's. */
export function ncbPercentFor(
  q: PremiumDiscountSource,
  vessel?: VesselDiscountFlags | null
): number {
  return Number(vessel?.ncbPercent ?? q.ncbDiscountPercent) || 0
}

/** The UPCC rate that applies to a vessel: its own rate, else the quotation's. */
export function upccPercentFor(
  q: PremiumDiscountSource,
  vessel?: VesselDiscountFlags | null
): number {
  return Number(vessel?.upccPercent ?? q.upccDiscountPercent) || 0
}

const pctStr = (n: number): string => `${Number(n.toFixed(3))}%`

/** {upcc_percent} as printed: the quotation's rate, then any vessel with its own rate, e.g.
 *  "17.5% (12.5% for SAND WEAVER)". Vessels excluded from UPCC are left out. */
export function upccPercentText(
  q: PremiumDiscountSource,
  vessels: (VesselDiscountFlags & { name?: string; vesselLabel?: string })[] = []
): string {
  const base = Number(q.upccDiscountPercent) || 0
  const byRate = new Map<number, string[]>()
  for (const v of vessels) {
    if (v.upccExcluded || v.upccPercent == null || Number(v.upccPercent) === base) continue
    const r = Number(v.upccPercent)
    byRate.set(r, [...(byRate.get(r) || []), (v.name || v.vesselLabel || '').toUpperCase()])
  }
  if (byRate.size === 0) return pctStr(base)
  const parts = [...byRate].map(([r, names]) => `${pctStr(r)} for ${names.join(' and ')}`)
  return `${pctStr(base)} (${parts.join(', ')})`
}

/** {ncb_percent} as printed: the quotation's rate, then any vessel with its own rate, e.g.
 *  "10% (5% for SAND WEAVER)". Vessels excluded from NCB are left out. */
export function ncbPercentText(
  q: PremiumDiscountSource,
  vessels: (VesselDiscountFlags & { name?: string; vesselLabel?: string })[] = []
): string {
  const base = Number(q.ncbDiscountPercent) || 0
  const byRate = new Map<number, string[]>()
  for (const v of vessels) {
    if (v.ncbExcluded || v.ncbPercent == null || Number(v.ncbPercent) === base) continue
    const r = Number(v.ncbPercent)
    byRate.set(r, [...(byRate.get(r) || []), (v.name || v.vesselLabel || '').toUpperCase()])
  }
  if (byRate.size === 0) return pctStr(base)
  const parts = [...byRate].map(([r, names]) => `${pctStr(r)} for ${names.join(' and ')}`)
  return `${pctStr(base)} (${parts.join(', ')})`
}

export const round2 = (n: number): number => Math.round((n || 0) * 100) / 100

/** True when any discount (NCB, UPCC or an extra discount) changes the payable premium. */
export function hasPremiumDiscount(q: PremiumDiscountSource, extra: ExtraDiscount[] = []): boolean {
  return !!q.ncbEnabled || !!q.upccEnabled || deductedDiscounts(extra).length > 0
}

/** Technical premium → payable premium (rounded to cents). */
export function computePayablePremium(
  tech: number,
  q: PremiumDiscountSource,
  extra: ExtraDiscount[] = [],
  vessel?: VesselDiscountFlags | null
): number {
  const t = Number(tech) || 0
  const ncbOn = !!q.ncbEnabled && !vessel?.ncbExcluded
  const upccOn = !!q.upccEnabled && !vessel?.upccExcluded
  const ncbDed = !ncbOn
    ? 0
    : q.ncbDiscountType === 'amount'
      ? Number(q.ncbDiscountAmount) || 0
      : (t * ncbPercentFor(q, vessel)) / 100
  const afterNcb = t - ncbDed
  const upccDed = !upccOn
    ? 0
    : q.upccDiscountType === 'amount'
      ? Number(q.upccDiscountAmount) || 0
      : (afterNcb * upccPercentFor(q, vessel)) / 100
  let r = afterNcb - upccDed
  for (const d of deductedDiscounts(extra)) {
    if (d.discountType === 'amount') r -= Number(d.amount) || 0
    else r -= (r * (Number(d.percent) || 0)) / 100
  }
  return round2(r)
}

/** Payable premium of the Increased Value section. Percentage NCB, UPCC and discounts apply to
 *  it as to H&M; a fixed amount is taken once, from H&M, so H&M payable + this = the payable of
 *  the two together (what the converter charges). */
export function ivPayablePremium(
  iv: number,
  q: PremiumDiscountSource,
  extra: ExtraDiscount[] = [],
  vessel?: VesselDiscountFlags | null
): number {
  let r = Number(iv) || 0
  if (q.ncbEnabled && !vessel?.ncbExcluded && q.ncbDiscountType !== 'amount')
    r -= (r * ncbPercentFor(q, vessel)) / 100
  if (q.upccEnabled && !vessel?.upccExcluded && q.upccDiscountType !== 'amount')
    r -= (r * upccPercentFor(q, vessel)) / 100
  for (const d of deductedDiscounts(extra)) {
    if (d.discountType !== 'amount') r -= (r * (Number(d.percent) || 0)) / 100
  }
  return round2(r)
}

/** A vessel's share of a fleet-level amount (IV): in proportion to the vessels' own premiums,
 *  evenly if none are set. */
export function fleetShare(
  amount: number,
  vessels: { premiumAmount?: number | null }[],
  vessel: { premiumAmount?: number | null }
): number {
  const n = vessels.length || 1
  const sum = vessels.reduce((s, v) => s + (v.premiumAmount || 0), 0)
  return n <= 1 ? amount : sum > 0 ? (amount * (vessel.premiumAmount || 0)) / sum : amount / n
}

/** IV payable of a whole quotation: per vessel in a fleet, so exclusions and own UPCC rates count */
export function quotationIvPayable(
  iv: number,
  q: PremiumDiscountSource,
  vessels: (VesselDiscountFlags & { premiumAmount?: number | null })[],
  extra: ExtraDiscount[] = []
): number {
  if (vessels.length < 2) return ivPayablePremium(iv, q, extra)
  return round2(
    vessels.reduce((s, v) => s + ivPayablePremium(fleetShare(iv, vessels, v), q, extra, v), 0)
  )
}

/** Hull "alternatives" that only give vessels their own clause wording (at most one shared
 *  clause, at most one own clause per vessel) are not alternatives to choose from: the
 *  quotation is priced per vessel, not per clause. */
export function hullClausesPerVesselOnly(
  alts: Pick<QuotationHullAlternative, 'vesselScopeId'>[]
): boolean {
  if (!alts.some((a) => a.vesselScopeId)) return false
  if (alts.filter((a) => !a.vesselScopeId).length > 1) return false
  const seen = new Set<string>()
  for (const a of alts) {
    if (!a.vesselScopeId) continue
    if (seen.has(a.vesselScopeId)) return false
    seen.add(a.vesselScopeId)
  }
  return true
}

/** Split a total into `count` instalments; the rounding remainder goes into the FIRST one. */
export function splitInstalments(total: number, count: number): number[] {
  if (count <= 0) return []
  const per = round2(total / count)
  return Array.from({ length: count }, (_, i) =>
    i === 0 ? round2(total - per * (count - 1)) : per
  )
}

/** A record's NCB / UPCC: "10%", "10", "0.1" (a value of 1 or less without % is a fraction).
 *  Empty = none. Anything above 100 (an amount typed in) is not a rate. */
export function parseRecordRate(raw: unknown): { pct: number | null; bad: boolean } {
  if (raw == null) return { pct: null, bad: false }
  const s = String(raw).replace(',', '.').trim()
  if (s === '') return { pct: null, bad: false }
  const hasPct = s.includes('%')
  const n = Number(s.replace('%', '').trim())
  if (!Number.isFinite(n)) return { pct: null, bad: true }
  const pct = !hasPct && n <= 1 ? round2(n * 100) : n
  if (pct < 0 || pct > 100) return { pct: null, bad: true }
  return { pct: pct || null, bad: false }
}

/** A premium after NCB / UPCC taken back to the one before them (whole when the cents are only
 *  rounding); null without a rate */
export function premiumBeforeDiscount(
  payable: number | null | undefined,
  ncb: number | null,
  upcc: number | null
): number | null {
  if (!payable || !(ncb || upcc) || (ncb || 0) >= 100 || (upcc || 0) >= 100) return null
  const t = discountGivenFromPayable(
    payable,
    ncb ? { type: 'pct', value: ncb } : null,
    upcc ? { type: 'pct', value: upcc } : null
  ).technical
  const whole = Math.round(t)
  return Math.abs(t - whole) < 0.05 ? whole : t
}

/** Days of a policy period shorter than a year, 0 = a full year (or no usable dates). A year ends
 *  on the same day of the next year or the day before it. */
export function shortPeriodDays(start?: string | null, end?: string | null): number {
  const day = (s?: string | null): number =>
    /^\d{4}-\d\d-\d\d/.test(s || '') ? Date.parse(`${String(s).slice(0, 10)}T00:00:00Z`) : NaN
  const from = day(start)
  const to = day(end)
  if (!(to > from)) return 0
  const year = day(addMonthsISO(String(start).slice(0, 10), 12))
  return year - to > 86400000 ? Math.round((to - from) / 86400000) : 0
}

/** The yearly premium behind a premium charged for some days (33,000, not 32,999.99) */
export function yearlyFromDays(charged: number, days: number): number {
  const yearly = (charged * 365) / days
  const whole = Math.round(yearly)
  return Math.abs(yearly - whole) < 0.05 ? whole : round2(yearly)
}

/** Add whole months to an ISO date, clamping to the last day of the target month
 *  (31 Jan + 1 month = 28/29 Feb, never 2/3 Mar). */
export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  const target = new Date(y, m - 1 + months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  const day = Math.min(d, lastDay)
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export type PremiumLolOption = {
  id: string
  label: string | null
  amount: number
  currency: string
  premiumAmount: number | null
  order: number
}

export interface PremiumContext {
  quotation: Quotation
  vessels: QuotationVessel[]
  piAlts: QuotationPIAlternative[]
  hullAlts: QuotationHullAlternative[]
  lolOptions: PremiumLolOption[]
  altVesselPrems: Record<string, number> // `${altId}:${quotationVesselId}` → premium
  discounts: QuotationDiscount[]
  /** War Settings default rates, used when the quotation stored none (as the quotation does) */
  warDefaults?: { rate?: number | null; excessRate?: number | null }
}

/** War, Section 2: the excess layer over Section 1. No amount (or one under Section 1) = 0 */
export const warSection2 = (s2Amount: number, s1Amount: number, rate: number): number =>
  Math.max(0, round2(((s2Amount - s1Amount) * rate) / 100))

/** What a quotation asks in all, before NCB / UPCC, for the lists and headings: with its IV and
 *  both War sections. Undefined = nothing entered on the quotation itself */
export function quotedPremium(
  q: Quotation,
  vessels: QuotationVessel[],
  warDefaults?: PremiumContext['warDefaults']
): number | undefined {
  if (q.quotationTypeCode === 'W' && q.warExcessEnabled && vessels.length) {
    const ctx: PremiumContext = {
      quotation: q,
      vessels,
      piAlts: [],
      hullAlts: [],
      lolOptions: [],
      altVesselPrems: {},
      discounts: [],
      warDefaults
    }
    return round2(vessels.reduce((t, v) => t + vesselTechnical(ctx, v, '', ''), 0)) || undefined
  }
  if (!q.premiumAmount) return undefined
  return round2(Number(q.premiumAmount) + (q.ivEnabled ? Number(q.ivPremiumAmount) || 0 : 0))
}

// Technical premium of ONE quotation vessel for the chosen alternative / LOL option.
// Fleet-level amounts (an alternative or LOL premium with no per-vessel breakdown, IV) are
// shared across the quotation's vessels in proportion to their own premiums (evenly if none).
export function vesselTechnical(
  ctx: PremiumContext,
  qv: QuotationVessel,
  altId: string,
  lolId: string
): number {
  const { quotation: q, vessels } = ctx
  const n = vessels.length || 1
  const share = (fleetAmount: number): number => fleetShare(fleetAmount, vessels, qv)

  if (q.quotationTypeCode === 'W' && q.warExcessEnabled) {
    const s1Amt = qv.agreedValue ?? q.agreedValue ?? 0
    const s2Amt = qv.warExcessAmount ?? q.warExcessAmount ?? 0
    const s1Rate = q.premiumRate ?? ctx.warDefaults?.rate ?? 0
    const s2Rate = q.warExcessRate ?? ctx.warDefaults?.excessRate ?? 0
    const s1Prem = qv.warSection1Premium ?? round2((s1Amt * s1Rate) / 100)
    const s2Prem = qv.warSection2Premium ?? warSection2(s2Amt, s1Amt, s2Rate)
    // Section-2-only cover charges the excess layer only (as the quotation premium)
    return round2(q.warSection2Only ? s2Prem : s1Prem + s2Prem)
  }

  const plain =
    n > 1
      ? (qv.premiumAmount ?? share(q.premiumAmount || 0))
      : qv.premiumAmount || q.premiumAmount || 0
  const hullAlt = ctx.hullAlts.find((a) => a.id === altId)
  const piAlt = ctx.piAlts.find((a) => a.id === altId)
  const lol = ctx.lolOptions.find((o) => o.id === lolId)
  let tech: number
  if (hullAlt) {
    const matrix = ctx.altVesselPrems[`${hullAlt.id}:${qv.id}`]
    if (matrix != null) tech = matrix
    else if (hullAlt.vesselScopeId)
      tech = hullAlt.vesselScopeId === qv.id ? (hullAlt.premiumAmount ?? plain) : plain
    else tech = hullAlt.premiumAmount != null ? share(hullAlt.premiumAmount) : plain
  } else if (
    piAlt &&
    n > 1 &&
    Object.keys(ctx.altVesselPrems).some((k) => k.startsWith(`${piAlt.id}:`))
  ) {
    // Fleet P&I / FD&D priced per vessel: the vessel's own premium under this alternative
    // (a vessel left empty is 0, as the quotation prints it, not a share of the others)
    tech = ctx.altVesselPrems[`${piAlt.id}:${qv.id}`] ?? 0
  } else if (piAlt && piAlt.premiumAmount != null) {
    tech = share(piAlt.premiumAmount)
  } else if (lol && lol.premiumAmount != null) {
    tech = share(lol.premiumAmount)
  } else {
    tech = plain
  }
  // Increased Value (Hull) adds on top of the hull premium
  if (q.ivEnabled && q.ivPremiumAmount) tech += share(q.ivPremiumAmount)
  return round2(tech)
}

export interface GivenDiscount {
  /** 'pct' = a percent, 'amount' = a fixed amount */
  type: 'pct' | 'amount'
  value: number
}

export interface DiscountGiven {
  technical: number
  ncbAmount: number
  upccAmount: number
  total: number
}

/**
 * The NCB/UPCC a client was given, worked back from the PAYABLE premium. As in quotations, NCB
 * is a percent of the technical premium and UPCC a percent of what is left after NCB (either
 * can be a fixed amount instead): payable = (technical x (1 - NCB%) - NCB amount) x
 * (1 - UPCC%) - UPCC amount. Used to reclaim the discount when a policy is cancelled.
 */
export function discountGivenFromPayable(
  payable: number,
  ncb: GivenDiscount | null,
  upcc: GivenDiscount | null
): DiscountGiven {
  const pct = (d: GivenDiscount | null): number =>
    d?.type === 'pct' ? Math.min(Math.max(d.value || 0, 0), 99.99) / 100 : 0
  const amt = (d: GivenDiscount | null): number =>
    d?.type === 'amount' ? Math.max(d.value || 0, 0) : 0
  const n = pct(ncb)
  const u = pct(upcc)
  const technical = round2(((payable + amt(upcc)) / (1 - u) + amt(ncb)) / (1 - n))
  const ncbAmount = ncb?.type === 'amount' ? round2(amt(ncb)) : round2(technical * n)
  const upccAmount =
    upcc?.type === 'amount' ? round2(amt(upcc)) : round2((technical - ncbAmount) * u)
  return { technical, ncbAmount, upccAmount, total: round2(ncbAmount + upccAmount) }
}

/** A premium taken apart: technical - NCB - UPCC - other quotation discounts = payable. What a
 *  converted policy stores (policy_documents.technical_premium...) and a renewal shows */
export interface PremiumBreakdown {
  technical: number
  /** null = a fixed amount (or no NCB) */
  ncbPercent: number | null
  ncbAmount: number
  upccPercent: number | null
  upccAmount: number
  /** The quotation's extra discounts, as one amount */
  otherDiscount: number
  payable: number
}

/** How the quotation's discounts take a technical premium down to the payable one (the same
 *  steps as computePayablePremium) */
export function premiumBreakdown(
  tech: number,
  q: PremiumDiscountSource,
  extra: ExtraDiscount[] = [],
  vessel?: VesselDiscountFlags | null
): PremiumBreakdown {
  const t = Number(tech) || 0
  const ncbOn = !!q.ncbEnabled && !vessel?.ncbExcluded
  const upccOn = !!q.upccEnabled && !vessel?.upccExcluded
  const ncbPct = ncbOn && q.ncbDiscountType !== 'amount' ? ncbPercentFor(q, vessel) : null
  const ncbAmount = !ncbOn
    ? 0
    : ncbPct != null
      ? round2((t * ncbPct) / 100)
      : round2(Number(q.ncbDiscountAmount) || 0)
  const upccPct = upccOn && q.upccDiscountType !== 'amount' ? upccPercentFor(q, vessel) : null
  const upccAmount = !upccOn
    ? 0
    : upccPct != null
      ? round2(((t - ncbAmount) * upccPct) / 100)
      : round2(Number(q.upccDiscountAmount) || 0)
  const payable = computePayablePremium(t, q, extra, vessel)
  return {
    technical: round2(t),
    ncbPercent: ncbOn ? ncbPct : null,
    ncbAmount,
    upccPercent: upccOn ? upccPct : null,
    upccAmount,
    otherDiscount: round2(t - ncbAmount - upccAmount - payable),
    payable
  }
}

/** The technical premium that gives this payable with the quotation's discounts (the payable is
 *  a straight line of the technical, so two points solve it). Used when the payable premium on a
 *  policy is typed instead of taken from the quotation */
export function technicalForPayable(
  payable: number,
  q: PremiumDiscountSource,
  extra: ExtraDiscount[] = [],
  vessel?: VesselDiscountFlags | null
): number {
  const big = 1_000_000
  const f0 = computePayablePremium(0, q, extra, vessel)
  const f1 = computePayablePremium(big, q, extra, vessel)
  const slope = (f1 - f0) / big
  if (!(slope > 0)) return round2(payable)
  return round2((payable - f0) / slope)
}

/** A stored breakdown moved to a new payable (premium edited on the policy): the rates stay,
 *  fixed amounts stay, the technical premium is worked back */
export function breakdownForNewPayable(b: PremiumBreakdown, payable: number): PremiumBreakdown {
  const given = discountGivenFromPayable(
    payable + (b.otherDiscount || 0),
    b.ncbPercent != null
      ? { type: 'pct', value: b.ncbPercent }
      : b.ncbAmount
        ? { type: 'amount', value: b.ncbAmount }
        : null,
    b.upccPercent != null
      ? { type: 'pct', value: b.upccPercent }
      : b.upccAmount
        ? { type: 'amount', value: b.upccAmount }
        : null
  )
  return {
    ...b,
    technical: given.technical,
    ncbAmount: given.ncbAmount,
    upccAmount: given.upccAmount,
    payable: round2(payable)
  }
}
