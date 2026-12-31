import { TriangleAlert } from 'lucide-react'
import type {
  Entity,
  PolicyType,
  PolicyTypeCharacteristic,
  PolicyTypeCondition
} from '../../../shared/types'
import {
  beforeDiscountOf,
  periodOfRecord,
  shortPeriodOf,
  shownValue
} from '../utils/scanPolicyForm'
import type { FormValue, FromWhere, PolicyEdits, PolicySuggestions } from '../utils/scanPolicyForm'
import { AnnualPremiumField, BeforeDiscountField } from './AnnualPremiumField'
import CustomerPicker from './CustomerPicker'
import { DateInput, Field, MoneyInput } from './ui'

// The record of a policy that the scan adds to the vessel: filled from the pages, the rest
// suggested from the last policy, whose values stand under each field.

function Hint({
  from,
  last,
  edited
}: {
  from: FromWhere | null
  last: string
  edited: boolean
}): React.JSX.Element | null {
  if (!edited && from === 'last')
    return <span className="scan-from-last">From the last policy: check it</span>
  const parts = [
    !edited && from === 'scan' ? 'Read from the scan' : '',
    last ? `Last: ${last}` : ''
  ]
  const text = parts.filter(Boolean).join(' · ')
  return text ? <>{text}</> : null
}

