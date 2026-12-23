import { premiumBeforeDiscount, yearlyFromDays } from '../../../shared/premium'
import { Field, MoneyInput } from './ui'

/**
 * Shown on a policy record whose period is shorter than a year: its premium is the pro-rata one,
 * and next year's renewal is quoted against the yearly premium entered here. The yearly amount is
 * offered, never filled in by itself: some records hold the yearly premium as their premium.
 */
export function AnnualPremiumField({
  days,
  charged,
  value,
  note,
  discounted,
  onChange
}: {
  days: number
  charged: number | null
  value: number | null | undefined
  /** Where the value comes from */
  note?: string
  /** With an NCB / UPCC the renewal takes the premium before the discount (the next field) */
  discounted: boolean
  onChange: (n: number | null) => void
}): React.JSX.Element {
  const yearly = charged ? yearlyFromDays(charged, days) : null
  return (
    <Field
      label="Annual premium"
      hint={
        <>
          {note ? `${note} · ` : ''}
          The policy runs {days} days
          {discounted ? '.' : ': the renewal takes this as the previous premium.'}
          {!value && yearly && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onChange(yearly)}
              title="The premium divided by the days of the policy, times 365"
            >
              Use {yearly.toLocaleString('en-US')}
            </button>
          )}
        </>
      }
    >
      <MoneyInput
        aria-label="Annual premium"
        value={value ?? undefined}
        onChange={(n) => onChange(n ?? null)}
      />
    </Field>
  )
}

/**
 * Shown on a policy record with an NCB or UPCC: the premium of the debit advice is the one after
 * the discount, the renewal starts from the one before it. A record that already holds the
 * premium before the discount leaves this empty.
 */
export function BeforeDiscountField({
  short,
  payable,
  ncb,
  upcc,
  value,
  note,
  onChange
}: {
  /** The policy is shorter than a year: the amounts are the yearly ones */
  short: boolean
  /** The (yearly) premium after the discount */
  payable: number | null
  ncb: number | null
  upcc: number | null
  value: number | null | undefined
  /** Where the value comes from; without it the hint says when to leave the field empty */
  note?: string
  onChange: (n: number | null) => void
}): React.JSX.Element {
  const worked = premiumBeforeDiscount(payable, ncb, upcc)
  const rates = [ncb ? `NCB ${ncb}%` : '', upcc ? `UPCC ${upcc}%` : ''].filter(Boolean).join(', ')
  const label = short ? 'Annual premium before discount' : 'Premium before discount'
  return (
    <Field
      label={label}
      hint={
        <>
          {note
            ? `${note} (${rates}). The renewal starts from it.`
            : `${rates}. The renewal starts from it. Leave it empty if the premium is already before the discount.`}
          {worked && value !== worked && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onChange(worked)}
              title="The premium with the discount added back"
            >
              Use {worked.toLocaleString('en-US')}
            </button>
          )}
        </>
      }
    >
      <MoneyInput
        aria-label={label}
        value={value ?? undefined}
        onChange={(n) => onChange(n ?? null)}
      />
    </Field>
  )
}
