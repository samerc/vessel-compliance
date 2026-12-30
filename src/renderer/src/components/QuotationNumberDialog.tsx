import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Field, Modal } from './ui'
import { KEEP_REGISTER_ROW, QUOTATION_NUMBER } from '../../../shared/requests'

/**
 * The register of quotations could not be used while approving (open in Excel, folder offline):
 * try again, or go on without it. A quotation approved before keeps its number, only its row
 * stays as it was; a new one gets a number the user took in the register.
 */
export default function QuotationNumberDialog({
  error,
  current,
  prefix,
  onTry,
  onClose
}: {
  error: string
  /** The number it has already, null for a new one */
  current: string | null
  /** "Q/N/P/26/" */
  prefix: string
  /** Approves; the message when it did not work. `own` = without the register */
  onTry: (own?: string) => Promise<string | null>
  onClose: () => void
}): React.JSX.Element {
  const [own, setOwn] = useState(prefix)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(error)
  const go = async (number?: string): Promise<void> => {
    setBusy(true)
    const failed = await onTry(number)
    if (failed === null) return onClose()
    setProblem(failed)
    setBusy(false)
  }
  const typed = own.trim().toUpperCase()
  const right = QUOTATION_NUMBER.test(typed)
  return (
    <Modal
      title="Quotation number"
      width={500}
      closeOnOverlay={false}
      onClose={() => !busy && onClose()}
    >
      <p role="alert" style={{ marginTop: 0, color: 'var(--danger)', fontSize: '0.86rem' }}>
        {problem}
      </p>
      <button className="btn-primary" disabled={busy} onClick={() => void go()}>
        {busy && <Loader2 size={14} className="spin" />} Try again
      </button>
      <div style={{ marginTop: 18 }}>
        {current ? (
          <>
            <p style={{ fontSize: '0.86rem' }}>
              Or approve it now: it keeps {current}, and its row in the register stays as it was.
            </p>
            <button
              className="btn-secondary"
              disabled={busy}
              onClick={() => void go(KEEP_REGISTER_ROW)}
            >
              Approve without the register
            </button>
          </>
        ) : (
          <Field
            label="Or a number you took from the register yourself"
            hint="Its row in the register is then yours to fill."
          >
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={own}
                disabled={busy}
                onChange={(e) => setOwn(e.target.value.toUpperCase())}
                style={{ flex: 1, fontFamily: 'var(--font-mono)' }}
              />
              <button
                className="btn-secondary"
                disabled={busy || !right}
                title={right ? undefined : 'Type the whole number, like Q/N/P/26/2100'}
                onClick={() => void go(typed)}
              >
                Use this number
              </button>
            </div>
          </Field>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn-ghost" disabled={busy} onClick={onClose}>
          Not now
        </button>
      </div>
    </Modal>
  )
}
