import type { SalePolicy } from '../../../shared/types'
import { round2, type GivenDiscount } from './premiumCalc'
import {
  calcCancellation,
  nonRefundablePart,
  parseGivenText,
  type CancellationResult,
  type ReclaimBasis
} from './cancellationCalc'

/** What goes back to the client of a cancelled policy, for its endorsement */
export interface CancelReturn {
  amount: number
  /** %, null = the usual one */
  commission: number | null
  /** The instalments it is credited against */
  instalments: { date: string; amount: number }[]
  /** Every due date of the policy */
  dueDates: string[]
}

/** What the user chose for one policy being cancelled (Vessel sold, Cancel policy on a vessel) */
/** 'plain' = cancelled without working out a return premium */
/** 'wait' = stays active until its own broker or client cancels */
export type SaleAction = 'advice' | 'quiet' | 'plain' | 'wait' | 'leave'
export const NOT_CALCULATED = ' Return premium not calculated.'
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
  /** The premium on the vessel is before its NCB / UPCC: they are taken off first */
  premiumIsBefore: boolean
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

/** The premium of a hand-filled policy is before its NCB / UPCC, as in the register, unless the
 *  record says otherwise */
export const premiumIsBefore = (p: SalePolicy): boolean =>
  !p.afterDiscount && !!(parseGivenText(p.ncbText) || parseGivenText(p.upccText))

/** What the client paid */
export function premiumPaid(p: SalePolicy, c: PolicyChoice): number {
  const premium = Number(p.premium) || 0
  if (!c.premiumIsBefore || p.policyDocId) return premium
  return [asGiven(c.ncb), asGiven(c.upcc)].reduce(
    (left, d) =>
      !d
        ? left
        : Math.max(0, round2(d.type === 'pct' ? left * (1 - d.value / 100) : left - d.value)),
    premium
  )
}

/** The times of its period. A policy typed in Word has none here: from 00:00 as its endorsement
 *  prints, and one from 10 June to 9 June covers its last day */
export function periodTimes(p: SalePolicy): { from: string | null; to: string | null } {
  if (p.policyDocId) return { from: p.inceptionTime, to: p.expiryTime }
  const next = new Date(`${(p.expiryDate || '').slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(next.getTime())) return { from: '00:00', to: '00:00' }
  next.setUTCDate(next.getUTCDate() + 1)
  const lastDay = next.toISOString().slice(5, 10) === (p.inceptionDate || '').slice(5, 10)
  return { from: p.inceptionTime || '00:00', to: p.expiryTime || (lastDay ? '23:59' : '00:00') }
}

/** The return premium of a policy cancelled at that moment; null = premium or dates missing */
export const returnFor = (
  p: SalePolicy,
  c: PolicyChoice,
  date: string,
  time: string
): CancellationResult | null =>
  calcCancellation({
    annualPremium: premiumPaid(p, c),
    inceptionDate: p.inceptionDate || '',
    inceptionTime: periodTimes(p).from,
    expiryDate: p.expiryDate || '',
    expiryTime: periodTimes(p).to,
    cancelDate: date,
    cancelTime: time,
    commissionPct: parseFloat(c.commission) || 0,
    reclaim: c.reclaim
      ? { ncb: asGiven(c.ncb), upcc: asGiven(c.upcc), basis: c.reclaimBasis }
      : null,
    instalments: c.action === 'leave' ? [] : c.instalments,
    nonRefundable: c.refundNR ? null : nrPartOf(p, c)
  })

/** The instalments of a policy typed in Word, from its signed scan */
export const dueInstalments = (p: SalePolicy): PolicyChoice['instalments'] =>
  (p.dueDates || []).map((dueDate, i) => ({ instalmentNumber: i + 1, dueDate }))

/** For its cancellation endorsement; null = nothing goes back */
export const creditFor = (
  p: SalePolicy,
  c: PolicyChoice,
  res: CancellationResult | null
): CancelReturn | null =>
  res && res.returnPremium > 0
    ? {
        amount: res.returnPremium,
        commission: parseFloat(c.commission) > 0 ? parseFloat(c.commission) : null,
        instalments: res.instalments.map((i) => ({ date: i.dueDate, amount: i.premiumAmount })),
        dueDates: p.dueDates || []
      }
    : null

/** The figures as written in the policy's notes (starts with a space) */
export const returnNote = (res: CancellationResult | null, c: PolicyChoice, cur: string): string =>
  c.action === 'plain'
    ? NOT_CALCULATED
    : res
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

const cancelledLine = (notes: string | null | undefined): string =>
  (notes || '').split('\n').findLast((l) => /^Cancelled /.test(l)) || ''

/** Read back from the notes, for an endorsement written after the cancellation */
export const timeInNotes = (notes: string | null | undefined): string | undefined =>
  /^Cancelled \S+ (\d\d:\d\d)/.exec(cancelledLine(notes))?.[1]
export function creditInNotes(notes: string | null | undefined): CancelReturn | null {
  const last = cancelledLine(notes)
  const amount = Number(/ Return premium \S+ ([\d,]+\.\d\d) \(/.exec(last)?.[1].replace(/,/g, ''))
  return amount > 0
    ? {
        amount,
        commission: Number(/ Commission ([\d.]+)% = /.exec(last)?.[1]) || null,
        instalments: [],
        dueDates: []
      }
    : null
}
