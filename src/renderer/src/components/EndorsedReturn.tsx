import { formatDate } from '../utils/dateUtils'
import { money, type EndorsedPremium } from '../utils/cancellationChoice'

/** The premium of the endorsements of a policy being cancelled: told, and returned when ticked */
export default function EndorsedReturn({
  list,
  part,
  on,
  currency,
  onChange
}: {
  list: EndorsedPremium[]
  /** Of the days not run; negative = to be charged */
  part: number
  on: boolean
  currency: string
  onChange: (on: boolean) => void
}): React.JSX.Element | null {
  if (!list.length) return null
  return (
    <div style={{ marginTop: '8px' }}>
      {list.map((e) => (
        <div key={e.number} style={{ color: 'var(--text-secondary)' }}>
          Endorsement No. {e.number}
          {e.subject && ` (${e.subject})`} from {formatDate(e.date)}: {currency}{' '}
          {money(Math.abs(e.amount))} {e.amount < 0 ? 'given back' : 'charged'}
        </div>
      ))}
      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {part < 0 ? 'Take off' : 'Return'} its part for the days not run too: {currency}{' '}
          {money(Math.abs(part))}
          {!on && <b> (not in the figures)</b>}
        </span>
      </label>
    </div>
  )
}
