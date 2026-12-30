import { useEffect, useRef, useState } from 'react'
import type { SalePolicy, VesselDynamicPolicy, VesselNameHistory } from '../../../shared/types'
import { DateInput, Field, Modal, Spinner } from './ui'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { asArray, ok } from '../utils/ipc'
import { usePolicyStatus } from '../utils/usePolicyStatus'
import { othersRunning } from '../utils/doubleCover'
import { beforeCancelled, todayIso } from '../utils/policyAssureds'
import { parseGivenText } from '../utils/cancellationCalc'
import { hasRealPolicyNumber } from '../../../shared/signedScan'
import {
  asField,
  creditFor,
  dueInstalments,
  money,
  NOT_CALCULATED,
  premiumIsBefore,
  returnFor,
  returnNote,
  type PolicyChoice
} from '../utils/cancellationChoice'
import CancelReason from './CancelReason'
import IssueEndorsement, { type EndorsementStart } from './IssueEndorsement'
import OtherPolicies from './OtherPolicies'
import ReturnPremium from './ReturnPremium'

/**
 * Cancels a policy filled in by hand on a vessel: from a date and time, with its return premium
 * worked out or not. Both are written in the policy's notes, and its cancellation endorsement
 * can follow at once.
 */
export default function CancelVesselPolicy({
  policyId,
  vesselId,
  vesselName,
  onClose,
  onDone,
  onUndone
}: {
  policyId: string
  vesselId: string
  vesselName: string
  onClose: () => void
  onDone: () => void
  /** The cancellation was taken back from its message, after this window closed */
  onUndone: () => void
}): React.JSX.Element {
  const { showError } = useToast()
  // The endorsement is being written: taken back, it is not needed
  const writing = useRef(false)
  const { cancelled } = usePolicyStatus(() => {
    if (!writing.current) return onUndone()
    writing.current = false
    onDone()
  })
  const [policy, setPolicy] = useState<SalePolicy | null>(null)
  const [choice, setChoice] = useState<PolicyChoice | null>(null)
  const [mode, setMode] = useState<'return' | 'only'>('return')
  const [date, setDate] = useState(todayIso())
  const [time, setTime] = useState('12:00')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [write, setWrite] = useState(true)
  const [endorse, setEndorse] = useState<EndorsementStart | null>(null)
  const [saving, setSaving] = useState(false)
  const [records, setRecords] = useState<VesselDynamicPolicy[]>([])
  const [noReminder, setNoReminder] = useState<string[]>([])

  useEffect(() => {
    let alive = true
    window.api
      .getVesselPolicyForCancel(policyId)
      .then(ok)
      .then((p) => {
        if (!alive) return
        setPolicy(p)
        // The vessel was sold and its client cancels only now: often from that day, not always
        if (p.waitingSince) {
          setDate(p.waitingSince)
          setReason(p.waitingReason || '')
        }
        setChoice({
          action: 'quiet',
          reclaim: false,
          refundNR: false,
          reclaimBasis: 'onRisk',
          commission: '',
          ncb: asField(parseGivenText(p.ncbText)),
          upcc: asField(parseGivenText(p.upccText)),
          premiumIsBefore: premiumIsBefore(p),
          instalments: dueInstalments(p)
        })
        // Nothing to work out without a premium and a period
        if (!(Number(p.premium) > 0) || !p.inceptionDate || !p.expiryDate) setMode('only')
      })
      .catch((e) => {
        if (!alive) return
        showError((e instanceof Error && e.message) || 'Could not read the policy')
        onClose()
      })
    window.api
      .getVesselDynamicPolicies(vesselId)
      .then((l) => alive && setRecords(asArray<VesselDynamicPolicy>(l)))
      .catch(() => {})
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

  // The endorsement refers to the number of the policy
  const numbered = hasRealPolicyNumber(policy?.policyNumber || '')

  // One that waited itself: the others were settled when the vessel was sold
  const others =
    policy && !policy.waitingSince
      ? othersRunning(records, (p) => p.id === policyId, reason, date)
      : []

  const submit = async (): Promise<void> => {
    if (!policy || !choice || !date) return
    setSaving(true)
    try {
      const why = reason.trim()
      const line =
        `Cancelled ${formatDate(date)}${time ? ` ${time}` : ''}: ${why.replace(/\.$/, '')}.` +
        (mode === 'return' ? returnNote(result, choice, cur) : NOT_CALCULATED) +
        (note.trim() ? ` ${note.trim()}` : '')
      await window.api.cancelVesselPolicy(policyId, {
        effectiveDate: date,
        reason: why,
        note: line,
        waiting: others.map((p) => p.id).filter((id) => !noReminder.includes(id))
      })
      cancelled({ recordId: policyId })
      if (!write || !numbered) return onDone()
      const before = policy.waitingSince
        ? beforeCancelled(
            date,
            policy.waitingSince,
            asArray<VesselNameHistory>(
              await window.api.getVesselNameHistory(vesselId).catch(() => [])
            ),
            vesselName
          )
        : undefined
      writing.current = true
      setEndorse({
        policyId,
        date,
        before,
        cancel: {
          reason: why,
          time,
          returns: { [policyId]: mode === 'return' ? creditFor(policy, choice, result) : null }
        }
      })
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not cancel the policy')
      setSaving(false)
    }
  }

  if (endorse)
    return (
      <IssueEndorsement
        vesselId={vesselId}
        start={endorse}
        onChanged={onUndone}
        onClose={() => {
          writing.current = false
          onDone()
        }}
      />
    )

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
            disabled={saving || !policy || !date || !reason.trim() || nothingBack}
            title={
              !policy
                ? 'Still loading, wait a moment'
                : !date
                  ? 'Enter the date of the cancellation first'
                  : !reason.trim()
                    ? 'Choose or type the reason first'
                    : nothingBack
                      ? 'There is no premium to return: choose another way'
                      : undefined
            }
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
          {policy.waitingSince && (
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
              {policy.waitingReason || 'Vessel changed'} {formatDate(policy.waitingSince)}. Change
              the date if {policy.brokerName || 'the client'} cancels from another day.
            </p>
          )}
          <div className="form-grid cols-2">
            <Field label="Cancelled from" required>
              <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Time">
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <CancelReason value={reason} onChange={setReason} />
            <Field label="Note" hint="Kept on the policy, not printed">
              <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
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
                  title={
                    m === 'return' && missing.length > 0
                      ? `Missing on the policy: ${missing.join(', ')}`
                      : undefined
                  }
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
                    date={date}
                    time={time}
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
                  No return premium: the policy&apos;s notes say it was not calculated.
                  {missing.length > 0 &&
                    ` To work out the return premium, first add ${missing.join(' and ')} to the policy.`}
                </div>
              )}
            </div>
          </div>
          <OtherPolicies policies={others} off={noReminder} onChange={setNoReminder} />
          {numbered ? (
            <label className="end-check" style={{ fontSize: '0.84rem' }}>
              <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />
              <span>
                Write the cancellation endorsement next
                {mode === 'return' && ' (with its Credit Advice)'}
              </span>
            </label>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
              The policy has no number yet: no endorsement can be written.
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
