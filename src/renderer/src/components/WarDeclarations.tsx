import { useEffect, useState } from 'react'
import { CheckCircle, Clock, FileCheck, FilePlus2 } from 'lucide-react'
import {
  DECLARATION_LABELS,
  declarationChanges,
  type DeclarationContent,
  type WarDeclaration
} from '../../../shared/warDeclaration'
import { localTodayISO } from '../../../shared/renewal'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import { DateInput, Field, Modal } from './ui'
import WarDeclarationWindow from './WarDeclarationWindow'

export interface DeclarationRow {
  /** null = the vessel was only typed on the quotation */
  vessel: { id: string | null; name: string }
  declaration: WarDeclaration | null
  /** The day its policy starts, when it is known */
  start?: string
  /** The day it ends */
  end?: string
}

const messageOf = (e: unknown): string => (e instanceof Error && e.message) || 'It was not saved'

/** The war declaration of each vessel: made, approved by the reinsurer, issued again */
export default function WarDeclarations({
  rows,
  quotationId,
  policyId,
  needed,
  plain,
  onChanged,
  onApproved,
  onLinkVessel
}: {
  rows: DeclarationRow[]
  /** What a new declaration is made from */
  quotationId?: string
  policyId?: string
  /** The policy gets no number without it (a setting): said on the bar */
  needed?: boolean
  /** On its issued policy: a line instead of a bar */
  plain?: boolean
  onChanged: () => void
  onApproved?: () => void
  /** A typed vessel needs a record first */
  onLinkVessel?: () => void
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()
  const [making, setMaking] = useState<DeclarationRow | null>(null)
  const [approving, setApproving] = useState<{ d: WarDeclaration; on: string; note: string }>()
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState<Record<string, DeclarationContent>>({})
  const canEdit = hasPermission('quotations:edit') || hasPermission('policies:manage')

  // What the quotation says today, against what the reinsurer was sent
  const sent = rows.flatMap((r) => (r.declaration && r.vessel.id ? [r.vessel.id] : [])).join(',')
  useEffect(() => {
    if (!sent || !(quotationId || policyId)) return
    let live = true
    void import('../services/WarDeclarationService').then(({ loadDeclaration }) =>
      Promise.all(
        sent.split(',').map(async (vesselId) => {
          // Not compared is not the same as different: the row stays without a remark
          const read = await loadDeclaration({ vesselId, quotationId, policyId }).catch(() => null)
          if (live && read) setNow((n) => ({ ...n, [vesselId]: read.content }))
        })
      )
    )
    return () => {
      live = false
    }
  }, [sent, quotationId, policyId])

  const run = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try {
      await work()
    } catch (e) {
      showError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const openFile = async (d: WarDeclaration): Promise<void> => {
    if (ok(await window.api.warDeclarationOpenFile(d.id))) return
    const again = await confirmDialog(
      'The Word file of the declaration is not in its folder. Save a copy of it?',
      { title: 'File not found', confirmLabel: 'Save a copy', isDangerous: false }
    )
    if (!again) return
    const [{ declarationFile }, { saveFile }] = await Promise.all([
      import('../services/WarDeclarationService'),
      import('../utils/saveFile')
    ])
    const data = await declarationFile(d.content)
    await saveFile(new Blob([data as BlobPart]), `${d.content.vesselName} - Declaration.docx`)
  }
  const remove = async (d: WarDeclaration): Promise<void> => {
    if (
      !(await confirmDialog(
        `Delete the war declaration of ${d.content.vesselName} and its Word file? If it replaced another one, that one is valid again.`
      ))
    )
      return
    try {
      await window.api.warDeclarationDelete(d.id)
      showSuccess('Declaration deleted')
    } finally {
      onChanged()
    }
  }
  const approve = async (
    d: WarDeclaration,
    approval: { on: string; note: string } | null
  ): Promise<void> => {
    await window.api.warDeclarationApprove(d.id, approval)
    showSuccess(approval ? 'Declaration approved' : 'Approval taken back')
    setApproving(undefined)
    onChanged()
    if (approval) onApproved?.()
  }

  return (
    <>
      {rows.map((row) => {
        const { vessel, declaration: d, start, end } = row
        const fresh = vessel.id ? now[vessel.id] : undefined
        const differs = d && fresh ? declarationChanges(d.content, fresh) : []
        const remarks = d
          ? [
              ...(differs.length
                ? [`changed since: ${differs.map((k) => DECLARATION_LABELS[k]).join(', ')}`]
                : []),
              ...(start && start !== d.content.fromDate
                ? [`the policy starts on ${formatDate(start)}`]
                : []),
              ...(end && end !== d.content.toDate ? [`the policy ends on ${formatDate(end)}`] : [])
            ]
          : []
        const tone = !d
          ? 'var(--info)'
          : d.approvedOn && !remarks.length
            ? 'var(--success)'
            : 'var(--warning)'
        const Icon = !d ? FileCheck : d.approvedOn ? CheckCircle : Clock
        return (
          <div
            key={d?.id || vessel.id || vessel.name}
            className={plain ? 'outcome-bar plain' : 'outcome-bar'}
            role="status"
            style={{ '--tone': tone } as React.CSSProperties}
          >
            <Icon size={16} />
            <div className="outcome-text">
              <b>
                War declaration{' '}
                {!d
                  ? 'not made yet'
                  : d.approvedOn
                    ? `approved on ${formatDate(d.approvedOn)}`
                    : 'waiting for approval'}
              </b>
              {!plain && (
                <span>
                  {vessel.name}
                  {d && `, ${formatDate(d.content.fromDate)} to ${formatDate(d.content.toDate)}`}
                </span>
              )}
              {needed && !d?.approvedOn && (
                <span>The policy can be prepared now. It gets its number after the approval</span>
              )}
              {d?.approvalNote && <span>{d.approvalNote}</span>}
              {remarks.length > 0 && <span>{remarks.join('; ')}</span>}
            </div>
            <div className="outcome-actions">
              {d && (
                <button
                  className="btn-secondary btn-sm"
                  disabled={busy}
                  title={`Issued by ${d.issuedBy} on ${formatDate(d.issuedOn)}`}
                  onClick={() => void run(() => openFile(d))}
                >
                  Open
                </button>
              )}
              {canEdit && d && (
                <>
                  {!d.approvedOn && (
                    <button
                      className="btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => setApproving({ d, on: localTodayISO(), note: '' })}
                    >
                      Mark as approved
                    </button>
                  )}
                  <button
                    className="btn-secondary btn-sm"
                    disabled={busy}
                    title="Make a corrected one in its place"
                    onClick={() => setMaking(row)}
                  >
                    Reissue
                  </button>
                  {d.approvedOn ? (
                    <button
                      className="btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => void run(() => approve(d, null))}
                    >
                      Take approval back
                    </button>
                  ) : (
                    <button
                      className="btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => void run(() => remove(d))}
                    >
                      Delete
                    </button>
                  )}
                </>
              )}
              {canEdit && !d && (vessel.id || onLinkVessel) && (
                <button
                  className="btn-primary btn-sm"
                  onClick={() => (vessel.id ? setMaking(row) : onLinkVessel?.())}
                >
                  <FilePlus2 size={14} /> Make it
                </button>
              )}
            </div>
          </div>
        )
      })}
      {making?.vessel.id && (
        <WarDeclarationWindow
          vessel={{ id: making.vessel.id, name: making.vessel.name }}
          quotationId={quotationId}
          policyId={policyId}
          replaces={making.declaration || undefined}
          onClose={() => setMaking(null)}
          onDone={() => {
            setMaking(null)
            onChanged()
          }}
        />
      )}
      {approving && (
        <Modal
          title={`Approved: ${approving.d.content.vesselName}`}
          icon={<CheckCircle size={18} />}
          onClose={() => setApproving(undefined)}
          guard
          width={420}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setApproving(undefined)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                disabled={busy || !approving.on}
                title={!approving.on ? 'Enter the date of the approval first' : undefined}
                onClick={() =>
                  void run(() => approve(approving.d, { on: approving.on, note: approving.note }))
                }
              >
                Save
              </button>
            </>
          }
        >
          <Field label="Approved by the reinsurer on" required>
            <DateInput
              aria-label="Approved on"
              value={approving.on}
              onChange={(e) => setApproving({ ...approving, on: e.target.value })}
            />
          </Field>
          <Field label="Note">
            <textarea
              rows={2}
              value={approving.note}
              onChange={(e) => setApproving({ ...approving, note: e.target.value })}
            />
          </Field>
        </Modal>
      )}
    </>
  )
}
