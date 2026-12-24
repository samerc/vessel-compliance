import { choiceDialog, confirmDialog } from '../components/DialogHost'
import { ok } from './ipc'
import type { DocFilingPlace } from '../../../shared/types'

/**
 * The folder a vessel's documents go to: chosen once when it has none yet; the user is asked
 * which year near a renewal, and in December when the year has no folder. Null = cancelled
 */
export async function askVesselFolder(vessel: {
  /** None yet: a vessel being added */
  id?: string
  name: string
}): Promise<string | null> {
  const place = vessel.id ? ok(await window.api.docFilingVesselInfo(vessel.id)) : null
  if (place?.folder) return chooseFolder(vessel, place)
  const choose = await confirmDialog(
    `Choose the folder of ${vessel.name}, the one its year folders are in. Its documents are moved to Documents in the year of the policy; you choose the folder only once per vessel.`,
    { title: 'Vessel folder', confirmLabel: 'Choose folder' }
  )
  if (!choose) return null
  return pickFolder(vessel, place?.suggestedFolder)
}

const OTHER = 'other'

/** The question about the folder, when there is one */
async function chooseFolder(
  vessel: { id?: string; name: string },
  place: DocFilingPlace
): Promise<string | null> {
  if (!place.choice) return place.folder
  const answer = await choiceDialog(
    `${place.choice.note} Where do the documents of ${vessel.name} go?`,
    {
      title: 'Which folder?',
      options: [
        ...place.choice.options.map((o) => ({ value: o.folder, label: o.label, hint: o.folder })),
        { value: OTHER, label: 'Another folder...' }
      ]
    }
  )
  return answer === OTHER ? pickFolder(vessel, place.folder) : answer
}

async function pickFolder(
  vessel: { id?: string; name: string },
  from?: string | null
): Promise<string | null> {
  const picked = await window.api.dialogOpenFolder(from || undefined)
  if (!picked) return null
  return chooseFolder(vessel, ok(await window.api.docFilingPlace(vessel.id || null, picked)))
}
