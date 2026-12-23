import { yearlyFromDays } from '../../../shared/premium'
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
  onChange
}: {
  days: number
  charged: number | null
  value: number | null | undefined
  /** Where the value comes from */
  note?: string
  onChange: (n: number | null) => void
}): React.JSX.Element {
  const yearly = charged ? yearlyFromDays(charged, days) : null
  return (
    <Field
      label="Annual premium"
      hint={
        <>
          {note ? `${note} · ` : ''}
          The policy runs {days} days: the renewal takes this as the previous premium.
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