export default function ScanPolicyForm({
  types,
  typeId,
  number,
  unsure,
  onType,
  onNumber,
  suggestions: s,
  edits,
  onEdit,
  characteristics,
  conditions,
  entities,
  onEntity
}: {
  types: PolicyType[]
  typeId: string
  number: string
  /** The number was read once only */
  unsure: boolean
  onType: (id: string) => void
  onNumber: (n: string) => void
  /** null = no cover chosen yet */
  suggestions: PolicySuggestions | null
  edits: PolicyEdits
  onEdit: (patch: Partial<PolicyEdits>) => void
  characteristics: PolicyTypeCharacteristic[]
  conditions: PolicyTypeCondition[]
  entities: Entity[]
  /** Added to the Directory, or made a broker, from here */
  onEntity: (e: Entity) => void
}): React.JSX.Element {
  const setValue = (id: string, v: FormValue): void =>
    onEdit({ values: { ...edits.values, [id]: v } })
  const fields = s ? characteristics.filter((c) => c.id in s.fields) : []
  const short = s ? shortPeriodOf(s, edits, characteristics) : null
  const before = s ? beforeDiscountOf(s, edits, characteristics) : null
  const conds = conditions.filter((c) => c.policyTypeId === typeId)
  const customerId = edits.customerId ?? String(s?.customerId.value || '')
  const customerType = edits.customerType || s?.customerType || ''

  return (
    <div className="scan-policy-form">
      {s?.last && (
        <p className="muted" style={{ margin: '0 0 10px', fontSize: '0.82rem' }}>
          Last policy: {s.last.policyNumber} ({periodOfRecord(s.last)})
          {!!s.last.annualPremium &&
            ` · Annual premium ${Number(s.last.annualPremium).toLocaleString('en-US')}`}
          {!!s.last.premiumBeforeDiscount &&
            ` · Before discount ${s.last.premiumBeforeDiscount.toLocaleString('en-US')}`}
          {s.last.notes?.trim() && ` · Notes: ${s.last.notes.trim()}`}
        </p>
      )}
      <div className="form-grid">
        <Field label="Policy type" required>
          <select aria-label="Policy type" value={typeId} onChange={(e) => onType(e.target.value)}>
            <option value="">Choose...</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Policy number"
          required
          hint={
            number && unsure ? (
              <span className="scan-from-last">Read only once: check it</span>
            ) : undefined
          }
        >
          <input
            type="text"
            aria-label="Policy number"
            value={number}
            onChange={(e) => onNumber(e.target.value.toUpperCase())}
          />
        </Field>
        {s &&
          fields.map((c) => {
            const v = shownValue(s, edits, c.id)
            return (
              <Field
                key={c.id}
                label={c.name}
                required={c.isRequired}
                hint={
                  <Hint
                    from={s.fields[c.id].from}
                    last={s.lastText[c.id]}
                    edited={c.id in edits.values}
                  />
                }
              >
                {c.fieldType === 'date' ? (
                  <DateInput
                    aria-label={c.name}
                    value={String(v || '')}
                    onChange={(e) => setValue(c.id, e.target.value)}
                  />
                ) : c.fieldType === 'amount' ? (
                  <MoneyInput
                    aria-label={c.name}
                    value={typeof v === 'number' ? v : undefined}
                    onChange={(n) => setValue(c.id, n ?? null)}
                  />
                ) : c.fieldType === 'boolean' ? (
                  <label className="scan-mail-tick">
                    <input
                      type="checkbox"
                      checked={!!v}
                      onChange={(e) => setValue(c.id, e.target.checked)}
                    />
                    Yes
                  </label>
                ) : c.fieldType === 'select' ? (
                  <select
                    aria-label={c.name}
                    value={String(v || '')}
                    onChange={(e) => setValue(c.id, e.target.value)}
                  >
                    <option value="">Select...</option>
                    {(c.selectOptions || []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    aria-label={c.name}
                    value={String(v || '')}
                    onChange={(e) => setValue(c.id, e.target.value)}
                  />
                )}
              </Field>
            )
          })}
        {s && !!short?.days && (
          <AnnualPremiumField
            days={short.days}
            charged={short.charged}
            value={short.annual}
            discounted={!!(before?.ncb || before?.upcc)}
            note={
              edits.annualPremium === undefined && s.annualPremium
                ? 'Read from the scan'
                : undefined
            }
            onChange={(n) => onEdit({ annualPremium: n })}
          />
        )}
        {short && before && !!(before.ncb || before.upcc) && (
          <BeforeDiscountField
            short={short.days > 0}
            payable={short.days ? short.annual : short.charged}
            ncb={before.ncb}
            upcc={before.upcc}
            value={before.value}
            note={
              edits.premiumBeforeDiscount === undefined && before.worked ? 'Worked out' : undefined
            }
            onChange={(n) => onEdit({ premiumBeforeDiscount: n })}
          />
        )}
        {s && (
          <Field
            label="Currency"
            hint={
              <Hint
                from={s.currency.from}
                last={s.last?.currency || ''}
                edited={edits.currency !== undefined}
              />
            }
          >
            <select
              aria-label="Currency"
              value={edits.currency ?? String(s.currency.value)}
              onChange={(e) => onEdit({ currency: e.target.value })}
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </Field>
        )}
        {s && conds.length > 0 && (
          <Field
            label="Condition"
            hint={
              <Hint
                from={s.conditionId.from}
                last={s.last?.conditionName || ''}
                edited={edits.conditionId !== undefined}
              />
            }
          >
            <select
              aria-label="Condition"
              value={edits.conditionId ?? String(s.conditionId.value || '')}
              onChange={(e) => onEdit({ conditionId: e.target.value })}
            >
              <option value="">None</option>
              {conds.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {s && (
          <Field
            label="Customer / broker"
            span={2}
            hint={
              <>
                <Hint
                  from={s.customerId.from}
                  last={s.lastCustomer}
                  edited={edits.customerId !== undefined}
                />
                {s.unknownCustomer && ` · The scan names "${s.unknownCustomer}"`}
              </>
            }
          >
            <CustomerPicker
              entities={entities}
              value={{ id: customerId, name: '', type: customerType }}
              onChange={(c) => onEdit({ customerId: c.id, customerType: c.type || undefined })}
              onEntity={onEntity}
            />
          </Field>
        )}
        {s && (
          <Field label="Notes" span="all">
            <textarea
              aria-label="Notes"
              rows={2}
              style={{ resize: 'vertical' }}
              value={edits.notes ?? ''}
              onChange={(e) => onEdit({ notes: e.target.value })}
            />
          </Field>
        )}
      </div>
      {s?.totalPremium && (
        <p className="scan-differs" style={{ marginTop: 8 }}>
          <TriangleAlert size={14} /> The scan&apos;s premium is{' '}
          {s.totalPremium.toLocaleString('en-US')} and the policy has an increased value: enter the
          H&amp;M and the IV premium.
        </p>
      )}
    </div>
  )
}
