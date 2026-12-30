import {
  INSURED_VALUES,
  moneyText,
  type EndorsementEffect,
  type InsuredValueKey
} from '../../../shared/endorsementPage'
import { round2 } from '../../../shared/premium'
import { formatDate } from '../utils/dateUtils'
import { formatAmount } from '../utils/policyAmounts'

const latest = (
  effects: EndorsementEffect[],
  key: InsuredValueKey
): EndorsementEffect | undefined =>
  effects.filter((e) => e.values[key]).sort((a, b) => b.number - a.number)[0]

/** What the endorsements issued since made of a policy's premium and insured values. The policy's
 *  own figures stay as they were signed (user 2026-12-29) */
export default function EndorsedFigures({
  effects,
  premium,
  labelStyle,
  valueStyle
}: {
  effects: EndorsementEffect[]
  /** The policy's own, null = not shown with the total */
  premium: { amount: number; currency: string } | null
  labelStyle: React.CSSProperties
  valueStyle: React.CSSProperties
}): React.JSX.Element | null {
  const paid = effects.filter(
    (e) => e.premium && (!premium || e.currency === (premium.currency || 'USD'))
  )
  const values = INSURED_VALUES.flatMap((v) => {
    const e = latest(effects, v.key)
    return e ? [{ ...v, e }] : []
  })
  if (!paid.length && !values.length) return null
  const change = round2(paid.reduce((t, e) => t + e.premium, 0))
  return (
    <>
      {values.map(({ key, label, e }) => (
        <div key={key}>
          <div style={labelStyle}>
            {label} since endorsement {e.number}
          </div>
          <div style={valueStyle}>
            {moneyText(e.values[key] || 0, e.currency)}{' '}
            <span className="muted">from {formatDate(e.date)}</span>
          </div>
        </div>
      ))}
      {paid.length > 0 && (
        <div>
          <div style={labelStyle}>
            {premium ? 'Premium with endorsements' : 'Premium of the endorsements'}
          </div>
          <div style={valueStyle}>
            {formatAmount(round2((premium?.amount || 0) + change), paid[0].currency)}{' '}
            <span className="muted">
              (
              {paid
                .map(
                  (e) =>
                    `No. ${e.number}: ${e.premium > 0 ? '+' : '-'}${Math.abs(e.premium).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
                )
                .join(', ')}
              )
            </span>
          </div>
        </div>
      )}
    </>
  )
}
