import { localTodayISO } from './renewal'
import type { VesselDynamicPolicy } from './types'

export const NOT_ACTIVE_YET = 'not active yet'

/** The status as shown: an active policy whose period has not begun is not active yet. The stored
 *  status stays "active", so renewals, documents and reports treat it as before */
export const shownPolicyStatus = (status: string, start?: string | null): string =>
  status === 'active' && !!start && String(start).slice(0, 10) > localTodayISO()
    ? NOT_ACTIVE_YET
    : status

/** The start date of a policy record of a vessel */
export const recordStart = (p: Pick<VesselDynamicPolicy, 'values'>): string | null =>
  p.values?.find(
    (v) => v.fieldType === 'date' && /inception|start/i.test(v.characteristicName || '')
  )?.valueDate || null
