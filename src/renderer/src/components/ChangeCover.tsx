import { useState } from 'react'
import { Loader2, Shield } from 'lucide-react'
import type { PolicyCoverInfo } from '../../../shared/types'
import { CheckList, Modal } from './ui'

/** Before the cover of a policy is opened: who else gets the change (user 2026-12-29: it asks) */
export default function ChangeCover({
  cover,
  onOpen,
  onClose
}: {
  cover: PolicyCoverInfo
  /** The other policies that get the change too */
  onOpen: (withIds: string[]) => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const open = async (): Promise<void> => {
    setBusy(true)
    try {
      await onOpen(chosen)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Who gets the change?"
      icon={<Shield size={18} />}
      onClose={onClose}
      width={520}
      footer={
        <>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={busy} onClick={() => void open()}>
            {busy && <Loader2 size={14} className="spin" />}
            {chosen.length ? `Change ${chosen.length + 1} policies` : 'Change this policy only'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        These policies have the same cover. Tick the ones that get the same change. The quotation
        stays as the client received it.
      </p>
      <CheckList
        aria-label="Other policies"
        options={cover.peers}
        getKey={(p) => p.id}
        getLabel={(p) => p.vesselName || p.policyNumber}
        getDetail={(p) => p.policyNumber}
        selected={chosen}
        onChange={setChosen}
        allNone
      />
    </Modal>
  )
}
