import { Hourglass } from 'lucide-react'
import type { VesselDynamicPolicy } from '../../../shared/types'
import { clientOf, policyLabel } from '../../../shared/waitingPolicies'
import { localTodayISO } from '../../../shared/renewal'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { recordDate } from '../utils/scanPolicyForm'
import { promptDialog } from './DialogHost'

/** Still active after the vessel was sold: its own broker or client has not cancelled it yet */
export default function WaitingPolicies({
  records,
  policyDocId,
  onCancel,
  onChanged
}: {
  records: VesselDynamicPolicy[]
  /** Only the record of this policy */
  policyDocId?: string
  onCancel: (p: VesselDynamicPolicy) => void
  onChanged: () => void
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError, showUndo } = useToast()
  const today = localTodayISO()
  const shown = records.filter((p) => {
    const end = recordDate(p, 'end')
    return (
      p.status === 'active' &&
      p.waitingSince &&
      (!end || end >= today) &&
      (!policyDocId || p.policyDocumentId === policyDocId)
    )
  })
  if (!shown.length) return null

  const keep = async (p: VesselDynamicPolicy): Promise<void> => {
    const why = await promptDialog(
      `${policyLabel(p)} stays in force. Why? It is kept in the notes of the policy.`
    )
    if (why === null) return
    const waiting = { since: String(p.waitingSince), reason: p.waitingReason || '' }
    const note = `${waiting.reason || 'Vessel changed'} ${formatDate(waiting.since)}: the policy stays in force.${why.trim() ? ` ${why.trim()}` : ''}`
    try {
      await window.api.setPoliciesWaiting([p.id], null, note)
      onChanged()
      showUndo('The policy stays in force', async () => {
        await window.api.setPoliciesWaiting([p.id], waiting, note)
        onChanged()
      })
    } catch (e) {
      showError((e instanceof Error && e.message) || 'It was not saved')
    }
  }

  return (
    <>
      {shown.map((p) => (
        <div
          key={p.id}
          className="outcome-bar"
          role="status"
          style={{ '--tone': 'var(--warning)' } as React.CSSProperties}
        >
          <Hourglass size={16} />
          <div className="outcome-text">
            <b>{policyLabel(p)} is still active</b>
            <span>
              {p.waitingReason || 'Vessel changed'} {formatDate(p.waitingSince)}. Waiting for{' '}
              {clientOf(p) || 'its broker or client'}
            </span>
          </div>
          <div className="outcome-actions">
            {hasPermission('policies:manage') && (
              <>
                <button className="btn-secondary btn-sm" onClick={() => void keep(p)}>
                  Stays in force
                </button>
                {/* One made in the app is cancelled on its own page */}
                {(policyDocId || p.linkedPolicyStatus !== 'active') && (
                  <button className="btn-primary btn-sm" onClick={() => onCancel(p)}>
                    Cancel policy
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ))}
    </>
  )
}
