import type { PolicyEndorsement, SalePolicy } from '../../../shared/types'
import { isReinstatement } from '../../../shared/policyUndo'
import { formatDate } from './dateUtils'
import { ok } from './ipc'
import { round2, type GivenDiscount } from './premiumCalc'
import {
  atTime,
  calcCancellation,
  daysBetween,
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
  /** In how many instalments the policy was paid; undefined = not known */
  of?: number
  /** What the client paid for the whole period: what its instalments are worked out from */
  paid?: number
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
  /** What its endorsements charged or gave back; undefined = not read yet */
  endorsed?: EndorsedPremium[]
  /** The part of them that was not run goes back too */
  withEndorsed?: boolean
}

/** The premium of an endorsement; negative = it gave back */
export interface EndorsedPremium {
  number: number
  subject: string
  date: string
  amount: number
}

/** The issued endorsements with a premium. A cancellation and what withdrew it cancel out */
export const endorsedPremiums = (list: PolicyEndorsement[]): EndorsedPremium[] =>
  list
    .filter(
      (e) =>
        (e.status === 'exported' || !!e.signedAt) &&
        !e.isCancellation &&
        !e.page?.reinstate &&
        !isReinstatement(e.subject) &&
        !!Number(e.premiumAmount) &&
        !!e.effectiveDate
    )
    .map((e) => ({
      number: e.endorsementNumber,
      subject: e.subject || '',
      date: String(e.effectiveDate).slice(0, 10),
      amount: Number(e.premiumAmount)
    }))

/** Their part from the cancellation to the end of the policy */
export function endorsedReturn(
  list: EndorsedPremium[],
  policy: Pick<SalePolicy, 'inceptionTime' | 'expiryDate' | 'expiryTime'>,
  date: string,
  time?: string | null
): number {
  const end = atTime(policy.expiryDate || '', policy.expiryTime)
  return round2(
    list.reduce((sum, e) => {
      const all = daysBetween(atTime(e.date, policy.inceptionTime), end)
      const left = Math.min(all, daysBetween(atTime(date, time), end))
      return sum + (all > 0 && date ? round2((e.amount * left) / all) : 0)
    }, 0)
  )
}

/** The return of the policy with that of its endorsements, on the last instalment */
export function withEndorsedReturn<
  T extends Pick<CancellationResult, 'returnPremium' | 'returnCommission' | 'instalments'>
