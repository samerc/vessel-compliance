import type { EntityAddress } from '../../../shared/types'

/** Lines without the empty ones */
export const formatAddressLines = (text: string): string =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')

/** An entity address as printed: its lines, then "city, country" */
export function formatEntityAddress(addr?: EntityAddress | null): string {
  if (!addr) return ''
  return formatAddressLines(
    [
      addr.addressLine1 || '',
      addr.addressLine2 || '',
      [addr.city, addr.country].filter(Boolean).join(', ')
    ].join('\n')
  )
}
