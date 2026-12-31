import { useEffect } from 'react'
import type { PolicyEndorsement, SalePolicy } from '../../../shared/types'
import { StrMoneyInput } from './quotation-tabs/shared'
import type { GivenDiscount } from '../utils/premiumCalc'
import { RECLAIM_BASIS_LABEL, type CancellationResult } from '../utils/cancellationCalc'
import { asArray } from '../utils/ipc'
import { formatDate } from '../utils/dateUtils'
import EndorsedReturn from './EndorsedReturn'
import {
  daysText,
  endorsedPart,
  endorsedPremiums,
  givenName,
  instalmentsOf,
  money,
  needsCommission,
  nrPartOf,
  premiumPaid,
  type PolicyChoice
} from '../utils/cancellationChoice'

/**
 * The return premium of one policy being cancelled: the figures, the broker's commission, the
 * non-refundable part and the NCB / UPCC to reclaim. Used by Vessel sold and Cancel policy.
 */
export default function ReturnPremium({
  policy: p,
  choice: c,
  result: res,
  date,
  time,
  commissionOptional = false,
  onChange
}: {
  policy: SalePolicy
  choice: PolicyChoice
  result: CancellationResult | null
  /** Of the cancellation */
  date: string
  time: string
  /** No credit advice goes out: a missing commission is not an error */
  commissionOptional?: boolean
  onChange: (change: Partial<PolicyChoice>) => void
}): React.JSX.Element {
  const recordId = p.vesselPolicyId
  const read = !!c.endorsed
  useEffect(() => {
    if (!recordId || read) return
    let alive = true
    window.api
      .endorsementOfRecord(recordId)
      .then((l) => alive && onChange({ endorsed: endorsedPremiums(asArray<PolicyEndorsement>(l)) }))
      .catch(() => {})
    return () => {
      alive = false
    }
    // Read once per policy
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordId, read])
  const cur = p.currency || 'USD'
  const label = p.policyNumber || 'No number'
  const given = givenName(c.ncb, c.upcc)
  const hasGiven = !!given
  return (
    <>
      {res ? (
        <div>
          {daysText(res.remainingDays)} of {daysText(res.totalDays)} days (to the hour): {cur}{' '}
          {money(res.grossReturn)}
          {res.given &&
            ` less ${given || 'NCB/UPCC'} ${cur} ${money(res.reclaimed)}` +
              (res.reclaimBasis === 'onRisk'
                ? ` (${money(res.given.total)} x ${daysText(res.onRiskDays)}/${daysText(res.totalDays)} days on risk)`
                : '')}{' '}
          {c.withEndorsed &&
            ` with the endorsements ${cur} ${money(endorsedPart(p, c, date, time))}`}{' '}
          ={' '}
          <strong style={{ color: res.returnPremium <= 0 ? 'var(--danger)' : undefined }}>
            return premium {cur} {money(res.returnPremium)}
          </strong>
          {res.returnCommission > 0 && (
            <span style={{ color: 'var(--text-secondary)' }}>
              {' '}
              (commission {cur} {money(res.returnCommission)})
            </span>
          )}
        </div>
      ) : (
        <div style={{ color: 'var(--danger)' }}>
          The premium or the dates are missing: no return premium can be worked out
          {c.action === 'quiet' ? ' (the policy is still set to cancelled)' : ''}
        </div>
      )}
      <EndorsedReturn
        list={c.endorsed || []}
        part={endorsedPart(p, c, date, time)}
        on={!!c.withEndorsed}
        currency={cur}
        onChange={(withEndorsed) => onChange({ withEndorsed })}
      />
      {hasGiven && !p.policyDocId && !p.afterDiscount && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
          <input
            type="checkbox"
            checked={c.premiumIsBefore}
            onChange={(e) => onChange({ premiumIsBefore: e.target.checked })}
          />
          <span>
            The premium {cur} {money(Number(p.premium) || 0)} is before the {given}
            {c.premiumIsBefore && `: ${cur} ${money(premiumPaid(p, c))} was paid`}
          </span>
        </label>
      )}
      {!p.policyDocId && (
        <div
          style={{
            display: 'flex',
            gap: '6px',
            alignItems: 'center',
            marginTop: '6px',
            flexWrap: 'wrap'
          }}
        >
          <span>Instalments of the policy</span>
          <select
            aria-label={`Instalments of ${label}`}
            value={c.instalments.length}
            onChange={(e) => onChange({ instalments: instalmentsOf(p, Number(e.target.value)) })}
            style={{ width: 'auto' }}
          >
            <option value={0}>Not known</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
      )}
      {!!res && c.instalments.length > 1 && res.instalments.length > 0 && (
        <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>
          Credited in {res.instalments.length} of {c.instalments.length} instalments:{' '}
          {res.instalments
            .map((i) => money(i.premiumAmount) + (i.dueDate ? ` (${formatDate(i.dueDate)})` : ''))
            .join(' + ')}
        </div>
      )}
      {(needsCommission(p) || Number(p.commissionPercent) > 0) && (
        <div
          style={{
            display: 'flex',
            gap: '6px',
            alignItems: 'center',
            marginTop: '6px',
            flexWrap: 'wrap'
          }}
        >
          <span>Commission{p.brokerName ? ` (${p.brokerName})` : ''}</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={c.commission}
            onChange={(e) => onChange({ commission: e.target.value })}
            aria-label={`Commission % for ${label}`}
            style={{ width: '80px' }}
          />
          <span>%</span>
          {!(parseFloat(c.commission) > 0) &&
            p.commissionRates.map((r) => (
              <button
                key={r}
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => onChange({ commission: String(r) })}
              >
                {r}%
              </button>
            ))}
          {needsCommission(p) && !commissionOptional && !(parseFloat(c.commission) > 0) && (
            <span style={{ color: 'var(--danger)' }}>
              Through a broker: enter the commission for the credit advice
            </span>
          )}
        </div>
      )}
      {nrPartOf(p, c) && (
        <div style={{ marginTop: '6px' }}>
          <div style={{ color: 'var(--text-secondary)' }}>
            Non-refundable: {nrPartOf(p, c)!.label} ({cur} {money(nrPartOf(p, c)!.amount)})
            {res && res.nonRefundableHeld > 0
              ? `: ${cur} ${money(res.nonRefundableHeld)} is not returned`
              : ''}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
            <input
              type="checkbox"
              checked={c.refundNR}
              onChange={(e) => onChange({ refundNR: e.target.checked })}
            />
            Refund the non-refundable part too (exception)
          </label>
        </div>
      )}
      {(hasGiven || c.reclaim) && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
          <input
            type="checkbox"
            checked={c.reclaim}
            onChange={(e) => onChange({ reclaim: e.target.checked })}
          />
          Reclaim the {given || 'NCB/UPCC'} given (taken off the return premium)
        </label>
      )}
      {c.reclaim && (
        <div className="segmented" style={{ marginTop: '6px' }}>
          {(['onRisk', 'full'] as const).map((b) => (
            <button
              key={b}
              type="button"
              className={c.reclaimBasis === b ? 'active' : ''}
              onClick={() => onChange({ reclaimBasis: b })}
            >
              {RECLAIM_BASIS_LABEL[b]}
            </button>
          ))}
        </div>
      )}
      {c.reclaim && (
        <div style={{ display: 'flex', gap: '16px', marginTop: '6px', flexWrap: 'wrap' }}>
          {(['ncb', 'upcc'] as const).map((k) => (
            <div key={k} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span style={{ width: '40px' }}>{k.toUpperCase()}</span>
              <select
                value={c[k].type}
                onChange={(e) =>
                  onChange({ [k]: { ...c[k], type: e.target.value as GivenDiscount['type'] } })
                }
                aria-label={`${k.toUpperCase()} type`}
                style={{ width: '90px' }}
              >
                <option value="pct">%</option>
                <option value="amount">Amount</option>
              </select>
              {c[k].type === 'amount' ? (
                <StrMoneyInput
                  value={c[k].value}
                  onChange={(v) => onChange({ [k]: { ...c[k], value: v } })}
                  aria-label={`${k.toUpperCase()} given`}
                />
              ) : (
                <input
                  type="number"
                  value={c[k].value}
                  onChange={(e) => onChange({ [k]: { ...c[k], value: e.target.value } })}
                  aria-label={`${k.toUpperCase()} given`}
                  style={{ width: '90px' }}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
