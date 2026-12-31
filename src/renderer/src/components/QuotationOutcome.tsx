import { useState } from 'react'
import { CheckCircle, ExternalLink, ThumbsDown } from 'lucide-react'
import { Field, Modal } from './ui'
import { confirmDialog } from './DialogHost'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import type { QuotationOutcomeInfo } from '../../../shared/types'

const errText = (e: unknown): string =>
  (e instanceof Error && e.message) || 'The change was not saved'

/** Marks a quotation as lost with a note; on a lost one, changes the note or takes it back */
export function LostQuotationModal({
  quotation,
  onClose,
  onSaved
}: {
  quotation: { id: string; reference: string; lost: boolean; notes: string | null }
  onClose: () => void
  onSaved: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [notes, setNotes] = useState(quotation.notes || '')
  const [busy, setBusy] = useState(false)
  const save = async (value: string | null): Promise<void> => {
    setBusy(true)
    try {
      await window.api.quotationSetLost(quotation.id, value)
      showSuccess(value === null ? 'No longer marked as lost' : 'Marked as lost')
      onSaved()
    } catch (e) {
      showError(errText(e))
      setBusy(false)
    }
  }
  return (
    <Modal
      title={`Lost: ${quotation.reference || 'quotation'}`}
      icon={<ThumbsDown size={18} />}
      onClose={onClose}
      guard
      width={460}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          {quotation.lost && (
            <button className="btn-secondary" disabled={busy} onClick={() => void save(null)}>
              Not lost
            </button>
          )}
          <button className="btn-primary" disabled={busy} onClick={() => void save(notes)}>
            {quotation.lost ? 'Save' : 'Mark as lost'}
          </button>
        </>
      }
    >
      <Field label="Notes">
        <textarea
          autoFocus
          rows={4}
          value={notes}
          maxLength={5000}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
    </Modal>
  )
}

/** What became of the quotation, at the top of the editor. Nothing while it waits for an answer */
export function QuotationOutcomeBar({
  info,
  onEditLost,
  onChanged
}: {
  info: QuotationOutcomeInfo | null
  onEditLost: () => void
  onChanged: () => void
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()
  if (!info || (!info.accepted && !info.lostAt && !info.converted.length)) return null
  const partly = info.accepted > 0 && info.accepted < info.vessels
  const lost = !!info.lostAt && info.outcome !== 'accepted'
  const tone = lost ? 'var(--danger)' : 'var(--success)'

  const unlink = async (p: QuotationOutcomeInfo['policies'][number]): Promise<void> => {
    const yes = await confirmDialog(
      `Policy ${p.number || ''} of ${p.vesselName} will no longer accept this quotation. The policy itself is kept.`,
      { title: 'Remove the link', confirmLabel: 'Remove', isDangerous: false }
    )
    if (!yes) return
    try {
      await window.api.policySetAcceptedQuotation(p.id, null)
      showSuccess('Link removed')
      onChanged()
    } catch (e) {
      showError(errText(e))
    }
  }

  return (
    <div className="outcome-bar" role="status" style={{ '--tone': tone } as React.CSSProperties}>
      {lost ? <ThumbsDown size={16} /> : <CheckCircle size={16} />}
      <div className="outcome-text">
        <b>
          {info.accepted > 0 || !lost
            ? partly
              ? `${info.accepted} of ${info.vessels} vessels accepted${info.lostAt ? ', the rest lost' : ''}`
              : 'Accepted'
            : 'Lost'}
        </b>
        {info.converted.map((p) => (
          <button
            key={p.id}
            className="btn-secondary btn-sm"
            title="Open the policy"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('app-open-record', { detail: { type: 'policy', id: p.id } })
              )
            }
          >
            <ExternalLink size={13} />
            {p.number.startsWith('POL-DRAFT-')
              ? 'Policy without a number yet'
              : `Policy ${p.number}`}
            {info.vessels > 1 ? ` (${p.vesselName})` : ''}
            {p.status === 'cancelled' ? ', cancelled' : ''}
          </button>
        ))}
        {info.policies.map((p) => (
          <span key={p.id} className="outcome-policy">
            {p.number || 'Policy'} ({p.vesselName})
            {hasPermission('policies:manage') && (
              <button className="btn-ghost btn-sm" onClick={() => void unlink(p)}>
                Remove link
              </button>
            )}
          </span>
        ))}
        {info.lostAt && (
          <span>
            {[formatDate(info.lostAt), info.lostBy].filter(Boolean).join(', ')}
            {info.lostNotes ? `: ${info.lostNotes}` : ''}
          </span>
        )}
      </div>
      {info.lostAt && hasPermission('quotations:edit') && (
        <button className="btn-secondary btn-sm" onClick={onEditLost}>
          Change
        </button>
      )}
    </div>
  )
}
