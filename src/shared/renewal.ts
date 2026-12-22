// Shared by the renewal code (main) and the quotation editor (renderer)

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

/** 2027-02-04 -> "February 4, 2027" (the wording quotations use) */
export function fmtNiceDate(iso: string): string {
  if (!iso) return iso
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`
}

/** A renewal's period: "12 months from February 4, 2027" (the editor's suggestion wording, which
 *  the Premium tab reads back as 12 months) */
export function renewalPeriodText(startIso: string | null | undefined, months = 12): string {
  const start = String(startIso || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(start)
    ? `${months} months from ${fmtNiceDate(start)}`
    : `${months} months from date to be advised`
}

/** Today on this computer's clock (toISOString would give yesterday before 2 am in Beirut) */
export function localTodayISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
