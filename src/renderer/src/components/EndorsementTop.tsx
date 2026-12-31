import { useState } from 'react'
import { Eye, Pencil, Plus } from 'lucide-react'
import { byCompany, joinRoles, type CompanyRoles } from '../../../shared/assuredRoles'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import type { EndorsementHeading } from '../utils/issueEndorsement'
import { ok } from '../utils/ipc'
import AskButton from './AskButton'
import { DateInput, Field } from './ui'

/** A company of the policy without an address: typed here, it goes to the Directory */
function MissingAddress({
  company,
  onSaved
}: {
  company: CompanyRoles
  onSaved: () => Promise<void>
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()
  const [text, setText] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  if (!company.entityId)
    return <span className="field-hint">No address: the company is not in the Directory</span>
  if (!hasPermission('entities:addresses'))
    return (
      <span className="field-hint">
        No address in the Directory,{' '}
        <AskButton what={`add the address of ${company.name}`} permission="entities:addresses">
          ask for it to be added
        </AskButton>
      </span>
    )
  if (text === null)
    return (
      <span className="field-hint">
        No address{' '}
        <button type="button" className="btn-ghost btn-sm" onClick={() => setText('')}>
          <Plus size={13} /> Add address
        </button>
      </span>
    )
  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      ok(
        await window.api.addEntityAddress({
          entityId: company.entityId!,
          label: 'Main address',
          addressLine1: text.trim()
        })
      )
      showSuccess(`Address of ${company.name} saved in the Directory`)
      await onSaved()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The address was not saved')
      setSaving(false)
    }
  }
  return (
    <div className="end-address">
      <textarea
        rows={3}
        autoFocus
        aria-label={`Address of ${company.name}`}
        placeholder="As it is printed"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="end-top-actions">
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={saving || !text.trim()}
          title={!text.trim() ? 'Type the address first' : undefined}
          onClick={() => void save()}
        >
          {saving ? 'Saving...' : 'Save in the Directory'}
        </button>
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={saving}
          onClick={() => setText(null)}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

/**
 * The top of an endorsement's page: what the policy says, to read. It is changed on the policy;
 * "Print something different" changes this page only (user 2026-12-30).
 */
export default function EndorsementTop({
  label,
  heading: h,
  own,
  written,
  signed,
  onSet,
  onReset,
  onChangePolicy,
  onAddress,
  onSee
}: {
  label: string
  heading: EndorsementHeading
  /** This page prints something else than the policy */
  own: boolean
  /** An endorsement opened again: it shows what it was written with */
  written: boolean
  /** A signed policy of the app is not changed */
  signed: boolean
  onSet: (patch: Partial<EndorsementHeading>) => void
  onReset: () => void
  onChangePolicy: () => void
  onAddress: () => Promise<void>
  onSee?: () => void
}): React.JSX.Element {
  const [typing, setTyping] = useState(own)
  const { hasPermission } = useAuth()
  const companies = byCompany(h.insured)
  return (
    <details className="end-heading">
      <summary>
        Top of the page: {label}{' '}
        <span className="muted">
          M/V {h.vesselName},{' '}
          {[...new Set(companies.map((c) => c.name))].join(', ') || 'no insured'}
        </span>
      </summary>
      {typing ? (
        <>
          <p className="field-hint" role="note">
            What you change here is printed on this endorsement only. The policy stays as it is.
          </p>
          <div className="form-grid">
            <Field label="Cover">
              <input value={h.cover} onChange={(e) => onSet({ cover: e.target.value })} />
            </Field>
            <Field label="Vessel (before the change)">
              <input
                value={h.vesselName}
                style={{ textTransform: 'uppercase' }}
                onChange={(e) => onSet({ vesselName: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label="c/o">
              <input value={h.careOf} onChange={(e) => onSet({ careOf: e.target.value })} />
            </Field>
            <Field label="From">
              <DateInput value={h.from} onChange={(e) => onSet({ from: e.target.value })} />
            </Field>
            <Field label="Time">
              <input value={h.fromTime} onChange={(e) => onSet({ fromTime: e.target.value })} />
            </Field>
            <Field label="To">
              <DateInput value={h.to} onChange={(e) => onSet({ to: e.target.value })} />
            </Field>
            <Field label="Time">
              <input value={h.toTime} onChange={(e) => onSet({ toTime: e.target.value })} />
            </Field>
          </div>
          {companies.map((c, i) => (
            <Field key={i} label={`${c.name} (${joinRoles(c.roles)})`}>
              <textarea
                rows={2}
                value={c.address}
                placeholder="No address"
                onChange={(e) =>
                  onSet({
                    insured: h.insured.map((x) =>
                      x.name === c.name && x.address === c.address && c.roles.includes(x.role)
                        ? { ...x, address: e.target.value }
                        : x
                    )
                  })
                }
              />
            </Field>
          ))}
        </>
      ) : (
        <dl className="end-top">
          <dt>Cover</dt>
          <dd>{h.cover}</dd>
          <dt>Vessel</dt>
          <dd>M/V {h.vesselName}</dd>
          <dt>Period</dt>
          <dd>
            {h.from ? `${formatDate(h.from)}, ${h.fromTime}` : 'no start date'} to{' '}
            {h.to ? `${formatDate(h.to)}, ${h.toTime}` : 'no end date'}
          </dd>
          <dt>c/o</dt>
          <dd>{h.careOf || 'None'}</dd>
          <dt>Insured</dt>
          <dd>
            {!companies.length && 'None'}
            {companies.map((c, i) => (
              <div key={i} className="end-top-company">
                <strong>{c.name}</strong> <span className="muted">{joinRoles(c.roles)}</span>
                {c.address ? (
                  <div className="end-top-address">{c.address}</div>
                ) : (
                  <div>
                    <MissingAddress company={c} onSaved={onAddress} />
                  </div>
                )}
              </div>
            ))}
          </dd>
        </dl>
      )}
      <label className="end-check">
        <input
          type="checkbox"
          checked={!!h.withAdvice}
          onChange={(e) => onSet({ withAdvice: e.target.checked })}
        />
        <span>
          &quot;And the relative Debit Advice&quot;{' '}
          <span className="field-hint">
            ticked by itself when the name, the insured or the premium changes
          </span>
        </span>
      </label>
      {companies.some((c) => c.roles.length > 1) && (
        <label className="end-check">
          <input
            type="checkbox"
            checked={!!h.mergeRoles}
            onChange={(e) => onSet({ mergeRoles: e.target.checked })}
          />
          <span>Print a company with several roles once, with its roles together</span>
        </label>
      )}
      <div className="end-top-actions">
        {!typing &&
          (signed ? (
            <span className="field-hint">
              The policy is signed: what changes in it is written in the endorsement.
            </span>
          ) : (
            hasPermission('policies:manage') && (
              <button type="button" className="btn-secondary btn-sm" onClick={onChangePolicy}>
                <Pencil size={13} /> Change on the policy
              </button>
            )
          ))}
        {typing ? (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              onReset()
              setTyping(false)
            }}
          >
            {written ? 'Print as it was written' : 'Print as on the policy'}
          </button>
        ) : (
          <button type="button" className="btn-ghost btn-sm" onClick={() => setTyping(true)}>
            Print something different
          </button>
        )}
        {onSee && (
          <button type="button" className="btn-ghost btn-sm" onClick={onSee}>
            <Eye size={14} /> See this page
          </button>
        )}
      </div>
    </details>
  )
}
