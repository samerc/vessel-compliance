/**
 * The return premium of a policy cancelled on a date and time, pro-rata to the HOUR (user
 * 2026-12-02: the time of a sale must count): the time left from the cancellation to the expiry
 * over the policy's own period, both in days with decimals (an end at 23:59 = the end of that
 * day), less the NCB/UPCC reclaimed when the user chooses to. The premium split is the Pro-Rata
 * calculator's (calcProRataPremium). Used by the policy's Cancel Policy, Vessel sold and the
 * Pro-Rata calculator.
 *
 * Reclaim basis (user 2026-12-18, both offered, NCB and UPCC alike):
 * - 'onRisk' (default, the office's way): the discount given x the days on risk / the policy's
 *   days. The days not run are settled by the credit itself (on the premium paid)
 * - 'full': the whole discount given is taken off the credit
 *
 * Non-refundable (user 2026-12-22): the part of the premium that is non-refundable (a 1st
 * instalment marked so, or a percentage) is never returned: the return is at most the premium
 * less that part. The caller leaves `nonRefundable` out when the user makes an exception.
 */
import {
  calcProRataPremium,
  discountGivenFromPayable,
  distributeInstalments,
  round2,
  type DiscountGiven,
  type GivenDiscount
} from './premiumCalc'

export interface CancellationInput {
  /** Annual payable premium */
  annualPremium: number
  inceptionDate: string
  inceptionTime?: string | null
  expiryDate: string
  expiryTime?: string | null
  cancelDate: string
  cancelTime?: string | null
  commissionPct?: number
  /** null = nothing reclaimed */
  reclaim?: {
    ncb: GivenDiscount | null
    upcc: GivenDiscount | null
    basis?: ReclaimBasis
  } | null
  /** The policy's instalment dates: the return is spread over them (bottom-fill) */
  instalments?: { instalmentNumber: number; dueDate: string }[]
  /**
   * The non-refundable part kept (an amount), and the instalments it is (those get no return).
   * Null / 0 = everything refundable
   */
  nonRefundable?: { amount: number; instalmentNumbers?: number[] } | null
}

/**
 * The non-refundable part of a policy's premium: its instalments marked non-refundable, else
 * the non-refundable percentage of the premium
 */
export function nonRefundablePart(
  annualPremium: number,
  instalments: {
    instalmentNumber: number
    premiumAmount?: number | null
    isNonRefundable?: boolean
  }[],
  type?: string | null,
  percent?: number | null
): { amount: number; instalmentNumbers: number[]; label: string } | null {
  const marked = instalments.filter((i) => i.isNonRefundable)
  if (marked.length > 0) {
    const amount = round2(marked.reduce((t, i) => t + (Number(i.premiumAmount) || 0), 0))
    if (amount > 0)
      return {
        amount,
        instalmentNumbers: marked.map((i) => i.instalmentNumber),
        label:
          marked.length === 1 && marked[0].instalmentNumber === 1
            ? 'the 1st instalment'
            : `instalment${marked.length > 1 ? 's' : ''} ${marked.map((i) => i.instalmentNumber).join(', ')}`
      }
  }
  if (type === 'percentage' && Number(percent) > 0 && annualPremium > 0)
    return {
      amount: round2((annualPremium * Number(percent)) / 100),
      instalmentNumbers: [],
      label: `${Number(percent)}% of the premium`
    }
  return null
}

export type ReclaimBasis = 'onRisk' | 'full'

export const RECLAIM_BASIS_LABEL: Record<ReclaimBasis, string> = {
  onRisk: 'For the period on risk',
  full: 'The full discount'
}

/** The NCB/UPCC taken back: all of it, or its share for the days the vessel was on risk */
export function reclaimedAmount(
  givenTotal: number,
  basis: ReclaimBasis,
  onRiskDays: number,
  totalDays: number
): number {
  if (!(givenTotal > 0)) return 0
  if (basis === 'full') return round2(givenTotal)
  if (!(totalDays > 0)) return 0
  return round2((givenTotal * Math.max(0, Math.min(onRiskDays, totalDays))) / totalDays)
}

export interface CancellationResult {
  /** Days with decimals (hours / 24), rounded to 2 decimals */
  totalDays: number
  remainingDays: number
  /** Pro-rata return before any reclaim */
  grossReturn: number
  /** The whole discount given (technical premium, NCB, UPCC) */
  given: DiscountGiven | null
  /** What is taken off the credit (= given.total on 'full', its on-risk share on 'onRisk') */
  reclaimed: number
  reclaimBasis: ReclaimBasis
  /** Days the vessel was on risk (total - remaining) */
  onRiskDays: number
  /** Taken off the return because that part of the premium is non-refundable */
  nonRefundableHeld: number
  returnPremium: number
  returnCommission: number
  instalments: {
    instalmentNumber: number
    dueDate: string
    premiumAmount: number
    commissionAmount: number
  }[]
}

/** "2026-02-15" + "14:30" -> "2026-02-15T14:30" (no time = 12:00) */
export const atTime = (date: string, time?: string | null): string =>
  `${(date || '').slice(0, 10)}T${(time || '12:00').slice(0, 5)}`

/** Minutes since the epoch of "YYYY-MM-DDTHH:MM", read as UTC so summer time never shifts it */
function minutesOf(stamp: string): number {
  const t = Date.parse(`${stamp}:00Z`)
  return Number.isNaN(t) ? NaN : t / 60000
}

/** The period's end: 23:59 is the end of that day (a policy "to 23:59" runs the whole day) */
function endMinutes(date: string, time?: string | null): number {
  const m = minutesOf(atTime(date, time))
  return (time || '').slice(0, 5) === '23:59' ? m + 1 : m
}

