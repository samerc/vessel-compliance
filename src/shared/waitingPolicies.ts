import type { VesselDynamicPolicy } from './types'

// The policies of one vessel can be with different brokers, or one direct with the client. When
// one of them cancels because of the vessel, the others stay active until theirs says so, from
// the same day or another (user 2026-12-29). Nobody is told: the app only keeps the reminder.

/** The reason is about the vessel itself, so it reaches its other policies too */
export const isVesselReason = (reason: string | null | undefined): boolean =>
  /\b(sold|sale|scrap\w*|demoli\w*|total loss|ctl|sunk|sank|change of owner\w*|new owners?)\b/i.test(
    reason || ''
  )

/** Its broker, or the client when it is direct */
export const clientOf = (p: Pick<VesselDynamicPolicy, 'customerName' | 'brokerName'>): string =>
  (p.customerName || p.brokerName || '').trim()

export const policyLabel = (
  p: Pick<VesselDynamicPolicy, 'policyTypeName' | 'policyNumber' | 'linkedPolicyNumber'>
): string =>
  `${p.policyTypeName || 'Policy'} ${p.linkedPolicyNumber || p.policyNumber || ''}`.trim()
