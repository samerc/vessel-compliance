import { useEffect, useState } from 'react'
import type { VesselDynamicPolicy } from '../../../shared/types'
import type { UndoPreview, UndoTarget } from '../../../shared/policyUndo'
import { localTodayISO } from '../../../shared/renewal'
import { useToast } from '../contexts/ToastContext'
import { creditInNotes, timeInNotes } from '../utils/cancellationChoice'
import { formatDate } from '../utils/dateUtils'
import { confirmDoubleCover, coverRow } from '../utils/doubleCover'
import { asArray, ok } from '../utils/ipc'
import AskButton from './AskButton'
import IssueEndorsement, { type EndorsementStart } from './IssueEndorsement'
import { Field, Modal, Spinner } from './ui'

const messageOf = (e: unknown, other: string): string => (e instanceof Error && e.message) || other

/**
 * A policy cancelled, or a sale recorded, by mistake: everything goes back as it was. A
 * cancellation that was sent stays, and an endorsement puts the policy back in force.
 */
export default function PutBack({
  target,
  onClose,
  onDone
}: {
  target: UndoTarget
  onClose: () => void
  onDone: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [info, setInfo] = useState<UndoPreview | null>(null)
  /** By policy; one not answered yet is not here */
  const [sent, setSent] = useState<Record<string, boolean>>({})
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [endorse, setEndorse] = useState<EndorsementStart | null>(null)

  useEffect(() => {
    let live = true
    window.api
      .policyUndoPreview(target, sent)
      .then(ok)
      .then((p) => {
        if (live) setInfo(p)
      })
      .catch((e) => {
        if (!live) return
        showError(messageOf(e, 'It could not be read'))
        onClose()
      })
    return () => {
      live = false
    }
    // The target does not change while the window is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent])

  const sale = info?.kind === 'sale'
  const open = info?.policies.filter((p) => !p.signed && sent[p.key] === undefined) || []

  const submit = async (): Promise<void> => {
    if (!info) return
    setSaving(true)
    try {
      const read = async (): Promise<VesselDynamicPolicy[]> =>
        asArray<VesselDynamicPolicy>(await window.api.getVesselDynamicPolicies(info.vesselId))
      for (const r of await read()) {
        if (!info.policies.some((p) => p.recordId === r.id)) continue
        // Its period is over: it comes back as expired
        const { to } = coverRow(r)
        if (to && to < localTodayISO()) continue
        if (
          !(await confirmDoubleCover(info.vesselId, info.vesselName, r.policyTypeName || '', {
            ...coverRow(r),
            exceptId: r.id
          }))
        )
          return setSaving(false)
      }
      const { reinstate, filesLeft } = await window.api.policyUndoRestore(target, {
        sent,
        reason: reason.trim()
      })
      showSuccess(sale ? 'The sale was undone' : 'The policy was put back')
      if (filesLeft?.length)
        showError(`Close it in Word and delete it by hand: ${filesLeft.join(', ')}`)
      if (!reinstate.length) return onDone()
      const records = await read()
      const notesOf = (id: string): string | undefined => records.find((r) => r.id === id)?.notes
      setEndorse({
        policyIds: reinstate.map((r) => r.recordId),
        date: reinstate[0].date,
        reinstate: {
          time: timeInNotes(notesOf(reinstate[0].recordId)),
          charges: Object.fromEntries(
            reinstate.map((r) => [
              r.recordId,
              r.credit
                ? { ...r.credit, instalments: [], dueDates: [] }
                : creditInNotes(notesOf(r.recordId))
            ])
          )
        }
      })
    } catch (e) {
      showError(messageOf(e, 'It was not put back'))
      setSaving(false)
    }
  }

  if (endorse && info)
    return (
      <IssueEndorsement
        vesselId={info.vesselId}
        start={endorse}
        onChanged={() => {}}
        onClose={onDone}
      />
    )

  return (
    <Modal
      title={sale ? `Undo the sale: ${info?.vesselName}` : 'Put back in force'}
      onClose={onClose}
      width={640}
      guard
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>
            Close
          </button>
          <button
            className="btn-primary"
            onClick={() => void submit()}
            disabled={
              saving || !info?.allowed || !reason.trim() || open.length > 0 || !info.lines.length
            }
            title={
              !info
                ? 'Still loading, wait a moment'
                : !info.allowed || !info.lines.length
                  ? 'It cannot be put back: see the reason above'
                  : open.length > 0
                    ? 'Settle what is listed above first'
                    : !reason.trim()
                      ? 'Type the reason first'
                      : undefined
            }
          >
            {sale ? 'Undo the sale' : 'Put back in force'}
          </button>
        </>
      }
    >
      {!info ? (
        <Spinner label="Reading what was changed..." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '0.86rem' }}>
          <p className="muted" style={{ margin: 0 }}>
            {sale ? 'Sale recorded' : 'Cancelled'}
            {info.by ? ` by ${info.by} on ${formatDate(info.on)}` : ' before the app kept by whom'}.
          </p>
          {!info.allowed && (
            <p style={{ margin: 0, color: 'var(--danger)' }}>
              Only an administrator{info.by ? ` or ${info.by}` : ''} can put it back.{' '}
              <AskButton
                what={`${sale ? 'undo the sale of' : 'put back in force the policy of'} ${info.vesselName}`}
              >
                Ask an administrator
              </AskButton>
            </p>
          )}
          {info.policies.map((p) => (
            <Field
              key={p.key}
              label={`${p.label}, cancelled${p.cancelledOn ? ` from ${formatDate(p.cancelledOn)}` : ''}`}
              hint={
                p.signed
                  ? 'Its cancellation endorsement is signed: it stays, and a new endorsement puts the policy back.'
                  : undefined
              }
              required
            >
              <select
                value={
                  p.signed ? 'yes' : sent[p.key] === undefined ? '' : sent[p.key] ? 'yes' : 'no'
                }
                disabled={p.signed}
                onChange={(e) =>
                  setSent((s) => {
                    const next = { ...s }
                    if (e.target.value) next[p.key] = e.target.value === 'yes'
                    else delete next[p.key]
                    return next
                  })
                }
              >
                <option value="">Was the cancellation sent already?</option>
                <option value="no">No, it was not sent</option>
                <option value="yes">Yes, it was sent</option>
              </select>
            </Field>
          ))}
          {open.length === 0 && (
            <>
              <div>
                <b>What goes back</b>
                <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                  {info.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                {!info.lines.length && <span className="muted">Nothing is left to put back.</span>}
              </div>
              {info.kept.length > 0 && (
                <div>
                  <b style={{ color: 'var(--warning)' }}>Changed since, stays as it is</b>
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                    {info.kept.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          <Field label="Reason" required hint="Kept in the activity of the vessel, not printed">
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  )
}
