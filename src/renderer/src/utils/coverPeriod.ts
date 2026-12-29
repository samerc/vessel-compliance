import type { Quotation } from '../../../shared/types'
import { addMonthsISO } from '../../../shared/premium'

// The period of a policy or of its war declaration

export const DEFAULT_TIMEZONE_OPTIONS = [
  'Lebanon Local Standard Time',
  'GMT',
  'UTC',
  'CET',
  'EST',
  'PST'
]
/** The time zones of Policy Settings */
export async function loadTimezones(): Promise<string[]> {
  try {
    const list = JSON.parse((await window.api.getSetting('policy_timezones')) || '[]')
    return Array.isArray(list) && list.length ? list : DEFAULT_TIMEZONE_OPTIONS
  } catch {
    return DEFAULT_TIMEZONE_OPTIONS
  }
}

/** YYYY-MM-DD plus a number of days (local calendar, no time-zone shift) */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

/** The usual expiry for an inception: `months` later at the same time (00:00 inception → the
 *  day before at 23:59) */
export function defaultExpiry(
  inceptionDate: string,
  inceptionTime: string,
  months: number
): { expiryDate: string; expiryTime: string } {
  const end = addMonthsISO(inceptionDate, months)
  if (inceptionTime === '00:00') return { expiryDate: addDaysISO(end, -1), expiryTime: '23:59' }
  return { expiryDate: end, expiryTime: inceptionTime }
}

export function quotationPeriodMonths(q: Quotation | null | undefined): number {
  const m = Number(q?.proRataMonths)
  return q?.isProRata && m > 0 ? m : 12
}
