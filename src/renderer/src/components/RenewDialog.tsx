import { useEffect, useRef, useState } from 'react'
import { RefreshCw, AlertTriangle, Ban, ExternalLink } from 'lucide-react'
import { Modal, Spinner, Badge } from './ui'
import { useToast } from '../contexts/ToastContext'
import { confirmDialog } from './DialogHost'
import type { RenewalChoice, RenewalPlan, RenewalVesselPlan } from '../../../shared/types'
import { formatDate } from '../utils/dateUtils'

interface Props {
  vesselId: string
  policyTypeId: string
  /** Shown in the title, e.g. "Hull" */
  coverName?: string
  onClose: () => void
  /** The new (or an existing) renewal quotation to open */
  onOpenQuotation: (quotationId: string) => void
}

const amt = (n: number | null | undefined): string =>
  n == null ? '-' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })

/** "50,000 − NCB 10% − UPCC 5% = 42,750" */
function lastYearText(p: RenewalVesselPlan): string {
  if (!p.premium) return 'No premium on record'
  const { technical, ncbPercent, upccPercent, payable } = p.premium
  if (ncbPercent == null && upccPercent == null) return amt(technical)
  const parts = [amt(technical)]
  if (ncbPercent != null) parts.push(`NCB ${Number(ncbPercent)}%`)
  if (upccPercent != null) parts.push(`UPCC ${Number(upccPercent)}%`)
  return `${parts.join(' − ')} = ${amt(payable)}`
}

function sourceText(p: RenewalVesselPlan): string {
  if (p.source === 'policy')
    return `Policy ${p.policyNumber || ''}${p.sourceQuotationRef ? ` (${p.sourceQuotationRef})` : ''}`
  if (p.source === 'record') return `Vessel record + ${p.sourceQuotationRef || 'last quotation'}`
  return p.vdpId ? 'Vessel record only' : 'Nothing to renew from'
}

/**
 * Renew one or more vessels of a cover into one renewal quotation. The clicked vessel is
 * ticked; its fleet and the other vessels of its last quotation can be added. For each vessel
 * the dialog shows where the renewal comes from and last year's premium, and asks which
 * alternative was taken when the quotation had several.
 */
