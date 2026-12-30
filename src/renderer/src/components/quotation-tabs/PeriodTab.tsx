import { useState, useEffect } from 'react'
import { Quotation, QuotationVessel } from '../../../../shared/types'
import { resolveRenewalStart } from '../../utils/policyUtils'
import { fmtNiceDate } from './sharedUtils'
import { Field } from '../ui'

export default function PeriodTab({
  quotation,
  updateField,
  setQ
}: {
  quotation: Quotation
  updateField: (f: string, v: unknown) => void
  setQ: (fn: (p: Quotation) => Quotation) => void
}): React.JSX.Element {
  const [suggestion, setSuggestion] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const buildSuggestion = async (): Promise<void> => {
      setLoading(true)
      try {
        const qv: QuotationVessel[] = await window.api.getQuotationVessels(quotation.id)
        const withVessel = qv.filter((v) => v.vesselId)
        if (withVessel.length === 0) {
          setSuggestion('12 months from date to be advised')
          return
        }
        const dates: { label: string; date: string }[] = []
        for (const v of withVessel) {
          const policies = await window.api.getVesselDynamicPolicies(v.vesselId!)
          // The end of the policy it renews; a new cover follows the vessel's other policy
          const start = resolveRenewalStart(
            Array.isArray(policies) ? policies : [],
            quotation.quotationTypeId,
            quotation.renewedFromPolicyNumber
          )
          if (start) dates.push({ label: v.vesselLabel, date: start })
        }
        if (dates.length === 0) {
          setSuggestion('12 months from date to be advised')
        } else {
          const unique = [...new Set(dates.map((d) => d.date))]
          if (unique.length === 1) {
            setSuggestion(`12 months from ${fmtNiceDate(unique[0])}`)
          } else {
            setSuggestion(
              dates.map((d) => `${d.label}: 12 months from ${fmtNiceDate(d.date)}`).join('\n')
            )
          }
        }
      } finally {
        setLoading(false)
      }
    }
    void buildSuggestion()
  }, [quotation.id, quotation.quotationTypeId, quotation.renewedFromPolicyNumber])

  const useSuggestion = (): void => {
    setQ((p) => ({ ...p, periodText: suggestion }))
    updateField('periodText', suggestion)
  }

  return (
    <div>
      <h3 style={{ fontSize: '1rem', marginBottom: '14px' }}>Period of Insurance</h3>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 14px' }}>
        Set the policy inception and expiry dates for this quotation.
      </p>
      {(suggestion || loading) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 14px',
            borderRadius: '8px',
            background: 'rgba(var(--accent-primary-rgb), 0.07)',
            border: '1px solid rgba(var(--accent-primary-rgb), 0.2)',
            marginBottom: '16px',
            maxWidth: '640px'
          }}
        >
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontSize: '0.72rem',
                color: 'var(--accent-primary)',
                fontWeight: 600,
                marginBottom: '3px'
              }}
            >
              From the policies of the vessel
            </div>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>
              {loading ? 'Loading…' : suggestion}
            </div>
          </div>
          {!loading && (
            <button
              onClick={useSuggestion}
              className="btn-secondary"
              style={{ fontSize: '0.78rem', padding: '5px 12px', flexShrink: 0 }}
            >
              Use this
            </button>
          )}
        </div>
      )}
      <div className="form-grid" style={{ maxWidth: '640px', gridTemplateColumns: '1fr' }}>
        <Field label="Period description">
          <textarea
            value={quotation.periodText || ''}
            onChange={(e) => setQ((p) => ({ ...p, periodText: e.target.value }))}
            onBlur={(e) => updateField('periodText', e.target.value)}
            placeholder='e.g. "12 months from 1st January 2025 to 31st December 2025 both days inclusive"'
            style={{ minHeight: '80px', resize: 'vertical' }}
          />
        </Field>
      </div>
    </div>
  )
}
