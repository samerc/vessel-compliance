import type { SurveyHistoryRow, SurveyWarranty, VesselDynamicPolicy } from '../../../shared/types'
import { recordStart } from '../../../shared/policyStatus'
import { formatDate } from '../utils/dateUtils'

type Section = 'documents' | 'surveys' | 'policies'

const DAY = 86400000
const dayOf = (s: string): number => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

const dateOf = (p: VesselDynamicPolicy, re: RegExp): string | null =>
  p.values?.find((v) => v.fieldType === 'date' && re.test(v.characteristicName || ''))?.valueDate ||
  null

/** The premium charged: of the policy it follows (after NCB / UPCC), else every premium of the
 *  record (H&M and increased value); with what its endorsements add or return */
const premiumOf = (p: VesselDynamicPolicy): number =>
  (Number(p.linkedPolicyPremium) ||
    (p.values || []).reduce(
      (n, v) =>
        v.fieldType === 'amount' && /premium/i.test(v.characteristicName || '')
          ? n + (Number(v.valueAmount) || 0)
          : n,
      0
    )) + (p.endorsements || []).reduce((n, e) => n + (e.effect?.premium || 0), 0)

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** The vessel at a glance, under its name: covers, documents, surveys. Each opens its tab */
export default function VesselSummary({
  policies,
  docs,
  lastSurvey,
  openDefects,
  warranties,
  onOpen
}: {
  policies: VesselDynamicPolicy[]
  docs: Record<'missing' | 'expired' | 'expiring', number>
  lastSurvey: SurveyHistoryRow | null
  openDefects: number
  warranties: SurveyWarranty[]
  onOpen: (section: Section) => void
}): React.JSX.Element {
  const today = new Date().setHours(0, 0, 0, 0)

  const covers = policies
    .filter((p) => p.status === 'active')
    .map((p) => {
      const start = recordStart(p)
      const end = dateOf(p, /end|expir/i)
      const left = end ? Math.round((dayOf(end) - today) / DAY) : null
      const later = !!start && dayOf(start) > today
      return {
        id: p.id,
        name: p.policyTypeName || 'Policy',
        premium: premiumOf(p),
        currency: p.currency,
        end,
        text: later
          ? `not active yet, starts ${formatDate(start)}`
          : end
            ? `${left! < 0 ? 'ended' : 'until'} ${formatDate(end)}`
            : 'no end date',
        inForce: !later && (left === null || left >= 0),
        ended: left !== null && left < 0,
        tone: later
          ? undefined
          : left !== null && left < 0
            ? 'var(--danger)'
            : left !== null && left <= 30
              ? 'var(--warning)'
              : undefined
      }
    })
    // An ended one says nothing when the cover is in force again
    .filter((c, _, all) => !c.ended || !all.some((o) => o.inForce && o.name === c.name))
    .sort((a, b) => String(a.end || '9').localeCompare(String(b.end || '9')))

  // The next deadline of the open survey warranties
  const due = warranties
    .filter((w) => w.status === 'pending' && w.deadlineType === 'days' && w.inceptionDate)
    .map((w) => {
      const d = new Date(dayOf(w.inceptionDate))
      d.setDate(d.getDate() + (w.deadlineDays || 0))
      return d.getTime()
    })
    .sort((a, b) => a - b)[0]

  const toGet = [
    docs.missing ? `${docs.missing} missing` : '',
    docs.expired ? `${docs.expired} expired` : '',
    docs.expiring ? `${docs.expiring} expiring` : ''
  ].filter(Boolean)

  return (
    <div className="vessel-summary">
      <button onClick={() => onOpen('policies')} title="Open Policies">
        <span className="field-label">Cover</span>
        {!covers.some((c) => c.inForce) && (
          <span style={{ color: 'var(--danger)' }}>No cover in force</span>
        )}
        {covers.map((c) => (
          <span key={c.id}>
            <b>{c.name}</b> <span style={c.tone ? { color: c.tone } : undefined}>{c.text}</span>
            {c.premium > 0 && (
              <span className="muted">
                , {c.currency} {c.premium.toLocaleString('en-US')}
              </span>
            )}
          </span>
        ))}
      </button>
      <button onClick={() => onOpen('documents')} title="Open Documents">
        <span className="field-label">Documents</span>
        <span
          style={{
            color:
              docs.missing || docs.expired
                ? 'var(--danger)'
                : docs.expiring
                  ? 'var(--warning)'
                  : 'var(--success)'
          }}
        >
          {toGet.join(', ') || 'All in order'}
        </span>
      </button>
      <button onClick={() => onOpen('surveys')} title="Open Surveys">
        <span className="field-label">Last survey</span>
        <span>{lastSurvey ? formatDate(lastSurvey.surveyDate) : 'None'}</span>
        {openDefects > 0 && (
          <span style={{ color: 'var(--warning)' }}>{plural(openDefects, 'open defect')}</span>
        )}
        {due !== undefined && (
          <span style={due < today ? { color: 'var(--danger)' } : undefined}>
            Warranty {due < today ? 'was due' : 'due'} {formatDate(new Date(due))}
          </span>
        )}
      </button>
    </div>
  )
}
