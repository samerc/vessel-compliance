import { useState } from 'react'
import { FileText } from 'lucide-react'
import type { VesselDynamicPolicy } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { alertDialog, confirmDialog } from './DialogHost'

/** The signed endorsements of a policy, filed from scans: a click opens the PDF */
export default function PolicyEndorsements({
  policy,
  onChanged
}: {
  policy: VesselDynamicPolicy
  onChanged: () => void
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError } = useToast()
  const [opening, setOpening] = useState('')
  const list = policy.endorsements || []
  if (!list.length) return null

  const open = async (name: string): Promise<void> => {
    setOpening(name)
    try {
      if (ok(await window.api.scanOpenFile(policy.id, name))) return
      const gone = `${name} is no longer in the folder of the policy: it was deleted, moved or renamed.`
      if (!hasPermission('policies:manage')) await alertDialog(gone)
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
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not open the endorsement')
    } finally {
      setOpening('')
    }
  }

  return (
    <div className="policy-endorsements">
      <span className="muted">Endorsements</span>
      <ul>
        {list.map((e) => (
          <li key={e.name}>
            <button
              type="button"
              className="link-btn"
              disabled={!!opening}
              title={`Open ${e.name}`}
              onClick={() => void open(e.name)}
            >
              <FileText size={14} /> No. {e.number}
              {e.subject && ` ${e.subject}`}
            </button>
            {e.date && <span className="muted"> from {formatDate(e.date)}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
