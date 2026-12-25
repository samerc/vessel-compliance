import { useState } from 'react'
import { GitBranch, Loader2, Pencil } from 'lucide-react'
import { Modal } from './ui'
import { formatDate } from '../utils/dateUtils'

/**
 * Changing an approved quotation that was exported. Not sent yet: the same quotation is opened again and keeps its
 * number. Sent: a revision, so what the client holds stays as it was.
 */
export default function EditApprovedQuotation({
  reference,
  nextRevision,
  sentOn,
  renewal,
  onReopen,
  onRevise,
  onClose
}: {
  reference: string
  nextRevision: number
  /** Marked as sent on the Renewals page */
  sentOn: string | null
  /** It renews a policy, so the Renewals page would say if it was sent */
  renewal: boolean
  onReopen: () => Promise<void>
  onRevise: () => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const [busy, setBusy] = useState<'reopen' | 'revise' | null>(null)
  const run = async (what: 'reopen' | 'revise', action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(what)
    try {
      await action()
    } finally {
      setBusy(null)
    }
  }
  const reopen = (
    <button key="reopen" disabled={!!busy} onClick={() => void run('reopen', onReopen)}>
      {busy === 'reopen' ? <Loader2 size={18} className="spin" /> : <Pencil size={18} />}
      <span>
        <b>{sentOn ? 'Edit this one anyway' : 'No, edit this one'}</b>
        <span className="muted">
          Keeps its number, no revision. It has to be approved again before it goes out.
        </span>
      </span>
    </button>
  )
  const revise = (
    <button key="revise" disabled={!!busy} onClick={() => void run('revise', onRevise)}>
      {busy === 'revise' ? <Loader2 size={18} className="spin" /> : <GitBranch size={18} />}
      <span>
        <b>
          {sentOn ? 'Create' : 'Yes, create'} revision R{nextRevision}
        </b>
        <span className="muted">This one stays as the client received it.</span>
      </span>
    </button>
  )
  return (
    <Modal
      title={`Edit ${reference}`}
      icon={<Pencil size={18} />}
      onClose={() => !busy && onClose()}
      width={480}
    >
      <p style={{ margin: '0 0 14px', fontSize: '0.9rem' }}>
        {sentOn
          ? `The client has this quotation: it was marked as sent on ${formatDate(sentOn)} on the Renewals page.`
          : `This quotation was exported${renewal ? ' and is not marked as sent on the Renewals page' : ''}. Does the client have it?`}
      </p>
      <div className="choice-list">{sentOn ? [revise, reopen] : [reopen, revise]}</div>
    </Modal>
  )
}