export default function RenewDialog({
  vesselId,
  policyTypeId,
  coverName,
  onClose,
  onOpenQuotation
}: Props): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [ticked, setTicked] = useState<string[]>([vesselId])
  const [choices, setChoices] = useState<Record<string, RenewalChoice>>({})
  const [plan, setPlan] = useState<RenewalPlan | null>(null)
  // The request the shown plan answers: loading while the ticks / choices differ from it
  const reqKey = JSON.stringify([ticked, choices])
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const loading = loadedKey !== reqKey
  const [creating, setCreating] = useState(false)
  const reqNo = useRef(0)

  useEffect(() => {
    const n = ++reqNo.current
    const key = reqKey
    window.api
      .renewalPreview({ policyTypeId, clickedVesselId: vesselId, vesselIds: ticked, choices })
      .then((res) => {
        if (n !== reqNo.current) return
        if (!res || 'error' in (res as object)) {
          showError(
            (res as unknown as { message?: string })?.message || 'Could not read the renewal'
          )
          return
        }
        setPlan(res)
      })
      .catch((e) => showError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        if (n === reqNo.current) setLoadedKey(key)
      })
  }, [vesselId, policyTypeId, ticked, choices, reqKey, showError])

  const toggle = (id: string): void =>
    setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))
  const setChoice = (id: string, c: Partial<RenewalChoice>): void =>
    setChoices((all) => ({ ...all, [id]: { ...all[id], ...c } }))

  const create = async (): Promise<void> => {
    // No second renewal by mistake
    const existing = (plan?.candidates || []).filter(
      (c) => ticked.includes(c.vesselId) && c.existingRenewal
    )
    if (
      existing.length &&
      !(await confirmDialog(
        `A renewal quotation exists already for ${existing
          .map((c) => `${c.name} (${c.existingRenewal!.ref})`)
          .join(', ')}. Create another one anyway?`
      ))
    )
      return
    setCreating(true)
    try {
      const res = await window.api.renewalCreate({
        policyTypeId,
        clickedVesselId: vesselId,
        vesselIds: ticked,
        choices
      })
      showSuccess(
        `Renewal quotation created for ${ticked.length} vessel${ticked.length === 1 ? '' : 's'}`
      )
      onClose()
      onOpenQuotation(res.quotationId)
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Could not create the renewal')
    } finally {
      setCreating(false)
    }
  }

  const rows = plan?.candidates || []
  // Those with nothing to renew from stay a choice of their own
  const pickable = rows.filter((r) => r.source !== 'blank' || r.vdpId).map((r) => r.vesselId)
  const tickedRows = rows.filter((r) => ticked.includes(r.vesselId))
  const blocked = !plan || plan.blockers.length > 0 || ticked.length === 0

  return (
    <Modal
      title={`Renew ${coverName || 'cover'}`}
      icon={<RefreshCw size={18} />}
      onClose={onClose}
      width={980}
      closeOnOverlay={false}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            onClick={create}
            disabled={blocked || loading || creating}
            title={plan?.blockers.join(' ') || undefined}
          >
            {creating ? <Spinner size={14} /> : <RefreshCw size={14} />}
            Create renewal ({ticked.length} vessel{ticked.length === 1 ? '' : 's'})
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="muted" style={{ fontSize: '0.85rem' }}>
          Tick the vessels to renew together. Each comes in with last year&apos;s terms: from its
          policy, else from its vessel record and last quotation (the record wins where they
          differ). Pro-rata vessels renew for a full year.
        </div>

        {!plan && loading ? (
          <div style={{ padding: 24, display: 'flex', justifyContent: 'center' }}>
            <Spinner label="Reading last year's cover..." />
          </div>
        ) : (
          <div className="table-wrap" style={{ maxHeight: '52vh', opacity: loading ? 0.6 : 1 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    {pickable.length > 1 && (
                      <input
                        type="checkbox"
                        aria-label="Renew all the vessels"
                        title="All the vessels"
                        checked={pickable.every((id) => ticked.includes(id))}
                        onChange={(e) => setTicked(e.target.checked ? pickable : [vesselId])}
                      />
                    )}
                  </th>
                  <th>Vessel</th>
                  <th>From</th>
                  <th>Ends</th>
                  <th className="num">Last year</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const on = ticked.includes(r.vesselId)
                  const nothing = r.source === 'blank' && !r.vdpId
                  return (
                    <RenewRow
                      key={r.vesselId}
                      row={r}
                      on={on}
                      nothing={nothing}
                      choice={choices[r.vesselId]}
                      onToggle={() => toggle(r.vesselId)}
                      onChoice={(c) => setChoice(r.vesselId, c)}
                      onOpen={(id) => {
                        onClose()
                        onOpenQuotation(id)
                      }}
                    />
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {plan && tickedRows.length > 0 && (
          <div style={{ fontSize: '0.85rem' }}>
            <span className="muted">Period: </span>
            {plan.periodText}
          </div>
        )}
        {plan?.warnings.map((w) => (
          <div
            key={w}
            style={{ display: 'flex', gap: 8, color: 'var(--warning)', fontSize: '0.85rem' }}
          >
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            {w}
          </div>
        ))}
        {plan?.blockers.map((b) => (
          <div
            key={b}
            style={{ display: 'flex', gap: 8, color: 'var(--danger)', fontSize: '0.85rem' }}
          >
            <Ban size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            {b}
          </div>
        ))}
      </div>
    </Modal>
  )
}

function RenewRow({
  row: r,
  on,
  nothing,
  choice,
  onToggle,
  onChoice,
  onOpen
}: {
  row: RenewalVesselPlan
  on: boolean
  nothing: boolean
  choice?: RenewalChoice
  onToggle: () => void
  onChoice: (c: Partial<RenewalChoice>) => void
  onOpen: (quotationId: string) => void
}): React.JSX.Element {
  const details =
    on &&
    (r.alternatives.length >= 2 ||
      r.payableDetected ||
      r.differences.length > 0 ||
      r.premiumNote ||
      r.note ||
      r.existingRenewal)
  return (
    <>
      <tr className={on ? 'selected' : undefined} style={{ opacity: nothing && !on ? 0.6 : 1 }}>
        <td>
          <input type="checkbox" checked={on} onChange={onToggle} aria-label={`Renew ${r.name}`} />
        </td>
        <td>
          <div style={{ fontWeight: 600 }}>{r.name}</div>
          {r.imo && (
            <div className="muted" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
              {r.imo}
            </div>
          )}
        </td>
        <td>
          {sourceText(r)}
          {r.existingRenewal && !on && (
            <div style={{ marginTop: 2 }}>
              <Badge tone="info">Renewal {r.existingRenewal.ref}</Badge>
            </div>
          )}
        </td>
        <td style={{ whiteSpace: 'nowrap' }}>{r.endDate ? fmtDate(r.endDate) : '-'}</td>
        <td className="num" style={{ whiteSpace: 'nowrap' }}>
          {r.currency && r.premium ? `${r.currency} ` : ''}
          {lastYearText(r)}
        </td>
      </tr>
      {details && (
        <tr className="selected">
          <td />
          <td colSpan={4} style={{ paddingTop: 0 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.82rem' }}>
              {r.existingRenewal && (
                <div
                  style={{ color: 'var(--warning)', display: 'flex', gap: 8, alignItems: 'center' }}
                >
                  A renewal quotation exists already: {r.existingRenewal.ref}
                  <button
                    className="btn-ghost btn-sm"
                    onClick={() => onOpen(r.existingRenewal!.id)}
                  >
                    <ExternalLink size={13} /> Open it
                  </button>
                </div>
              )}
              {r.alternatives.length >= 2 && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ color: r.altId ? undefined : 'var(--danger)' }}>
                    Alternative taken last year:
                  </span>
                  <select
                    value={choice?.altId || r.altId || ''}
                    onChange={(e) => onChoice({ altId: e.target.value || null })}
                  >
                    {!r.altId && <option value="">Choose...</option>}
                    {r.alternatives.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                        {a.premium != null ? ` (${amt(a.premium)})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {r.premiumNote && <div className="muted">{r.premiumNote}</div>}
              {r.payableDetected && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={!!choice?.recordPremiumAsIs}
                    onChange={(e) => onChoice({ recordPremiumAsIs: e.target.checked })}
                  />
                  Take the record&apos;s premium as it stands (it is the premium before discounts)
                </label>
              )}
              {r.differences.length > 0 && (
                <div>
                  <span className="muted">
                    The record wins where it differs from the quotation:{' '}
                  </span>
                  {r.differences
                    .map((d) => `${d.label} ${d.record} (quotation ${d.quotation})`)
                    .join(' · ')}
                </div>
              )}
              {r.note && <div className="muted">{r.note}</div>}
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

function fmtDate(iso: string): string {
  return formatDate(iso) || iso
}
