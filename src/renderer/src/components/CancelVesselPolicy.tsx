import { useEffect, useState } from 'react'
import type { SalePolicy } from '../../../shared/types'
import { DateInput, Field, Modal, Spinner } from './ui'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { usePolicyStatus } from '../utils/usePolicyStatus'
import { todayIso } from '../utils/policyAssureds'
import { parseGivenText } from '../utils/cancellationCalc'
import {
  asField,
  money,
  returnFor,
  returnNote,
  type PolicyChoice
} from '../utils/cancellationChoice'
import ReturnPremium from './ReturnPremium'

/**
 * Cancels a policy filled in by hand on a vessel: from a date and time, with its return premium
 * worked out, or only marked as cancelled. Both are written in the policy's notes.
 */
export default function CancelVesselPolicy({
  policyId,
  vesselName,
  onClose,
  onDone,
  onUndone
}: {
  policyId: string
  vesselName: string
  onClose: () => void
  onDone: () => void
  /** The cancellation was taken back from its message, after this window closed */
  onUndone: () => void
}): React.JSX.Element {
  const { showError } = useToast()
  const { cancelled } = usePolicyStatus(onUndone)
  const [policy, setPolicy] = useState<SalePolicy | null>(null)
  const [choice, setChoice] = useState<PolicyChoice | null>(null)
  const [mode, setMode] = useState<'return' | 'only'>('return')
  const [date, setDate] = useState(todayIso())
  const [time, setTime] = useState('12:00')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    window.api
      .getVesselPolicyForCancel(policyId)
      .then(ok)
      .then((p) => {
        if (!alive) return
        setPolicy(p)
        setChoice({
          action: 'quiet',
          reclaim: false,
          refundNR: false,
          reclaimBasis: 'onRisk',
          commission: '',
          ncb: asField(parseGivenText(p.ncbText)),
          upcc: asField(parseGivenText(p.upccText)),
          instalments: []
        })
        // Nothing to work out without a premium and a period
        if (!(Number(p.premium) > 0) || !p.inceptionDate || !p.expiryDate) setMode('only')
      })
      .catch((e) => {
        if (!alive) return
        showError((e instanceof Error && e.message) || 'Could not read the policy')
        onClose()
      })
    return () => {
      alive = false
    }
    // Read once, when the window opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyId])

  const missing = policy
    ? [
        !(Number(policy.premium) > 0) && 'the premium',
        !policy.inceptionDate && 'the inception date',
        !policy.expiryDate && 'the end date'
      ].filter(Boolean)
    : []
  const cur = policy?.currency || 'USD'
  const result = policy && choice && date ? returnFor(policy, choice, date, time) : null
  // Dates the wrong way round, a cancellation after the end, or a reclaim above the return
  const nothingBack = mode === 'return' && !((result?.returnPremium || 0) > 0)

  const submit = async (): Promise<void> => {
    if (!policy || !choice || !date) return
    setSaving(true)
    try {
      const note =
        `Cancelled ${formatDate(date)}${time ? ` ${time}` : ''}${reason.trim() ? `: ${reason.trim().replace(/\.$/, '')}` : ''}.` +
        (mode === 'return' ? returnNote(result, choice, cur) : '')
      const was = await window.api.cancelVesselPolicy(policyId, { effectiveDate: date, note })
      cancelled(policyId, was, note)
      onDone()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not cancel the policy')
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Cancel policy"
      onClose={onClose}
      width={620}
      closeOnOverlay={false}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>
            Close
          </button>
          <button
            className="btn-danger"
            onClick={() => void submit()}
            disabled={saving || !policy || !date || nothingBack}
          >
            Cancel policy
          </button>
        </>
      }
    >
      {!policy || !choice ? (
        <Spinner label="Loading the policy..." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ fontSize: '0.88rem' }}>
            <span style={{ fontWeight: 600 }}>{policy.typeName || 'Policy'}</span>{' '}
            <span className="mono">{policy.policyNumber || 'No number'}</span> · {vesselName}
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              {policy.inceptionDate ? formatDate(policy.inceptionDate) : 'no inception date'} to{' '}
              {policy.expiryDate ? formatDate(policy.expiryDate) : 'no end date'}
              {' · '}
              {policy.premium ? `premium ${cur} ${money(Number(policy.premium))}` : 'no premium'}
            </div>
          </div>
          <div className="form-grid cols-2">
            <Field label="Cancelled from" required>
              <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Time">
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <Field label="Reason" hint="Optional, kept in the policy's notes" span="all">
              <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <div>
            <div className="segmented">
              {(
                [
                  ['return', 'With return premium'],
                  ['only', 'Without calculation']
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  className={mode === m ? 'active' : ''}
                  aria-pressed={mode === m}
                  disabled={m === 'return' && missing.length > 0}
                  onClick={() => setMode(m)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div style={{ marginTop: '10px', fontSize: '0.84rem' }}>
              {mode === 'return' ? (
                <>
                  <ReturnPremium
                    policy={policy}
                    choice={choice}
                    result={result}
                    commissionOptional
                    onChange={(change) => setChoice((c) => (c ? { ...c, ...change } : c))}
                  />
                  {nothingBack && result && (
                    <div style={{ color: 'var(--danger)', marginTop: '6px' }}>
                      Nothing to return: check the date, or choose Without calculation.
                    </div>
                  )}
                </>
              ) : (
                <div style={{ color: 'var(--text-secondary)' }}>
                  The policy is only marked as cancelled.
                  {missing.length > 0 &&
                    ` To work out the return premium, first add ${missing.join(' and ')} to the policy.`}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
