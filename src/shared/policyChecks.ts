/**
 * Checks on a policy's period and instalments, shared by the converter, the policy editor and
 * the pre-export checklist. Dates are YYYY-MM-DD, times HH:MM. Each returns the first problem
 * as a sentence for the user, or null.
 */

export interface PolicyPeriod {
  inceptionDate: string
  inceptionTime?: string | null
  expiryDate: string
  expiryTime?: string | null
}

export interface InstalmentLine {
  dueDate: string
  amount: number
}

type Fmt = (iso: string) => string
const plain: Fmt = (iso) => iso

function monthsBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return (y2 - y1) * 12 + (m2 - m1) + (d2 - d1) / 31
}

/** The expiry after the inception, and a period no longer than two years (a mistyped year) */
export function periodProblem(p: PolicyPeriod, fmt: Fmt = plain): string | null {
  const inc = (p.inceptionDate || '').slice(0, 10)
  const exp = (p.expiryDate || '').slice(0, 10)
  if (!inc || !exp) return null
  const start = `${inc}T${p.inceptionTime || '00:00'}`
  const end = `${exp}T${p.expiryTime || '00:00'}`
  if (end <= start)
    return `The expiry (${fmt(exp)}) must be after the inception (${fmt(inc)}): check the dates`
  if (monthsBetween(inc, exp) > 24)
    return `The period runs from ${fmt(inc)} to ${fmt(exp)}, more than 2 years: check the expiry year`
  return null
}

/** Each instalment due within the period and after the one before; with a premium, the
 *  instalments add up to it */
export function instalmentProblem(
  lines: InstalmentLine[],
  period: PolicyPeriod,
  premium?: number | null,
  fmt: Fmt = plain
): string | null {
  const inc = (period.inceptionDate || '').slice(0, 10)
  const exp = (period.expiryDate || '').slice(0, 10)
  for (let i = 0; i < lines.length; i++) {
    const d = (lines[i].dueDate || '').slice(0, 10)
    if (!d) continue
    if (inc && d < inc)
      return `Instalment ${i + 1} is due on ${fmt(d)}, before the inception (${fmt(inc)})`
    if (exp && d > exp)
      return `Instalment ${i + 1} is due on ${fmt(d)}, after the expiry (${fmt(exp)})`
    const prev = i > 0 ? (lines[i - 1].dueDate || '').slice(0, 10) : ''
    if (prev && d < prev)
      return `Instalment ${i + 1} (${fmt(d)}) is due before instalment ${i} (${fmt(prev)}): check the order`
  }
  if (premium != null && premium > 0 && lines.length > 0) {
    const sum = Math.round(lines.reduce((t, l) => t + (Number(l.amount) || 0), 0) * 100) / 100
    if (Math.abs(sum - premium) > 0.01) {
      const n = (x: number): string => x.toLocaleString(undefined, { maximumFractionDigits: 2 })
      return `The instalments add up to ${n(sum)} but the premium is ${n(premium)}`
    }
  }
  return null
}
