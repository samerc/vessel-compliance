import { choiceDialog, confirmDialog } from '../components/DialogHost'
import { formatDate } from './dateUtils'
import { ok } from './ipc'
import type { DocFilingPlace } from '../../../shared/types'

/**
 * The folder a vessel's documents go to: chosen once when it has none yet, and near a renewal
 * the user says whether they are for the current policy or the new one. Null = cancelled
 */
export async function askVesselFolder(vessel: {
  /** None yet: a vessel being added */
  id?: string
  name: string
}): Promise<string | null> {
  const place = vessel.id ? ok(await window.api.docFilingVesselInfo(vessel.id)) : null
  if (place?.folder) return currentOrNew(vessel.name, place)
  const choose = await confirmDialog(
    `Choose the folder of ${vessel.name}, the one its year folders are in. Its documents are moved to Documents in the year of the policy; you choose the folder only once per vessel.`,
    { title: 'Vessel folder', confirmLabel: 'Choose folder' }
  )
  if (!choose) return null
  const picked = await window.api.dialogOpenFolder(place?.suggestedFolder || undefined)
  if (!picked) return null
  return currentOrNew(vessel.name, ok(await window.api.docFilingPlace(vessel.id || null, picked)))
}

async function currentOrNew(name: string, place: DocFilingPlace): Promise<string | null> {
  if (!place.renewal) return place.folder
  const answer = await choiceDialog(
    `The policy of ${name} renews on ${formatDate(place.renewal.date)}. Which policy is this document for?`,
    {
      title: 'Current or new policy?',
      options: [
        { value: 'current', label: 'The current policy', hint: place.folder || '' },
        { value: 'new', label: 'The new policy', hint: place.renewal.folder }
      ]
    }
  )
  return answer === 'new' ? place.renewal.folder : answer === 'current' ? place.folder : null
}
