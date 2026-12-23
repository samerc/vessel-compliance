import { confirmDialog } from '../components/DialogHost'
import { ok } from './ipc'

/** The documents folder of a vessel, asked for once when it has none yet. Null = not chosen */
export async function askVesselFolder(vessel: {
  /** None yet: a vessel being added */
  id?: string
  name: string
}): Promise<string | null> {
  const place = vessel.id ? ok(await window.api.docFilingVesselInfo(vessel.id)) : null
  if (place?.folder) return place.folder
  const choose = await confirmDialog(
    `Choose the folder where the documents of ${vessel.name} are kept. The files are moved there; you are asked only once per vessel.`,
    { title: 'Documents folder', confirmLabel: 'Choose folder' }
  )
  if (!choose) return null
  return (await window.api.dialogOpenFolder(place?.suggestedFolder || undefined)) || null
}
