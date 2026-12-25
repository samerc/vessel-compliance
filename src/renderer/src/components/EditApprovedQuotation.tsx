import { useState } from 'react'
import { GitBranch, Loader2, Pencil } from 'lucide-react'
import { Modal } from './ui'

/**
 * Changing an approved quotation. Not sent yet: the same quotation is opened again and keeps its
 * number. Sent: a revision, so what the client holds stays as it was.
 */
export default function EditApprovedQuotation({
  reference,
  nextRevision,
  exported,
  onReopen,
  onRevise,
  onClose
}: {
  reference: string
  nextRevision: number
  /** Exported since its approval: it may have been sent */
  exported: boolean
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
  return (
    <Modal
      title={`Edit ${reference}`}
      icon={<Pencil size={18} />}
      onClose={() => !busy && onClose()}
      width={480}
    >
      <p style={{ margin: '0 0 14px', fontSize: '0.9rem' }}>
        {exported
          ? 'This quotation is approved and was exported. Does the client have it?'
          : 'This quotation is approved. Does the client have it?'}
      </p>
      <div className="choice-list">
        <button disabled={!!busy} onClick={() => void run('reopen', onReopen)}>
          {busy === 'reopen' ? <Loader2 size={18} className="spin" /> : <Pencil size={18} />}
          <span>
            <b>No, edit this one</b>
            <span className="muted">
              Keeps its number, no revision. It has to be approved again before it goes out.
            </span>
          </span>
        </button>
        <button disabled={!!busy} onClick={() => void run('revise', onRevise)}>
          {busy === 'revise' ? <Loader2 size={18} className="spin" /> : <GitBranch size={18} />}
          <span>
            <b>Yes, create revision R{nextRevision}</b>
            <span className="muted">This one stays as the client received it.</span>
          </span>
        </button>
      </div>
    </Modal>
  )
}
