import { useState } from 'react'
import { FileText, Pencil, Trash2 } from 'lucide-react'
import type { PolicyEndorsement, VesselDynamicPolicy } from '../../../shared/types'
import type { SignedEndorsement } from '../../../shared/signedScan'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { alertDialog, confirmDialog } from './DialogHost'

const STATES: Record<string, string> = {
  draft: 'draft',
  issued: 'to be signed',
  earlier: 'file not in the app'
}

/** The endorsements of a policy: signed (from scans), issued in the app, and earlier ones */
export default function PolicyEndorsements({
  policy,
  onChanged,
  onEdit
}: {
  policy: VesselDynamicPolicy
  onChanged: () => void
  /** Opens one written in the endorsement window */
  onEdit: (endorsement: PolicyEndorsement) => void
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()
  const [opening, setOpening] = useState('')
  const canManage = hasPermission('policies:manage')
  const list = policy.endorsements || []
  if (!list.length) return null

  const openScan = async (name: string): Promise<void> => {
    if (ok(await window.api.scanOpenFile(policy.id, name))) return
    const gone = `${name} is no longer in the folder of the policy: it was deleted, moved or renamed.`
    if (!canManage) await alertDialog(gone)
    else if (
      await confirmDialog(`${gone}\n\nTake it off the list?`, {
        title: 'File not found',
        confirmLabel: 'Take off the list',
        isDangerous: false
      })
    ) {
      await window.api.scanRemoveFile(policy.id, name)
      onChanged()
    }
  }
  const run = async (key: string, work: () => Promise<void>, failed: string): Promise<void> => {
    setOpening(key)
    try {
      await work()
    } catch (e) {
      showError((e instanceof Error && e.message) || failed)
    } finally {
      setOpening('')
    }
  }
  const edit = async (id: string): Promise<void> => {
    const row = ok(await window.api.endorsementGet(id))
    if (row?.page) onEdit(row)
    else showError('This endorsement was deleted meanwhile')
  }
  const open = (e: SignedEndorsement): Promise<void> =>
    run(
      e.name || e.id || '',
      async () => {
        if (e.name) await openScan(e.name)
        else if (e.file) {
          if (!ok(await window.api.endorsementOpenFile(String(e.id))))
            await alertDialog(
              'The Word file is no longer in its folder. Edit the endorsement and create it again.'
            )
        } else if (e.id && canManage) await edit(e.id)
      },
      'Could not open the endorsement'
    )
  const openAdvice = (id: string, title: string): Promise<void> =>
    run(
      `${id}${title}`,
      async () => {
        if (!ok(await window.api.endorsementOpenFile(id, title)))
          await alertDialog(`The ${title} is no longer in its folder.`)
      },
      `Could not open the ${title}`
    )
  const remove = async (e: SignedEndorsement): Promise<void> => {
    if (
      await confirmDialog(
        `Delete endorsement No. ${e.number} ${e.subject}?${e.file ? '\n\nIts Word file stays in the folder.' : ''}`
      )
    )
      await run(
        e.id || '',
        async () => {
          await window.api.endorsementDelete(String(e.id))
          showSuccess('Endorsement deleted')
          onChanged()
        },
        'The endorsement was not deleted'
      )
  }

  return (
    <div className="policy-endorsements">
      <span className="muted">Endorsements</span>
      <ul>
        {list.map((e) => {
          const text = `No. ${e.number} ${e.subject}`.trim()
          // One in the premium form of an app policy is opened there
          const opens = !!e.name || e.file || (e.own && canManage)
          const own = !e.name && e.id && canManage && e.state !== 'signed'
          return (
            <li key={e.name || e.id}>
              {opens ? (
                <button
                  type="button"
                  className="link-btn"
                  disabled={!!opening}
                  title={e.name ? `Open ${e.name}` : e.file ? 'Open the Word file' : 'Open'}
                  onClick={() => void open(e)}
                >
                  <FileText size={14} /> {text}
                </button>
              ) : (
                <span>{text}</span>
              )}
              {e.date && <span className="muted"> from {formatDate(e.date)}</span>}
              {e.state && STATES[e.state] && <span className="muted">, {STATES[e.state]}</span>}
              {(e.advices || []).map((title) => (
                <button
                  key={title}
                  type="button"
                  className="link-btn end-advice"
                  disabled={!!opening}
                  title={`Open the ${title}`}
                  onClick={() => void openAdvice(String(e.id), title)}
                >
                  {title}
                </button>
              ))}
              {own && e.own && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  title="Change it"
                  aria-label={`Change endorsement ${e.number}`}
                  disabled={!!opening}
                  onClick={() =>
                    void run(
                      String(e.id),
                      () => edit(String(e.id)),
                      'Could not open the endorsement'
                    )
                  }
                >
                  <Pencil size={13} />
                </button>
              )}
              {own && (e.own || e.state === 'earlier') && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  title="Delete"
                  aria-label={`Delete endorsement ${e.number}`}
                  disabled={!!opening}
                  onClick={() => void remove(e)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
