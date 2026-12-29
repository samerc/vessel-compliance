import type { VesselDynamicPolicy } from '../../../shared/types'
import { clientOf, policyLabel } from '../../../shared/waitingPolicies'

/** In a cancel window, when the reason is about the vessel: its other policies stay active, with
 *  a reminder for those ticked */
export default function OtherPolicies({
  policies,
  off,
  onChange
}: {
  policies: VesselDynamicPolicy[]
  /** Records without a reminder */
  off: string[]
  onChange: (off: string[]) => void
}): React.JSX.Element | null {
  if (!policies.length) return null
  return (
    <div style={{ fontSize: '0.84rem' }}>
      <div style={{ fontWeight: 600 }}>Other active policies of the vessel</div>
      <p className="muted" style={{ margin: '2px 0 6px' }}>
        They stay active. Tick those to be reminded of until their own broker or client cancels.
      </p>
      {policies.map((p) => (
        <label key={p.id} className="end-check" style={{ padding: '2px 0' }}>
          <input
            type="checkbox"
            checked={!off.includes(p.id)}
            onChange={(e) =>
              onChange(e.target.checked ? off.filter((x) => x !== p.id) : [...off, p.id])
            }
          />
          <span>
            {policyLabel(p)}
            {clientOf(p) && <span className="muted"> · {clientOf(p)}</span>}
          </span>
        </label>
      ))}
    </div>
  )
}
