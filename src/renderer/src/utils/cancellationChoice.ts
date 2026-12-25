import type { SalePolicy } from '../../../shared/types'
import type { GivenDiscount } from './premiumCalc'
import {
  calcCancellation,
  nonRefundablePart,
  type CancellationResult,
  type ReclaimBasis
} from './cancellationCalc'

/** What the user chose for one policy being cancelled (Vessel sold, Cancel policy on a vessel) */
export type SaleAction = 'advice' | 'quiet' | 'leave'
export interface DiscountField {
  type: GivenDiscount['type']
  value: string
}
export interface PolicyChoice {
  action: SaleAction
  reclaim: boolean
  reclaimBasis: ReclaimBasis
  ncb: DiscountField
  upcc: DiscountField
  instalments: {
    instalmentNumber: number
    dueDate: string
    premiumAmount?: number
    isNonRefundable?: boolean
  }[]
  /** An exception: the non-refundable part is refunded too */
  refundNR: boolean
  /** Commission %, as typed (asked for when a broker policy has none) */
  commission: string
}

/** The non-refundable part of a policy made in the app (none for one entered on the vessel) */
export const nrPartOf = (
  p: SalePolicy,
  c: PolicyChoice | undefined
): ReturnType<typeof nonRefundablePart> =>
  p.policyDocId && c
    ? nonRefundablePart(
        Number(p.premium) || 0,
        c.instalments,
        p.nonRefundableType,
        p.nonRefundablePercent
      )
    : null

export const asField = (d: GivenDiscount | null): DiscountField =>
  d && d.value > 0 ? { type: d.type, value: String(d.value) } : { type: 'pct', value: '' }
const asGiven = (d: DiscountField): GivenDiscount | null =>
  parseFloat(d.value) > 0 ? { type: d.type, value: parseFloat(d.value) } : null
export const money = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Days with decimals from the hourly pro-rata: "365", "30.92" */
export const daysText = (d: number): string => (Number.isInteger(d) ? String(d) : d.toFixed(2))

/** The return premium of a policy cancelled at that moment; null = premium or dates missing */
export const returnFor = (
  p: SalePolicy,
  c: PolicyChoice,
  date: string,
  time: string
): CancellationResult | null =>
  calcCancellation({
    annualPremium: Number(p.premium) || 0,
    inceptionDate: p.inceptionDate || '',
    inceptionTime: p.inceptionTime,
    expiryDate: p.expiryDate || '',
    expiryTime: p.expiryTime,
    cancelDate: date,
    cancelTime: time,
    commissionPct: parseFloat(c.commission) || 0,
    reclaim: c.reclaim
      ? { ncb: asGiven(c.ncb), upcc: asGiven(c.upcc), basis: c.reclaimBasis }
      : null,
    instalments: c.action === 'advice' ? c.instalments : [],
    nonRefundable: c.refundNR ? null : nrPartOf(p, c)
  })

/** The figures as written in the policy's notes (starts with a space) */
export const returnNote = (res: CancellationResult | null, c: PolicyChoice, cur: string): string =>
  res
    ? ` Return premium ${cur} ${money(res.returnPremium)} (${daysText(res.remainingDays)}/${daysText(res.totalDays)} days` +
      (res.given
        ? `, NCB/UPCC ${cur} ${money(res.reclaimed)} reclaimed` +
          (res.reclaimBasis === 'onRisk'
            ? ` for ${daysText(res.onRiskDays)} days on risk (of ${money(res.given.total)} given)`
            : '')
        : '') +
      ').' +
      (parseFloat(c.commission) > 0
        ? ` Commission ${parseFloat(c.commission)}% = ${cur} ${money(res.returnCommission)}.`
        : '')
    : ' No return premium worked out (premium or dates missing).'
