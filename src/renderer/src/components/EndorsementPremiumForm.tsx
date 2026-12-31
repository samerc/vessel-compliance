import { Trash2 } from 'lucide-react'
import {
  commissionOf,
  moneyText,
  splitAmount,
  type EndorsementPremium
} from '../../../shared/endorsementPage'
import {
  adviceNames,
  calculatedAmount,
  creditPayments,
  type PremiumDraft
} from '../utils/endorsementPremium'
import { formatDate } from '../utils/dateUtils'
import { DateInput, Field, MoneyInput } from './ui'

export interface EndorsementBank {
  id: string
  name: string
  details: string
}

/** The premium of one policy in the endorsement window */
export default function EndorsementPremiumForm({
  label,
  value: d,
  result,
  cancels = false,
  days,
  banks,
  direct,
  ncb,
  dueDates,
  paid,
  onChange,
  onRemove
}: {
  /** "Hull H26..." */
  label: string
  value: PremiumDraft
  /** As it will be printed */
  result: EndorsementPremium
  /** The policy is cancelled: only a credit */
  cancels?: boolean
  days: { left: number; total: number } | null
  banks: EndorsementBank[]
  direct: boolean
  /** The policy's own, suggested */
  ncb: number | null
  /** Due dates of the policy */
  dueDates: string[]
  /** For the whole period: a cancellation is credited over the policy's instalments */
  paid?: number | null
  onChange: (d: PremiumDraft) => void
  onRemove: () => void
}): React.JSX.Element {
  const set = (p: Partial<PremiumDraft>): void => onChange({ ...d, ...p })
  const calculated = calculatedAmount(d, days)
  const even = splitAmount(result.amount, d.payments.length)
  const setPayment = (i: number, p: Partial<PremiumDraft['payments'][number]>): void =>
    set({ payments: d.payments.map((x, j) => (j === i ? { ...x, ...p } : x)) })
  const percent = (v: string): number => Math.min(100, Math.max(0, Number(v) || 0))
  const names = adviceNames(result)
  const bankGone = !!d.bank && !banks.some((b) => b.id === d.bankId)

  return (
    <div className="end-premium" role="group" aria-label={`Premium of ${label}`}>
      <div className="end-premium-top">
        <b>{label}</b>
        {!cancels && (
          <select
            aria-label={`Kind of premium of ${label}`}
            value={d.isReturn ? 'return' : 'additional'}
            onChange={(e) => set({ isReturn: e.target.value === 'return' })}
          >
            <option value="additional">Additional premium</option>
            <option value="return">Return premium</option>
          </select>
        )}
        <button
          type="button"
          className="btn-ghost btn-sm"
          title="No premium on this policy"
          aria-label={`No premium on ${label}`}
          onClick={onRemove}
        >
          <Trash2 size={14} />
        </button>
      </div>
      <div className="form-grid cols-3">
        {!cancels && (
          <>
            <Field label={`Annual premium (${d.currency})`} hint="Before the NCB. Optional">
              <MoneyInput
                aria-label={`Annual premium of ${label}`}
                value={d.annual}
                onChange={(v) =>
                  set({
                    annual: v || null,
                    amount: null,
                    // The NCB of the policy, until the user changes it
                    ...(v && !d.annual && d.ncb == null && { ncb })
                  })
                }
              />
            </Field>
            <Field label="NCB %" hint={ncb ? `The policy has ${ncb}%` : undefined}>
              <input
                type="number"
                min={0}
                max={99}
                step="any"
                aria-label={`NCB of ${label}`}
                value={d.ncb ?? ''}
                onChange={(e) =>
                  set({ ncb: e.target.value ? percent(e.target.value) : null, amount: null })
                }
              />
            </Field>
          </>
        )}
        <Field
          label={cancels ? 'Credit premium' : d.isReturn ? 'Return premium' : 'Premium to pay'}
          required
          hint={
            d.amount != null && calculated > 0 && d.amount !== calculated
              ? `Typed. Calculated: ${moneyText(calculated, d.currency)}`
              : undefined
          }
        >
          <MoneyInput
            aria-label={`Premium of ${label}`}
            value={result.amount || null}
            onChange={(v) => {
              const amount = v == null ? null : Math.abs(v)
              set({
                amount,
                ...(cancels && {
                  payments:
                    paid && d.of
                      ? creditPayments(amount || 0, paid, d.of, dueDates)
                      : d.payments.map((x) => ({ ...x, amount: null }))
                })
              })
            }}
          />
        </Field>
      </div>
      {!!d.annual && (
        <label className="end-check">
          <input
            type="checkbox"
            checked={d.proRata && !!days}
            disabled={!days}
            onChange={(e) => set({ proRata: e.target.checked, amount: null })}
          />
          <span>
            Pro-rata to the end of the policy{' '}
            <span className="muted">
              {days
                ? `(${days.left} of ${days.total} days)`
                : '(the dates of the policy are missing: see the top of the page below)'}
            </span>
          </span>
        </label>
      )}
      <label className="end-check">
        <input
          type="checkbox"
          checked={d.advice}
          onChange={(e) => set({ advice: e.target.checked })}
        />
        <span>
          Make the {d.isReturn ? 'Credit' : 'Debit'} Advice{' '}
          <span className="muted">
            {d.isReturn ? '' : '(untick when it is adjusted at expiry)'}
          </span>
        </span>
      </label>
      {d.advice && (
        <>
          <div className="form-grid cols-3">
            {cancels && !!paid && (
              <Field
                label="Instalments of the policy"
                hint={`Paid: ${moneyText(paid, d.currency)}`}
              >
                <select
                  aria-label={`Instalments of ${label}`}
                  value={d.of || 0}
                  onChange={(e) => {
                    const of = Number(e.target.value)
                    set({
                      of: of || undefined,
                      payments: creditPayments(result.amount, paid, of, dueDates)
                    })
                  }}
                >
                  <option value={0}>Not known</option>
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={d.isReturn ? 'Instalments credited' : 'Payments'}>
              <select
                aria-label={`Payments of ${label}`}
                value={d.payments.length}
                onChange={(e) =>
                  set({
                    payments: Array.from({ length: Number(e.target.value) }, (_, i) => ({
                      date: d.payments[i]?.date || '',
                      amount: null
                    }))
                  })
                }
              >
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Commission %"
              hint={
                d.commission > 0
                  ? `${moneyText(commissionOf(result).total, d.currency)}${d.broker ? `, ${d.broker.name}` : ''}`
                  : direct
                    ? 'Direct client'
                    : 'None'
              }
            >
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                aria-label={`Commission of ${label}`}
                value={d.commission || ''}
                onChange={(e) => set({ commission: percent(e.target.value) })}
              />
            </Field>
            {!d.isReturn && (
              <Field label="Bank" required>
                <select
                  aria-label={`Bank of ${label}`}
                  value={bankGone ? 'kept' : d.bankId || ''}
                  onChange={(e) => {
                    const b = banks.find((x) => x.id === e.target.value)
                    if (b) set({ bankId: b.id, bank: b.details })
                  }}
                >
                  <option value="">Choose...</option>
                  {bankGone && <option value="kept">As saved</option>}
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {d.payments.map((p, i) => (
            <div key={i} className="end-payment">
              <span>
                {d.isReturn
                  ? result.instalments[i]?.no
                    ? `Instalment ${result.instalments[i].no}${d.of ? ` of ${d.of}` : ''} due${d.of ? ' (optional)' : ''}`
                    : d.payments.length > 1
                      ? `Instalment ${i + 1} due`
                      : 'Instalment due (optional)'
                  : d.payments.length > 1
                    ? `Payment ${i + 1}`
                    : 'Payable on'}
              </span>
              <DateInput
                aria-label={`Payment ${i + 1} date of ${label}`}
                value={p.date}
                onChange={(e) => setPayment(i, { date: e.target.value })}
              />
              {d.isReturn && p.date && dueDates.length > 0 && (
                <span className="muted">
                  {dueDates.includes(p.date)
                    ? `Instalment ${dueDates.indexOf(p.date) + 1} of the policy`
                    : `Not a date of the policy (${dueDates.map((x) => formatDate(x)).join(', ')})`}
                </span>
              )}
              {d.payments.length > 1 && (
                <MoneyInput
                  aria-label={`Payment ${i + 1} amount of ${label}`}
                  value={p.amount ?? (result.instalments[i]?.amount || even[i])}
                  onChange={(v) => setPayment(i, { amount: v ?? null })}
                />
              )}
            </div>
          ))}
          {names && <p className="muted end-premium-note">Saved with the endorsement: {names}.</p>}
          {d.commission > 0 && !d.broker && (
            <p className="muted end-premium-note">
              The policy has no broker on the vessel page: the commission advice names none.
            </p>
          )}
        </>
      )}
    </div>
  )
}
