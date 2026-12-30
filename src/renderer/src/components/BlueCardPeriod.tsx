import { formatDate } from '../utils/dateUtils'

/** Quick lengths for a blue card shorter than its policy (custom = type the dates) */
const LENGTHS = [1, 3, 6] as const

/** `iso` (YYYY-MM-DD) plus `months`; a day past the target month's end becomes its last day
 *  (31 Jan + 1 month = 28/29 Feb) */
function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return ''
  const target = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate()
  target.setUTCDate(Math.min(d, lastDay))
  return target.toISOString().slice(0, 10)
}

/** Problem with a blue card period, or '' (dates are YYYY-MM-DD, so they compare as text) */
function blueCardPeriodProblem(
  inception: string,
  expiry: string,
  policyInception?: string | null,
  policyExpiry?: string | null
): { error: boolean; text: string } | null {
  if (!inception || !expiry) return null
  if (expiry <= inception) return { error: true, text: 'The expiry must be after the inception.' }
  const pi = policyInception?.slice(0, 10)
  const pe = policyExpiry?.slice(0, 10)
  if ((pi && inception < pi) || (pe && expiry > pe))
    return {
      error: false,
      text: `Outside the policy period (${formatDate(pi) || '?'} to ${formatDate(pe) || '?'}).`
    }
  return null
}

/**
 * Chips above a blue card's date inputs: the policy period, or 1 / 3 / 6 months from the
 * card's inception (never past the policy expiry). Typing other dates = a custom period.
 */
export default function BlueCardPeriod({
  inception,
  expiry,
  policyInception,
  policyExpiry,
  onChange
}: {
  inception: string
  expiry: string
  policyInception?: string | null
  policyExpiry?: string | null
  onChange: (inception: string, expiry: string) => void
}): React.JSX.Element {
  const pi = policyInception?.slice(0, 10) || ''
  const pe = policyExpiry?.slice(0, 10) || ''
  const from = inception || pi
  const lengthEnd = (n: number): string => {
    const end = addMonthsISO(from, n)
    return pe && end > pe ? pe : end
  }
  const isPolicy = !!pi && inception === pi && expiry === pe
  const activeLength = isPolicy
    ? null
    : LENGTHS.find((n) => from && expiry && expiry === lengthEnd(n) && expiry !== pe)
  const custom = !isPolicy && !activeLength && !!inception && !!expiry
  const problem = blueCardPeriodProblem(inception, expiry, pi, pe)

  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          className={`chip${isPolicy ? ' active' : ''}`}
          disabled={!pi || !pe}
          title={!pi || !pe ? 'The policy has no start or end date' : undefined}
          onClick={() => onChange(pi, pe)}
        >
          Policy period
        </button>
        {LENGTHS.map((n) => (
          <button
            key={n}
            type="button"
            className={`chip${activeLength === n ? ' active' : ''}`}
            disabled={!from}
            title={!from ? 'Enter the start date first' : undefined}
            onClick={() => onChange(from, lengthEnd(n))}
          >
            {n === 1 ? '1 month' : `${n} months`}
          </button>
        ))}
        <span
          className={`chip${custom ? ' active' : ''}`}
          style={{ cursor: 'default' }}
          title="Type any inception and expiry below"
        >
          Custom dates
        </span>
      </div>
      {problem && (
        <div
          style={{
            fontSize: '0.75rem',
            marginTop: '6px',
            color: problem.error ? 'var(--danger)' : 'var(--warning)'
          }}
        >
          {problem.text}
        </div>
      )}
    </div>
  )
}
