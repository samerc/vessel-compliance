import type { PremiumBreakdown } from '../../../shared/premium'

/** "USD 102,000.00 - NCB 5% (5,100.00) - UPCC 10% (9,690.00)": the premium before discounts
 *  and what was taken off; null when nothing was */
export function breakdownText(
  b: PremiumBreakdown | null | undefined,
  currency?: string
): string | null {
  if (!b || !(b.ncbAmount || b.upccAmount || b.otherDiscount)) return null
  const amt = (n: number): string => formatAmount(n, currency).replace(/^[A-Z]{3}\s*/, '')
  const parts = [formatAmount(b.technical, currency)]
  if (b.ncbAmount)
    parts.push(
      `NCB${b.ncbPercent != null ? ` ${Number(b.ncbPercent)}%` : ''} (${amt(b.ncbAmount)})`
    )
  if (b.upccAmount)
    parts.push(
      `UPCC${b.upccPercent != null ? ` ${Number(b.upccPercent)}%` : ''} (${amt(b.upccAmount)})`
    )
  if (b.otherDiscount) parts.push(`other discounts (${amt(b.otherDiscount)})`)
  return parts.join(' − ')
}

export function formatAmount(amount?: number | null, currency?: string): string {
  if (amount == null) return '-'
  return `${currency || 'USD'} ${Number(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
