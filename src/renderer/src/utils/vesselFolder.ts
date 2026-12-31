import { choiceDialog, confirmDialog } from '../components/DialogHost'
import { ok } from './ipc'
import type { DocFilingPlace, VesselFolderIdeas } from '../../../shared/types'

/** A folder in another one, written as Windows does */
export const inFolder = (dir: string, name: string): string =>
  `${dir.replace(/[\\/]+$/, '')}\\${name}`

/**
 * The folder a vessel's documents go to: chosen once when it has none yet; the user is asked
 * which year near a renewal, and in December when the year has no folder. Null = cancelled
 */
export async function askVesselFolder(vessel: {
  /** None yet: a vessel being added */
  id?: string
  name: string
  /** One being added: its companies and fleet say whose folder it belongs in */
  entityIds?: string[]
  fleetId?: string
}): Promise<string | null> {
  const place = vessel.id ? ok(await window.api.docFilingVesselInfo(vessel.id)) : null
  if (place?.folder) return chooseFolder(vessel, place)
  const ideas = await window.api
    .getVesselFolderIdeas({
      vesselId: vessel.id,
      name: vessel.name,
      entityIds: vessel.entityIds,
      fleetId: vessel.fleetId
    })
    .then(ok)
    .catch(() => null)
  if (ideas && !place?.suggestedFolder) return pickIdea(vessel, ideas)
  const choose = await confirmDialog(
    `Choose the folder of ${vessel.name}, the one its year folders are in. Its documents are moved to Documents in the year of the policy; you choose the folder only once per vessel.`,
    { title: 'Vessel folder', confirmLabel: 'Choose folder' }
  )
  if (!choose) return null
  return pickFolder(vessel, place?.suggestedFolder)
}

/** The folder with the vessel's name, a new one in its client's folder, or any other */
async function pickIdea(
  vessel: { id?: string; name: string },
  { matches, createIn, folderName }: VesselFolderIdeas
): Promise<string | null> {
  const answer = await choiceDialog(
    `Its documents are moved to Documents in the year of the policy. ${
      matches.length ? '' : 'No folder has its name yet. '
    }The app asks only once per vessel.`,
    {
      title: `Folder of ${vessel.name}`,
      options: [
        ...matches.map((dir) => ({ value: `use:${dir}`, label: 'Use this folder', hint: dir })),
        ...(matches.length ? [] : createIn).map((dir) => ({
          value: `create:${dir}`,
          label: 'Create it',
          hint: inFolder(dir, folderName)
        })),
        ...(matches.length
          ? []
          : [
              {
                value: 'create:',
                label: `Make a new folder for ${vessel.name} in${createIn.length ? ' another folder' : ''}...`,
                hint: 'Choose the folder of its client'
              }
            ]),
        {
          value: OTHER,
          label: matches.length ? 'Use another folder...' : 'Use an existing folder...'
        }
      ]
    }
  )
  if (!answer) return null
  if (answer === OTHER) return pickFolder(vessel)
  const dir =
    answer.slice(answer.indexOf(':') + 1) || (await window.api.dialogOpenFolder(undefined))
  if (!dir) return null
  const folder = answer.startsWith('create:')
    ? ok(await window.api.createVesselFolder(dir, vessel.name))
    : dir
  return placeIn(vessel, folder)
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
  return placeIn(vessel, picked)
}

/** Its documents folder in the folder picked */
const placeIn = async (
  vessel: { id?: string; name: string },
  picked: string
): Promise<string | null> =>
  chooseFolder(vessel, ok(await window.api.docFilingPlace(vessel.id || null, picked)))
