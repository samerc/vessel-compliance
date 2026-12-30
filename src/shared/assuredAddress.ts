// Which address of a company goes with its role on a vessel: the same rule for the quotation, the
// converter, the policy and the blue cards

export interface AssuredLink {
  entityId: string
  role?: string | null
  addressId?: string | null
}

export const sameRole = (a?: string | null, b?: string | null): boolean =>
  roleText(a) === roleText(b)
const roleText = (r?: string | null): string =>
  (r || '').trim().toLowerCase().replace(/[’‘`]/g, "'")

/** "Managers / Operators" and "Financial and Commercial Managers" are two roles in one */
export function rolesIn(role: string): string[] {
  const parts = role
    .split(/\s*[/&,]\s*|\s+and\s+/i)
    .map((r) => r.trim())
    .filter(Boolean)
  const last = (parts[parts.length - 1] || '').split(' ').pop() || ''
  return parts.map((r) =>
    /(?:s|owner|manager|operator|assured|agent|mortgagee)$/i.test(r) ? r : `${r} ${last}`
  )
}

/**
 * The address chosen for this role on the vessel. A role without one takes the company's first
 * address, never the one of its other role. A role that is not on the vessel takes the one address
 * the company uses there, if there is only one. `addresses` are in the order they were added.
 */
export function addressForRole<A extends { id: string; entityId: string }>(
  entityId: string | null | undefined,
  role: string | null | undefined,
  links: AssuredLink[],
  addresses: A[]
): A | undefined {
  if (!entityId) return undefined
  const own = addresses.filter((a) => a.entityId === entityId)
  const byId = (id?: string | null): A | undefined => own.find((a) => a.id === id)
  const mine = links.filter((l) => l.entityId === entityId)
  const same = mine.filter((l) => sameRole(l.role, role))
  if (same.length > 0) return byId(same.find((l) => byId(l.addressId))?.addressId) || own[0]
  const used = [...new Set(mine.map((l) => l.addressId).filter((id) => byId(id)))]
  return (used.length === 1 && byId(used[0])) || own[0]
}

/** The Directory address of an assured of a quotation: the one picked there, else its role's */
export function quotedAddress<A extends { id: string; entityId: string }>(
  assured: { entityId?: string | null; role?: string | null; addressId?: string | null },
  links: AssuredLink[],
  addresses: A[]
): A | undefined {
  if (!assured.entityId) return undefined
  return (
    addresses.find((a) => a.id === assured.addressId && a.entityId === assured.entityId) ||
    addressForRole(assured.entityId, assured.role, links, addresses)
  )
}
