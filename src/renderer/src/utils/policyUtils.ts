import { VesselDynamicPolicy } from '../../../shared/types'

function getEndDate(policy: VesselDynamicPolicy): string | undefined {
  const endDateVal = policy.values?.find((v) => {
    const name = v.characteristicName?.toLowerCase() || ''
    return name.includes('end') && (name.includes('date') || name.includes('expir'))
  })
  return endDateVal?.valueDate || undefined
}

/**
 * The vessel's active records, without one already renewed by a policy (it stays active until
 * its end date) when the renewal is there too: dates follow the renewal, as before 2026-12-22
 */
function currentRecords(policies: VesselDynamicPolicy[]): VesselDynamicPolicy[] {
  const active = policies.filter((p) => p.status === 'active')
  return active.filter(
    (p) =>
      !p.renewedByPolicyId ||
      !active.some((o) => o.id !== p.id && o.policyTypeId === p.policyTypeId)
  )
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

  const activePolicies = currentRecords(policies)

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

function getStartDate(policy: VesselDynamicPolicy): string | undefined {
  return (
    policy.values?.find((v) => /inception|start/i.test(v.characteristicName || ''))?.valueDate ||
    undefined
  )
}
const dayOf = (d: string): number => Date.parse(d.slice(0, 10)) / 86400000

/** What says which policy of the vessel a quotation is for */
export interface QuotedFor {
  /** The start date written in the quotation */
  wording?: string | null
  /** The day it was made */
  madeOn?: string | null
}

/**
 * The quotation's own policy, typed on the vessel already (made in Word): the same cover, not the
 * one it renews, starting within three weeks of the quotation's date (a month would take a
 * one-month policy for its own renewal), or after the quotation was made.
 * The policy of the app keeps its dates (user 2026-12-30); before, it started a year later.
 * A wording months older than the quotation was copied from last year's: it says nothing.
 */
export function typedPolicyStart(
  policies: VesselDynamicPolicy[],
  policyTypeId: string | null | undefined,
  renewedFromPolicyNumber: string | null | undefined,
  { wording, madeOn }: QuotedFor
): string | undefined {
  const plain = (s?: string | null): string => (s || '').trim().toUpperCase()
  const said = wording && madeOn && dayOf(wording) < dayOf(madeOn) - 180 ? null : wording
  return policies
    .filter(
      (p) =>
        !!policyTypeId &&
        p.policyTypeId === policyTypeId &&
        p.status === 'active' &&
        !p.policyDocumentId &&
        (!renewedFromPolicyNumber || plain(p.policyNumber) !== plain(renewedFromPolicyNumber))
    )
    .flatMap((p) => getStartDate(p) || [])
    .filter((s) =>
      said ? Math.abs(dayOf(s) - dayOf(said)) <= 21 : !!madeOn && dayOf(s) >= dayOf(madeOn) - 31
    )
    .sort()
    .pop()
}

/**
 * Where a new policy of a cover starts for a vessel: the end of the policy the quotation renews
 * (by number), else the end of the vessel's active record of the same cover (the latest one).
 * A vessel with no record of the cover follows its P&I / Hull (startBesideOtherCover), unless
 * crossCoverFallback is false (the converter tries the quotation's own start date first).
 */
export function resolveRenewalStart(
  policies: VesselDynamicPolicy[],
  policyTypeId: string | null | undefined,
  renewedFromPolicyNumber?: string | null,
  crossCoverFallback = true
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
  if (sameType.length > 0 || !crossCoverFallback) return undefined
  return startBesideOtherCover(policies)
}

/**
 * Where a cover the vessel never had starts: with its P&I (else Hull) policy when that one has
 * just started or starts later, else at its end. A War quotation made with a new P&I policy was
 * offered a year late, at the end of the P&I.
 */
export function startBesideOtherCover(policies: VesselDynamicPolicy[]): string | undefined {
  const start = resolveEffectivePolicyInception(policies)
  if (start && dayOf(start) >= Date.now() / 86400000 - 31) return start.slice(0, 10)
  return resolveEffectivePolicyExpiry(policies)
}

/**
 * Resolves the effective policy inception date (Inception Date).
 */
export function resolveEffectivePolicyInception(
  policies: VesselDynamicPolicy[]
): string | undefined {
  if (!policies || policies.length === 0) return undefined

  const activePolicies = currentRecords(policies)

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