>(res: T, extra: number, commissionPct: number): T {
  if (!extra) return res
  const returnPremium = Math.max(0, round2(res.returnPremium + extra))
  const last = res.instalments[res.instalments.length - 1]
  const premiumAmount = last ? round2(last.premiumAmount + extra) : 0
  return {
    ...res,
    returnPremium,
    returnCommission: round2((returnPremium * commissionPct) / 100),
    // Less than the last one: credited as a whole
    instalments:
      premiumAmount > 0
        ? [
            ...res.instalments.slice(0, -1),
            {
              ...last,
              premiumAmount,
              commissionAmount: round2((premiumAmount * commissionPct) / 100)
            }
          ]
        : []
  }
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
/** Which discounts were given: "NCB", "UPCC", "NCB/UPCC"; '' = none, nothing to reclaim */
export const givenName = (ncb: DiscountField, upcc: DiscountField): string =>
  [asGiven(ncb) && 'NCB', asGiven(upcc) && 'UPCC'].filter(Boolean).join('/')
/** A policy made in the app without commission has none; one typed on a vessel has to be asked */
export const needsCommission = (p: SalePolicy): boolean =>
  p.viaBroker && (!p.policyDocId || Number(p.commissionPercent) > 0)
export const money = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Days with decimals from the hourly pro-rata: "365", "30.92" */
export const daysText = (d: number): string => (Number.isInteger(d) ? String(d) : d.toFixed(2))

/** The premium of a hand-filled policy is before its NCB / UPCC, as in the register, unless the
 *  record says otherwise */
export const premiumIsBefore = (p: SalePolicy): boolean =>
  !p.afterDiscount && !!(parseGivenText(p.ncbText) || parseGivenText(p.upccText))

/** What was paid for a cancelled policy typed on the vessel, and its due dates when read */
export async function paidOnRecord(id: string): Promise<{ paid?: number; dueDates: string[] }> {
  try {
    const p = ok(await window.api.getVesselPolicyForCancel(id))
    return p.policyDocId
      ? { dueDates: [] }
      : { paid: premiumPaid(p) || undefined, dueDates: p.dueDates || [] }
  } catch {
    // Only its instalments cannot be worked out
    return { dueDates: [] }
  }
}

/** What the client paid */
export function premiumPaid(
  p: SalePolicy,
  c: Pick<PolicyChoice, 'premiumIsBefore' | 'ncb' | 'upcc'> = {
    premiumIsBefore: premiumIsBefore(p),
    ncb: asField(parseGivenText(p.ncbText)),
    upcc: asField(parseGivenText(p.upccText))
  }
): number {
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
): CancellationResult | null => {
  const res = calcCancellation({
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
  return res && c.withEndorsed
    ? withEndorsedReturn(res, endorsedPart(p, c, date, time), parseFloat(c.commission) || 0)
    : res
}

export const endorsedPart = (
  p: SalePolicy,
  c: PolicyChoice,
  date: string,
  time: string
): number => {
  const { from, to } = periodTimes(p)
  return endorsedReturn(
    c.endorsed || [],
    { inceptionTime: from, expiryDate: p.expiryDate, expiryTime: to },
    date,
    time
  )
}

/** The instalments of a policy typed in Word, from its signed scan */
export const dueInstalments = (p: SalePolicy): PolicyChoice['instalments'] =>
  (p.dueDates || []).map((dueDate, i) => ({ instalmentNumber: i + 1, dueDate }))

/** The same policy paid in `n` instalments (0 = not known). Their dates only when they were read */
export const instalmentsOf = (p: SalePolicy, n: number): PolicyChoice['instalments'] =>
  p.dueDates?.length === n
    ? dueInstalments(p)
    : Array.from({ length: n }, (_, i) => ({ instalmentNumber: i + 1, dueDate: '' }))

/** " Credited in 2 of 4 instalments: 4,225.00 (10/09/2026) + 9,125.00 (10/12/2026)." */
export const creditedNote = (list: { date: string; amount: number }[], of: number): string =>
  of > 1 && list.length
    ? ` Credited in ${list.length} of ${of} instalments: ${list
        .map((i) => money(i.amount) + (i.date ? ` (${formatDate(i.date)})` : ''))
        .join(' + ')}.`
    : ''
function creditedInNote(line: string): Pick<CancelReturn, 'instalments' | 'of'> {
  const found =
    / Credited in \d+ of (\d+) instalments: ((?:[\d,]+\.\d\d(?: \(\d\d\/\d\d\/\d{4}\))?(?: \+ )?)+)/.exec(
      line
    )
  if (!found) return { instalments: [] }
  return {
    of: Number(found[1]),
    instalments: found[2].split(' + ').map((x) => {
      const [, amount, d, m, y] = /^([\d,.]+?\.\d\d)(?: \((\d\d)\/(\d\d)\/(\d{4})\))?/.exec(x) || []
      return { date: y ? `${y}-${m}-${d}` : '', amount: Number((amount || '').replace(/,/g, '')) }
    })
  }
}

/** Dated, or one of several of the policy; a single one without a date is the whole amount */
const creditedIn = (
  res: CancellationResult,
  c: PolicyChoice
): { date: string; amount: number }[] =>
  c.instalments.length > 1 || res.instalments.some((i) => i.dueDate)
    ? res.instalments.map((i) => ({ date: i.dueDate, amount: i.premiumAmount }))
    : []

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
        instalments: creditedIn(res, c),
        // Another number of instalments was chosen: the dates read are not those
        dueDates: p.dueDates?.length === c.instalments.length ? p.dueDates : [],
        of: c.instalments.length || undefined,
        // One made in the app has its own instalments
        paid: p.policyDocId ? undefined : premiumPaid(p, c)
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
        (c.withEndorsed ? ', with its endorsements' : '') +
        ').' +
        (parseFloat(c.commission) > 0
          ? ` Commission ${parseFloat(c.commission)}% = ${cur} ${money(res.returnCommission)}.`
          : '') +
        creditedNote(creditedIn(res, c), c.instalments.length)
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
        ...creditedInNote(last),
        dueDates: []
      }
    : null
}
