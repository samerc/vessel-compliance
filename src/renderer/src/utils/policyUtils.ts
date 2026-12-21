import { VesselDynamicPolicy } from '../../../shared/types'

function getEndDate(policy: VesselDynamicPolicy): string | undefined {
  const endDateVal = policy.values?.find((v) => {
    const name = v.characteristicName?.toLowerCase() || ''
    return name.includes('end') && (name.includes('date') || name.includes('expir'))
  })
  return endDateVal?.valueDate || undefined
}

function isPIPolicy(p: VesselDynamicPolicy): boolean {
  const name = p.policyTypeName?.toLowerCase() || ''
  return name.includes('p&i') || name.includes('protection') || name.includes('p & i')
}

function isHullPolicy(p: VesselDynamicPolicy): boolean {
  const name = p.policyTypeName?.toLowerCase() || ''
  return name.includes('hull') || name.includes('h&m') || name.includes('h & m')
}

/**
 * Resolves the effective policy expiry date for a vessel based on its active dynamic policies.
 * If preferredPolicyId is provided, use that specific policy.
 * Otherwise: P&I first, then Hull, then undefined.
 */
export function resolveEffectivePolicyExpiry(
  policies: VesselDynamicPolicy[],
  preferredPolicyId?: string
): string | undefined {
  if (!policies || policies.length === 0) return undefined

  const activePolicies = policies.filter((p) => p.status === 'active')

  // If a preferred policy is specified, use it directly
  if (preferredPolicyId) {
    const preferred = activePolicies.find((p) => p.id === preferredPolicyId)
    if (preferred) {
      const d = getEndDate(preferred)
      if (d) return d
    }
  }

  // 1. Priority 1: P&I Policy (try all P&I policies, not just first)
  const piPolicies = activePolicies.filter(isPIPolicy)
  for (const piPolicy of piPolicies) {
    const d = getEndDate(piPolicy)
    if (d) return d
  }

  // 2. Priority 2: Hull & Machinery
  const hullPolicies = activePolicies.filter(isHullPolicy)
  for (const hullPolicy of hullPolicies) {
    const d = getEndDate(hullPolicy)
    if (d) return d
  }

  return undefined
}

/**
 * Where a new policy of a cover starts for a vessel: the end of the policy the quotation renews
 * (by number), else the end of the vessel's active record of the same cover (the latest one).
 * A vessel with no record of the cover falls back to the P&I / Hull end (new business).
 */
export function resolveRenewalStart(
  policies: VesselDynamicPolicy[],
  policyTypeId: string | null | undefined,
  renewedFromPolicyNumber?: string | null
): string | undefined {
  if (!policies || policies.length === 0) return undefined
  const sameType = policyTypeId
    ? policies.filter((p) => p.policyTypeId === policyTypeId && p.status !== 'cancelled')
    : []
  const norm = (s?: string | null): string =>
    (s || '')
      .replace(/\(RENEWED - PLEASE VERIFY\)/i, '')
      .trim()
      .toUpperCase()
  if (renewedFromPolicyNumber && norm(renewedFromPolicyNumber)) {
    const src = sameType.find((p) => norm(p.policyNumber) === norm(renewedFromPolicyNumber))
    const d = src ? getEndDate(src) : undefined
    if (d) return d
  }
  const activeEnds = sameType
    .filter((p) => p.status === 'active')
    .map(getEndDate)
    .filter((d): d is string => !!d)
    .sort()
  if (activeEnds.length > 0) return activeEnds[activeEnds.length - 1]
  if (sameType.length > 0) return undefined
  return resolveEffectivePolicyExpiry(policies)
}

/**
 * Resolves the effective policy inception date (Inception Date).
 */
export function resolveEffectivePolicyInception(
  policies: VesselDynamicPolicy[]
): string | undefined {
  if (!policies || policies.length === 0) return undefined

  const activePolicies = policies.filter((p) => p.status === 'active')

  const piPolicies = activePolicies.filter(isPIPolicy)
  for (const piPolicy of piPolicies) {
    const val = piPolicy.values?.find((v) =>
      v.characteristicName?.toLowerCase().includes('inception')
    )
    if (val?.valueDate) return val.valueDate
  }

  const hullPolicies = activePolicies.filter(isHullPolicy)
  for (const hullPolicy of hullPolicies) {
    const val = hullPolicy.values?.find((v) =>
      v.characteristicName?.toLowerCase().includes('inception')
    )
    if (val?.valueDate) return val.valueDate
  }

  return undefined
}
