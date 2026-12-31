import { useCallback, useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'
import type { ReinsurerNotice } from '../../../shared/types'
import { localTodayISO } from '../../../shared/renewal'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { asArray } from '../utils/ipc'
import { CopyButton } from './ui'

const headline = (n: ReinsurerNotice): string =>
  n.kind === 'cancelled'
    ? `War policy ${n.policyNumber || ''} was cancelled`
    : n.kind === 'reinstated'
      ? `War policy ${n.policyNumber || ''} is in force again: its cancellation is withdrawn`
      : `Endorsement No. ${n.ref} of war policy ${n.policyNumber || ''}`

/** For the email: what the reinsurer needs to know, in one line */
const lineOf = (n: ReinsurerNotice): string =>
  [
    `M/V ${n.vesselName}, War Cover ${n.policyNumber || ''}: `,
    n.kind === 'cancelled'
      ? 'cancelled'
      : n.kind === 'reinstated'
        ? 'the cancellation is withdrawn, the policy is in force'
        : `Endorsement No. ${n.ref} ${n.what || ''}`.trim(),
    n.effectiveOn ? ` with effect from ${formatDate(n.effectiveOn)}` : ''
  ].join('')

/** A war policy was cancelled or endorsed and nobody told the reinsurer yet */
export default function ReinsurerNotices({
  vesselId,
  policyDocId,
  version
}: {
  vesselId: string
  /** Only those of this policy */
  policyDocId?: string
  /** Read again when it changes */
  version?: unknown
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError, showUndo } = useToast()
  const [list, setList] = useState<ReinsurerNotice[]>([])
  const load = useCallback(
    () => window.api.reinsurerNotices(vesselId).then((l) => asArray<ReinsurerNotice>(l)),
    [vesselId]
  )
  useEffect(() => {
    let live = true
    load()
      .then((l) => {
        if (live) setList(l)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [load, version])

  const set = async (id: string, on: string | null): Promise<void> => {
    await window.api.reinsurerNoticeTold(id, on)
    setList(await load())
  }
  const shown = list.filter((n) => !policyDocId || n.policyDocumentId === policyDocId)
  if (!shown.length) return null
  return (
    <>
      {shown.map((n) => (
        <div
          key={n.id}
          className="outcome-bar"
          role="status"
          style={{ '--tone': 'var(--warning)' } as React.CSSProperties}
        >
          <BellRing size={16} />
          <div className="outcome-text">
            <b>Tell the reinsurer</b>
            <span>
              {headline(n)}
              {n.what ? `: ${n.what}` : ''}
              {n.effectiveOn ? `, from ${formatDate(n.effectiveOn)}` : ''}
            </span>
          </div>
          <div className="outcome-actions">
            <CopyButton text={lineOf(n)} what="a line for the email" label="Copy line" />
            {hasPermission('policies:manage') && (
              <button
                className="btn-primary btn-sm"
                onClick={() =>
                  void set(n.id, localTodayISO())
                    .then(() => showUndo('Reinsurer told', () => set(n.id, null)))
                    .catch((e) =>
                      showError((e instanceof Error && e.message) || 'It was not saved')
                    )
                }
              >
                Reinsurer told
              </button>
            )}
          </div>
        </div>
      ))}
    </>
  )
}
