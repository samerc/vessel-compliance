import {
  advicesOf,
  premiumPayable,
  splitAmount,
  type EndorsementPremium
} from '../../../shared/endorsementPage'
import { countDays } from './premiumCalc'

// The premium of an endorsement while it is being typed: what follows from the dates and the
// yearly premium is worked out again until the user types over it.

export interface PremiumDraft {
  isReturn: boolean
  currency: string
  annual: number | null
  ncb: number | null
  proRata: boolean
  /** Typed over the calculation; null = as calculated */
  amount: number | null
  advice: boolean
  /** A payment's amount is typed over the equal parts, or null */
  payments: { date: string; amount: number | null }[]
  commission: number
  broker: EndorsementPremium['broker']
  bankId: string | null
  bank: string
}

/** What a new premium starts with, for one policy */
export interface PremiumStart {
  currency: string
  commission: number
  broker: EndorsementPremium['broker']
  /** The policy is taken without a broker: no commission */
  direct: boolean
  /** % the policy has: suggested with a yearly premium */
  ncb: number | null
  /** Due dates of the policy, in order (none known for a policy typed by hand) */
  dueDates: string[]
  bankId: string | null
  bank: string
}

export const newPremium = (s: PremiumStart): PremiumDraft => ({
  isReturn: false,
  currency: s.currency,
  annual: null,
  ncb: null,
  proRata: true,
  amount: null,
  advice: true,
  payments: [{ date: '', amount: null }],
  commission: s.commission,
  broker: s.broker,
  bankId: s.bankId,
  bank: s.bank
})

/** Days left from the effective date, of the days of the policy; null = its dates are not known */
export function daysLeft(
  from: string,
  effective: string,
  to: string
): { left: number; total: number } | null {
  const days = countDays(from, to).days
  if (!days || !effective) return null
  // 30 March to 29 March is a full year: its last day is covered too
  const next = new Date(`${to}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const last = next.toISOString().slice(5, 10) === from.slice(5, 10) ? 1 : 0
  const total = days + last
  return {
    left: effective > to ? 0 : Math.min(total, countDays(effective, to).days + last),
    total
  }
}

export const calculatedAmount = (
  d: PremiumDraft,
  days: { left: number; total: number } | null
): number => (d.annual ? premiumPayable(d.annual, d.ncb, d.proRata ? days : null) : 0)

/** As the endorsement keeps it */
export function premiumOf(
  d: PremiumDraft,
  days: { left: number; total: number } | null,
  text: string,
  /** Due dates of the policy: a return premium names the instalment it is credited against */
  dueDates: string[] = []
): EndorsementPremium {
  const amount = d.amount ?? calculatedAmount(d, days)
  const { payments } = d
  // Payments typed keep their amount, the others share what is left
  const typed = payments.reduce((s, p) => s + (p.amount ?? 0), 0)
  const free = payments.filter((p) => p.amount == null).length
  const parts = free ? splitAmount(Math.max(0, amount - typed), free) : []
  // A return may have no date: it is credited as a whole
  const listed = d.advice && !(d.isReturn && payments.every((p) => !p.date)) ? payments : []
  return {
    isReturn: d.isReturn,
    currency: d.currency,
    annual: d.annual || null,
    ncb: d.ncb || null,
    proRata: !!d.annual && d.proRata && !!days,
    amount,
    advice: d.advice,
    instalments: listed.map((p) => ({
      date: p.date,
      amount: p.amount ?? parts.shift() ?? 0,
      ...(d.isReturn && { no: dueDates.indexOf(p.date) + 1 || null })
    })),
    commission: d.commission,
    broker: d.broker,
    bankId: d.bankId,
    bank: d.bank,
    text
  }
}

/** One saved, opened again */
export function premiumDraftOf(
  p: EndorsementPremium,
  days: { left: number; total: number } | null
): PremiumDraft {
  const d: PremiumDraft = {
    isReturn: p.isReturn,
    currency: p.currency,
    annual: p.annual,
    ncb: p.ncb,
    proRata: p.annual ? p.proRata : true,
    amount: null,
    advice: p.advice,
    payments: p.instalments.length
      ? p.instalments.map((i) => ({ date: i.date, amount: null }))
      : [{ date: '', amount: null }],
    commission: p.commission,
    broker: p.broker,
    bankId: p.bankId,
    bank: p.bank
  }
  if (calculatedAmount(d, days) !== p.amount) d.amount = p.amount
  const even = splitAmount(p.amount, p.instalments.length || 1)
  if (p.instalments.some((i, n) => i.amount !== even[n]))
    d.payments = p.instalments.map((i) => ({ date: i.date, amount: i.amount }))
  return d
}

/** "Debit Advice and Credit Advice Commission" */
export const adviceNames = (p: EndorsementPremium): string =>
  Object.values(advicesOf(p)).filter(Boolean).join(' and ')
