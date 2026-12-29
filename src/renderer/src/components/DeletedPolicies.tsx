import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { DeletedPolicy } from '../../../shared/policyUndo'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { doubledText } from '../utils/doubleCover'
import { asArray } from '../utils/ipc'
import { Modal } from './ui'

/** The policies deleted from a vessel, to restore */
export default function DeletedPolicies({
  vesselId,
  version,
  onRestored
}: {
  vesselId: string
  /** Read again when it changes */
  version: unknown
  onRestored: () => void
}): React.JSX.Element | null {
  const { showError, showSuccess, showToast } = useToast()
  const [list, setList] = useState<DeletedPolicy[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    window.api
      .policyUndoDeleted(vesselId)
      .then((l) => {
        if (live) setList(asArray<DeletedPolicy>(l))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [vesselId, version])

  const restore = async (p: DeletedPolicy): Promise<void> => {
    setBusy(true)
    try {
      const { recordId } = await window.api.policyUndoRestoreDeleted(p.id)
      showSuccess(`${p.label} restored`)
      const twice = await doubledText(vesselId, recordId)
      if (twice) showToast(twice, 'warning')
      setList((l) => l.filter((x) => x.id !== p.id))
      if (list.length === 1) setOpen(false)
      onRestored()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'It was not restored')
    } finally {
      setBusy(false)
    }
  }

  if (!list.length) return null
  return (
    <>
      <button className="chip" onClick={() => setOpen(true)} title="Policies deleted from here">
        <Trash2 size={13} /> Deleted <span className="chip-count">{list.length}</span>
      </button>
      {open && (
        <Modal title="Deleted policies" onClose={() => setOpen(false)} width={620}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {list.map((p) => (
              <div key={p.id} style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <div style={{ flex: 1, fontSize: '0.88rem' }}>
                  <b>{p.label}</b> {p.period}
                  <div className="muted" style={{ fontSize: '0.8rem' }}>
                    Deleted by {p.by} on {formatDate(p.on)}
                  </div>
                </div>
                <button
                  className="btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void restore(p)}
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
