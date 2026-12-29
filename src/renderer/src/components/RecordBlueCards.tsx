import { useState } from 'react'
import { FileText, Trash2 } from 'lucide-react'
import type { RecordBlueCardLine, VesselDynamicPolicy } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { makeCardFiles } from '../utils/blueCardSource'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { alertDialog, confirmDialog } from './DialogHost'

/** The valid blue cards issued in the app for a policy typed in Word */
export default function RecordBlueCards({
  policy,
  onChanged
}: {
  policy: VesselDynamicPolicy
  onChanged: () => void
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()
  const [busy, setBusy] = useState('')
  const canManage = hasPermission('policies:manage')
  const list = policy.status === 'cancelled' ? [] : policy.blueCards || []
  if (!list.length) return null

  const run = async (id: string, work: () => Promise<void>, failed: string): Promise<void> => {
    setBusy(id)
    try {
      await work()
    } catch (e) {
      showError((e instanceof Error && e.message) || failed)
    } finally {
      setBusy('')
    }
  }
  const makeFile = async (c: RecordBlueCardLine): Promise<void> => {
    await makeCardFiles({ id: policy.id, vesselId: policy.vesselId }, [c.id])
    showSuccess(`The Word file of ${c.number} is in the folder of the policy`)
    onChanged()
  }
  const open = async (c: RecordBlueCardLine): Promise<void> => {
    if (c.filed && ok(await window.api.blueCardOpenFile(c.id))) return
    const gone = `The Word file of ${c.number} is not in its folder.`
    if (!canManage) await alertDialog(gone)
    else if (
      await confirmDialog(`${gone}\n\nMake it again?`, {
        title: 'File not found',
        confirmLabel: 'Make the file',
        isDangerous: false
      })
    )
      await makeFile(c)
  }
  const remove = async (c: RecordBlueCardLine): Promise<void> => {
    if (
      !(await confirmDialog(
        `Delete blue card ${c.number} and its Word file? The card it replaced is valid again.`
      ))
    )
      return
    try {
      await window.api.blueCardDelete(c.id)
      showSuccess('Blue card deleted')
    } finally {
      onChanged()
    }
  }

  return (
    <div className="policy-endorsements">
      <span className="muted">Blue cards</span>
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="link-btn"
              disabled={!!busy}
              title={c.filed ? 'Open the Word file' : 'Its Word file was not made yet'}
              onClick={() => void run(c.id, () => open(c), 'Could not open the blue card')}
            >
              <FileText size={14} /> {c.number.replace('/MLC', '/MLC REG ')}
            </button>
            <span className="muted">
              {' '}
              {formatDate(c.from)} to {formatDate(c.to)}
              {!c.filed && ', no Word file yet'}
            </span>
            {canManage && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                title="Delete"
                aria-label={`Delete blue card ${c.number}`}
                disabled={!!busy}
                onClick={() => void run(c.id, () => remove(c), 'The blue card was not deleted')}
              >
                <Trash2 size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