const days2 = (minutes: number): number => Math.round((minutes / 1440) * 100) / 100

/**
 * Days with decimals between two "YYYY-MM-DDTHH:MM" stamps, to the minute (an end at 23:59 =
 * the end of that day). The Pro-Rata calculator counts this way since 2026-12-18
 */
export function daysBetween(startStamp: string, endStamp: string): number {
  if (!startStamp || !endStamp) return 0
  const start = minutesOf(atTime(startStamp, startStamp.slice(11, 16) || null))
  const end = endMinutes(endStamp, endStamp.slice(11, 16) || null)
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0
  return (end - start) / 1440
}

export function calcCancellation(i: CancellationInput): CancellationResult | null {
  if (!i.inceptionDate || !i.expiryDate || !i.cancelDate || !(i.annualPremium > 0)) return null
  const start = minutesOf(atTime(i.inceptionDate, i.inceptionTime))
  const end = endMinutes(i.expiryDate, i.expiryTime)
  const at = minutesOf(atTime(i.cancelDate, i.cancelTime))
  if ([start, end, at].some(Number.isNaN)) return null
  const totalMin = end - start
  if (totalMin <= 0) return null
  // Cancelled before inception: the whole premium; after expiry: nothing
  const remainingMin = at <= start ? totalMin : Math.max(0, Math.min(end - at, totalMin))
  const total = totalMin / 1440
  const remaining = remainingMin / 1440
  let given: DiscountGiven | null = null
  const reclaimBasis: ReclaimBasis = i.reclaim?.basis || 'onRisk'
  if (i.reclaim) {
    given = discountGivenFromPayable(i.annualPremium, i.reclaim.ncb, i.reclaim.upcc)
    if (given.total <= 0) given = null
  }
  const reclaimed = given ? reclaimedAmount(given.total, reclaimBasis, total - remaining, total) : 0
  const commissionPct = i.commissionPct || 0
  // The return is at most the refundable part of the premium
  const nr = Math.max(0, i.nonRefundable?.amount || 0)
  const net = calcProRataPremium(remaining, i.annualPremium, total, 1, 0, reclaimed).proRataPremium
  const cap = Math.max(0, round2(i.annualPremium - nr))
  const nonRefundableHeld = nr > 0 && net > cap ? round2(net - cap) : 0
  const calc = calcProRataPremium(
    remaining,
    i.annualPremium,
    total,
    1,
    commissionPct,
    reclaimed + nonRefundableHeld
  )
  const returnPremium = Math.max(0, calc.proRataPremium)
  // Spread over the refundable instalments only (a non-refundable one gets nothing back)
  const nrNums = new Set(i.nonRefundable?.instalmentNumbers || [])
  const refundable = (i.instalments || []).filter((x) => !nrNums.has(x.instalmentNumber))
  const refundableAnnual = nrNums.size > 0 ? cap : i.annualPremium
  const spread =
    refundable.length > 0 && returnPremium > 0
      ? distributeInstalments(returnPremium, refundableAnnual, refundable, commissionPct)
      : []
  // The last ones of the policy, under their own numbers
  const instalments = spread.map((x, n) => ({
    ...x,
    instalmentNumber: refundable[refundable.length - spread.length + n].instalmentNumber
  }))
  return {
    totalDays: days2(totalMin),
    remainingDays: days2(remainingMin),
    grossReturn: calc.grossProRataPremium,
    given,
    reclaimed,
    reclaimBasis,
    onRiskDays: days2(totalMin - remainingMin),
    nonRefundableHeld,
    returnPremium,
    returnCommission: calc.commissionTotal,
    instalments
  }
}

/**
 * NCB / UPCC as written in a vessel's policy: "10%", "12.5", "0.05" (= 5%), or an amount
 * ("2000"). Nothing / 0 = none.
 */
export function parseGivenText(text: string | null | undefined): GivenDiscount | null {
  const t = (text || '').trim()
  if (!t) return null
  const pct = t.match(/^(\d+(?:[.,]\d+)?)\s*%$/)
  if (pct) {
    const v = Number(pct[1].replace(',', '.'))
    return v > 0 ? { type: 'pct', value: v } : null
  }
  const n = Number(t.replace(/[\s,]/g, ''))
  if (!Number.isFinite(n) || n <= 0) return null
  if (n < 1) return { type: 'pct', value: Math.round(n * 100000) / 1000 }
  if (n <= 100) return { type: 'pct', value: n }
  return { type: 'amount', value: n }
}

/** "January 5, 2026 at 14:30" for the cancellation endorsement */
export function cancellationWhen(date: string, time?: string | null): string {
  if (!date) return 'the date hereof'
  const d = new Date(`${date.slice(0, 10)}T12:00`)
  const day = d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
  return time ? `${day} at ${time.slice(0, 5)} hours` : day
}

/** The endorsement's sentence on the NCB/UPCC taken back */
export function reclaimSentence(res: CancellationResult, currency: string): string {
  if (!res.given || !(res.reclaimed > 0)) return ''
  const m = (n: number): string =>
    n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (res.reclaimBasis === 'full')
    return `<p>The No Claims Bonus / UPCC of ${currency} ${m(res.given.total)} granted on this policy is reclaimed and deducted from the return premium.</p>`
  const d = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return `<p>The No Claims Bonus / UPCC of ${currency} ${m(res.given.total)} granted on this policy is reclaimed for the period on risk: ${currency} ${m(res.given.total)} x ${d(res.onRiskDays)}/${d(res.totalDays)} = ${currency} ${m(res.reclaimed)}, deducted from the return premium.</p>`
}
