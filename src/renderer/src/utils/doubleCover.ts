import type { VesselDynamicPolicy } from '../../../shared/types'
import { overlapping, type CoverPeriod, type CoverRow } from '../../../shared/policyOverlap'
import { isVesselReason } from '../../../shared/waitingPolicies'
import { hasRealPolicyNumber } from '../../../shared/signedScan'
import { confirmDialog } from '../components/DialogHost'
import { formatDate } from './dateUtils'
import { asArray } from './ipc'
import { recordDate } from './scanPolicyForm'

export const coverRow = (p: VesselDynamicPolicy): CoverRow => ({
  id: p.id,
  typeId: p.policyTypeId,
  number: p.linkedPolicyNumber || p.policyNumber || '',
  status: p.status,
  from: recordDate(p, 'inception'),
  to: recordDate(p, 'end')
})

const recordsOf = async (vesselId: string): Promise<VesselDynamicPolicy[]> =>
  asArray<VesselDynamicPolicy>(await window.api.getVesselDynamicPolicies(vesselId))

/** The active policies of the vessel that cover the same days */
export async function sameDays(
  vesselId: string,
  cover: CoverPeriod & { typeId: string; exceptId?: string | null }
): Promise<CoverRow[]> {
  return overlapping((await recordsOf(vesselId)).map(coverRow), cover)
}

/** What a new app policy finds on the vessel. Its record typed by hand for the same period is
 *  taken over by the conversion: only said when it has a number */
export async function beforeConversion(
  vesselId: string,
  vesselName: string,
  typeName: string,
  cover: CoverPeriod & { typeId: string }
): Promise<string> {
  const all = await recordsOf(vesselId)
  const twins = overlapping(all.map(coverRow), cover)
  const own = twins.find(
    (t) =>
      !all.find((p) => p.id === t.id)?.policyDocumentId &&
      ((!!cover.from && t.from === cover.from) || (!!cover.to && t.to === cover.to))
  )
  const others = twins.filter((t) => t !== own)
  return [
    others.length > 0 && sameDaysText(vesselName, typeName, others),
    own &&
      hasRealPolicyNumber(own.number) &&
      `${vesselName}: ${typeName} ${own.number}, typed on the vessel for the same period, becomes the record of the new policy.`
  ]
    .filter(Boolean)
    .join('\n\n')
}

export const sameDaysText = (vesselName: string, typeName: string, twins: CoverRow[]): string =>
  `${vesselName} already has ${twins.length > 1 ? 'active policies' : 'an active policy'} of the type ${typeName} for the same days: ${twins
    .map(
      (t) =>
        `${t.number || 'no number'} (${t.from ? formatDate(t.from) : 'no start date'} to ${t.to ? formatDate(t.to) : 'no end date'})`
    )
    .join(', ')}.`

/** What to say of a policy that is back on the vessel beside another one, '' = nothing */
export async function doubledText(vesselId: string, recordId: string): Promise<string> {
  const all = await recordsOf(vesselId)
  const own = all.find((p) => p.id === recordId)
  if (!own || own.status !== 'active') return ''
  const cover = coverRow(own)
  const twins = overlapping(all.map(coverRow), { ...cover, exceptId: own.id })
  return twins.length
    ? sameDaysText('The vessel', own.policyTypeName || '', twins).replace('already ', '')
    : ''
}

/** false = the user stopped */
export async function confirmDoubleCover(
  vesselId: string,
  vesselName: string,
  typeName: string,
  cover: CoverPeriod & { typeId: string; exceptId?: string | null }
): Promise<boolean> {
  const twins = await sameDays(vesselId, cover)
  return (
    !twins.length ||
    confirmDialog(`${sameDaysText(vesselName, typeName, twins)} Save this one too?`, {
      title: 'Two policies for the same days',
      confirmLabel: 'Save anyway',
      isDangerous: false
    })
  )
}

/** The other active policies of a vessel still running on the day one is cancelled because of the
 *  vessel, not reminded of yet */
export const othersRunning = (
  records: VesselDynamicPolicy[],
  isOwn: (p: VesselDynamicPolicy) => boolean,
  reason: string,
  day: string
): VesselDynamicPolicy[] =>
  isVesselReason(reason)
    ? records.filter((p) => {
        const end = recordDate(p, 'end')
        return p.status === 'active' && !isOwn(p) && !p.waitingSince && (!end || end > day)
      })
    : []
