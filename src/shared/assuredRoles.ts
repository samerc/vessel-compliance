/** "Commercial Managers", "Technical Managers", "Operators" ->
 *  "Commercial and Technical Managers, Operators" */
export function joinRoles(roles: string[]): string {
  const groups = new Map<string, { last: string; first: string[] }>()
  for (const raw of roles) {
    const role = raw.trim().replace(/\s+/g, ' ')
    if (!role) continue
    const at = role.lastIndexOf(' ')
    // A role of one word stands alone
    const last = role.slice(at + 1)
    const key = at < 0 ? ` ${last.toLowerCase()}` : last.toLowerCase()
    const g = groups.get(key) || { last, first: [] }
    const first = at < 0 ? '' : role.slice(0, at)
    if (!g.first.some((f) => f.toLowerCase() === first.toLowerCase())) g.first.push(first)
    groups.set(key, g)
  }
  return [...groups.values()]
    .map(({ last, first }) =>
      first.length > 1
        ? `${first.slice(0, -1).join(', ')} and ${first[first.length - 1]} ${last}`
        : `${first[0]} ${last}`.trim()
    )
    .join(', ')
}

export interface CompanyRoles {
  name: string
  entityId?: string | null
  address: string
  roles: string[]
}

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()

/** Each company once with all its roles; one with two addresses stays apart */
export function byCompany(
  list: { name: string; role: string; address: string; entityId?: string | null }[]
): CompanyRoles[] {
  const out: CompanyRoles[] = []
  for (const c of list) {
    const same = out.find(
      (x) => flat(x.name) === flat(c.name) && flat(x.address) === flat(c.address)
    )
    if (same) same.roles.push(c.role)
    else out.push({ name: c.name, entityId: c.entityId, address: c.address, roles: [c.role] })
  }
  return out
}

/** The same list to print: a company with several roles once, its roles together */
export const mergedCompanies = (
  list: { name: string; role: string; address: string; entityId?: string | null }[]
): { name: string; role: string; address: string }[] =>
  byCompany(list).map((c) => ({ name: c.name, role: joinRoles(c.roles), address: c.address }))
