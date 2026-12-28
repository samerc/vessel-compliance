/**
 * The start date written in a quotation's period wording ("12 months from January 1, 2027",
 * "12 months from 1st May 2026", "from 01/05/2026"), as YYYY-MM-DD. Null when the wording has
 * no date ("date to be advised", "DTBA") or the date does not exist.
 */
const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december'
]

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, '')
  if (w.length < 3) return -1
  return MONTHS.findIndex((m) => m.startsWith(w))
}

function iso(y: number, m: number, d: number): string | null {
  if (!(y >= 1900 && y <= 2200) || !(m >= 0 && m <= 11) || !(d >= 1 && d <= 31)) return null
  const dt = new Date(Date.UTC(y, m, d))
  if (dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function parsePeriodStart(text: string | null | undefined): string | null {
  const t = (text || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ')
  if (!t.trim()) return null
  // The date after "from" when there is one, else the first date in the wording
  const fromAt = t.toLowerCase().indexOf('from')
  const src = fromAt >= 0 ? t.slice(fromAt + 4) : t
  // January 1, 2027 / Jan 1 2027 / January 1st, 2027
  let m = src.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/)
  if (m && monthIndex(m[1]) >= 0) return iso(Number(m[3]), monthIndex(m[1]), Number(m[2]))
  // 1st May 2026 / 1 May, 2026
  m = src.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/)
  if (m && monthIndex(m[2]) >= 0) return iso(Number(m[3]), monthIndex(m[2]), Number(m[1]))
  // 2026-05-01
  m = src.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (m) return iso(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  // 01/05/2026 or 01.05.2026: day first (the office's way)
  m = src.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/)
  if (m) return iso(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
  return null
}

/** Parse periodText to extract number of months. Returns null if unparseable. */
export function parsePeriodMonths(text: string | null | undefined): number | null {
  if (!text) return null
  const t = text.toLowerCase().trim()
  // "12 months", "6 months from...", "3 months"
  const monthsMatch = t.match(/(\d+)\s*months?/)
  if (monthsMatch) return parseInt(monthsMatch[1])
  // "1 year", "2 years", "1 year 3 months"
  const yearMonthMatch = t.match(/(\d+)\s*years?\s*(?:(?:and\s*)?(\d+)\s*months?)?/)
  if (yearMonthMatch) {
    const years = parseInt(yearMonthMatch[1])
    const months = yearMonthMatch[2] ? parseInt(yearMonthMatch[2]) : 0
    return years * 12 + months
  }
  return null
}
