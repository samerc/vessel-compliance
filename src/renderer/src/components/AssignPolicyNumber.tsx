import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Field, Modal } from './ui'
import { ok } from '../utils/ipc'
import type { PolicyNumberOptions } from '../../../shared/policyNumber'

const errMessage = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

/** A policy gets its number: the next one of the register, or one the user took there. A problem
 *  with the register never stops the policy: the number can always be typed */
export default function AssignPolicyNumber({
  policyId,
  onClose
}: {
  policyId: string
  /** The number, null = closed without one */
  onClose: (number: string | null) => void
}): React.JSX.Element {
  const [options, setOptions] = useState<PolicyNumberOptions | null>(null)
  const [own, setOwn] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    window.api
      .policyNumberOptions(policyId)
      .then(ok)
      .then((o) => {
        if (!alive) return
        setOptions(o)
        setOwn(o.typed || '')
      })
      .catch((e) => {
        if (!alive) return
        setOptions({ register: false, typed: null })
        setError(errMessage(e, 'The register could not be looked at'))
      })
    return () => {
      alive = false
    }
  }, [policyId])

  const assign = async (number?: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      onClose((await window.api.policyAssignNumber(policyId, number)).policyNumber)
    } catch (e) {
      setError(errMessage(e, 'The number could not be assigned'))
      setBusy(false)
    }
  }
  const typed = own.trim().toUpperCase()

  return (
    <Modal title="Policy number" width={480} guard onClose={() => !busy && onClose(null)}>
      <p style={{ margin: '0 0 14px', fontSize: '0.86rem' }}>
        {options?.typed
          ? `The vessel's record already has ${options.typed}: use it, or take a new one.`
          : 'The policy needs its number before it is printed or signed. It stays editable until it is signed.'}
      </p>
      <button
        className={options?.typed ? 'btn-secondary' : 'btn-primary'}
        disabled={!options?.register || busy}
        title={
          options && !options.register
            ? 'The register is not set yet: Policy Settings, Policy Numbers'
            : undefined
        }
        onClick={() => void assign()}
      >
        {busy && <Loader2 size={14} className="spin" />} Take the next number from the register
      </button>
      {options && !options.register && (
        <p className="muted" style={{ fontSize: '0.8rem' }}>
          The register is not set yet (Policy Settings, Policy Numbers).
        </p>
      )}
      <div style={{ marginTop: 16 }}>
        <Field label="Or a number you took from the register yourself">
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={own}
              placeholder="P26210001"
              disabled={busy}
              onChange={(e) => setOwn(e.target.value.toUpperCase())}
              style={{ flex: 1, fontFamily: 'var(--font-mono)' }}
            />
            <button
              className={options?.typed ? 'btn-primary' : 'btn-secondary'}
              disabled={busy || !/^[A-Z]\d{8}$/.test(typed)}
              title={
                !/^[A-Z]\d{8}$/.test(typed) ? 'Type the whole number, like P26210001' : undefined
              }
              onClick={() => void assign(typed)}
            >
              Use this number
            </button>
          </div>
        </Field>
      </div>
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.84rem' }}>
          {error}. Try again, or type a number you took yourself.
        </p>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn-ghost" disabled={busy} onClick={() => onClose(null)}>
          Not now
        </button>
      </div>
    </Modal>
  )
}
