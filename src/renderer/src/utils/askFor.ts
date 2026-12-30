import { promptDialog } from '../components/DialogHost'
import type { HelpRequest } from '../../../shared/requests'

/**
 * The way on for what this user may not do: whoever can (a permission, else the administrators)
 * gets a message with a link to the record. False when the user changed their mind.
 * `who` = the one person it goes to, when known.
 */
export async function askFor(req: HelpRequest, who?: string): Promise<boolean> {
  const note = await promptDialog(
    `${who || 'They'} ${who ? 'gets' : 'get'} a message to ${req.what}. Add why, or what you need (optional).`,
    '',
    who ? `Ask ${who}` : req.permission ? 'Ask someone who can' : 'Ask an administrator',
    'Send'
  )
  if (note === null) return false
  await window.api.helpSendRequest({ ...req, note })
  return true
}
