// What a company is to the vessels, in a few words. The roles are typed freely ("Bareboat
// Charterers & Managers"): the Directory shows and filters these groups instead.

export const ROLE_GROUPS = [
  ['owner', 'Owner'],
  ['manager', 'Manager'],
  ['operator', 'Operator'],
  ['charterer', 'Charterer'],
  ['coassured', 'Co-assured'],
  ['careof', 'c/o'],
  ['other', 'Other role'],
  ['ubo', 'UBO']
] as const
export type RoleGroup = (typeof ROLE_GROUPS)[number][0]

const LABELS = new Map<string, string>(ROLE_GROUPS)
export const roleGroupLabel = (g: RoleGroup): string => LABELS.get(g) || g

/** The groups of a role on a vessel: several for "Bareboat Charterers & Managers" */
export function roleGroupsOf(role: string): RoleGroup[] {
  const r = role
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\bbeneficial owners?\b/g, '')
  const out: RoleGroup[] = []
  if (/\bowners?\b/.test(r)) out.push('owner')
  if (/\b(?:managers?|management)\b/.test(r)) out.push('manager')
  if (/\boperators?\b/.test(r)) out.push('operator')
  // Not the charterers' brokers
  if (/\bcharterers?\b(?!')/.test(r)) out.push('charterer')
  if (/\b(?:co-?\s?|joint )assureds?\b/.test(r)) out.push('coassured')
  if (/^\s*c\/o\b/.test(r)) out.push('careof')
  return out.length ? out : ['other']
}

/** All the groups of a company, in the order of the list */
export function roleGroupsFor(roles: string[], isUbo: boolean): RoleGroup[] {
  const has = new Set(roles.flatMap(roleGroupsOf))
  if (isUbo) has.add('ubo')
  return ROLE_GROUPS.map(([k]) => k).filter((k) => has.has(k))
}
