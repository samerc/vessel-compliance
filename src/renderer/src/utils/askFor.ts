import { promptDialog } from '../components/DialogHost'
import type { HelpRequest } from '../../../shared/requests'

/**
 * The way on for what this user may not do: whoever can (a permission, else the administrators)
 * gets a message with a link to the record. False when the user changed their mind.
 */
export async function askFor(req: HelpRequest): Promise<boolean> {
  const note = await promptDialog(
    `They get a message to ${req.what}. Add why, or what you need (optional).`,
    '',
    req.permission ? 'Ask someone who can' : 'Ask an administrator',
    'Send'
  )
  if (note === null) return false
  await window.api.helpSendRequest({ ...req, note })
  return true
}
