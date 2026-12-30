import { useEffect, useEffectEvent, useState } from 'react'
import { CheckCircle2, FileText, GitCompare } from 'lucide-react'
import { ok } from '../utils/ipc'
import {
  compareAll,
  compareVessel,
  countOf,
  loadComparisonBase,
  type ComparisonBase,
  type PolicyDifference,
  type VesselComparison
} from '../utils/quotationVsPolicy'
import { Badge, EmptyState, Field, FileDrop, Modal, Spinner } from './ui'

const messageOf = (e: unknown): string =>
  (e instanceof Error && e.message) || 'The quotation could not be compared'

const GROUPS: [PolicyDifference['group'], string][] = [
  ['money', 'Premium and amounts'],
  ['insured', 'Insured'],
  ['period', 'Period'],
  ['vessel', 'Vessel'],
  ['cover', 'Terms of the cover']
]

const KINDS: Record<
  PolicyDifference['kind'],
  { label: string; tone: 'warning' | 'danger' | 'info' | 'neutral' }
> = {
  changed: { label: 'Changed', tone: 'warning' },
  policy: { label: 'Only on the policy', tone: 'danger' },
  quotation: { label: 'New in the quotation', tone: 'info' },
  wording: { label: 'Worded differently', tone: 'neutral' },
  note: { label: 'Look', tone: 'neutral' }
}
const ORDER: PolicyDifference['kind'][] = ['changed', 'policy', 'quotation', 'wording', 'note']

/** A quotation beside the policy its vessel has now: what changes. Only tells, never blocks */
export default function QuotationVsPolicy({
  quotationId,
  vesselId,
  onClose
}: {
  quotationId: string
  /** The vessel to open on */
  vesselId?: string
  onClose: () => void
}): React.JSX.Element {
  const [base, setBase] = useState<ComparisonBase | null>(null)
  const [shown, setShown] = useState<VesselComparison | null>(null)
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState('')

  const work = async (run: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setFailed('')
    try {
      await run()
    } catch (e) {
      setFailed(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const load = (
    vessel: string | undefined,
    alternativeId?: string | null,
    policyId?: string | null
  ): Promise<void> =>
    work(async () => {
      const b = await loadComparisonBase(quotationId, alternativeId)
      setBase(b)
      const v =
        b.vessels.find((x) => x.vesselId && x.vesselId === vessel) ||
        b.vessels.find((x) => x.vesselId)
      setShown(v ? await compareVessel(b, v, { policyId }) : null)
    })
  const first = useEffectEvent(() => void load(vesselId))
  useEffect(() => {
    const t = setTimeout(() => first())
    return () => clearTimeout(t)
  }, [])

  const vessel = base?.vessels.find((v) => v.vesselId === shown?.vesselId)
  const show = (id: string, policyId?: string): Promise<void> =>
    work(async () => {
      const v = base?.vessels.find((x) => x.vesselId === id)
      if (base && v) setShown(await compareVessel(base, v, { policyId }))
    })
  const readFile = (f: File): Promise<void> =>
    work(async () => {
      if (!base || !vessel || !shown) return
      const body = ok(await window.api.wordPolicyText(new Uint8Array(await f.arrayBuffer())))
      setShown(
        await compareVessel(base, vessel, {
          policyId: shown.policyId,
          chosen: { name: f.name, body }
        })
      )
    })

  const listed = base?.vessels.filter((v) => v.vesselId) || []
  const count = shown ? countOf(shown) : 0

  return (
    <Modal
      title="Compare with the active policy"
      icon={<GitCompare size={18} />}
      width={980}
      onClose={onClose}
      footer={
        <button className="btn-primary" onClick={onClose}>
          Close
        </button>
      }
    >
      {failed && (
        <div role="alert" style={{ marginBottom: 14 }}>
          <p style={{ color: 'var(--danger)', margin: '0 0 8px' }}>{failed}</p>
          <button
            className="btn-secondary"
            onClick={() => void load(shown?.vesselId || vesselId, base?.alternativeId)}
          >
            Try again
          </button>
        </div>
      )}
      {busy && !shown && <Spinner />}
      {!busy && !failed && base && listed.length === 0 && (
        <EmptyState
          icon={<FileText size={28} />}
          title="No vessel to compare"
          text="The vessel of this quotation is typed by hand. Choose it from the vessel list to compare it with its policy."
        />
      )}
      {listed.length > 1 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {listed.map((v) => (
            <button
              key={v.id}
              className={v.vesselId === shown?.vesselId ? 'chip active' : 'chip'}
              aria-pressed={v.vesselId === shown?.vesselId}
              disabled={busy}
              onClick={() => void show(v.vesselId!)}
            >
              {v.name || v.vesselLabel}
            </button>
          ))}
        </div>
      )}
      {shown && base && (
        <div style={{ opacity: busy ? 0.55 : 1 }} aria-busy={busy}>
          {(shown.policies.length > 0 || base.alternatives.length > 1) && (
            <div className="form-grid cols-2" style={{ marginBottom: 14 }}>
              {shown.policies.length > 0 && (
                <Field label={`Policy of ${shown.vesselName}`}>
                  <select
                    value={shown.policyId || ''}
                    disabled={busy || shown.policies.length < 2}
                    title={shown.policies.length < 2 ? 'The only one of this type' : undefined}
                    onChange={(e) => void show(shown.vesselId, e.target.value)}
                  >
                    {shown.policies.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {base.alternatives.length > 1 && (
                <Field label="Alternative of the quotation">
                  <select
                    value={base.alternativeId || ''}
                    disabled={busy}
                    onChange={(e) => void load(shown.vesselId, e.target.value, shown.policyId)}
                  >
                    {base.alternatives.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
          )}
          {!shown.policyId ? (
            <EmptyState
              icon={<FileText size={28} />}
              title="No earlier policy of this type"
              text={`${shown.vesselName} has no policy of this type in the app to compare with.`}
            />
          ) : (
            <Comparison shown={shown} count={count} busy={busy} onFile={readFile} />
          )}
        </div>
      )}
    </Modal>
  )
}

function Comparison({
  shown,
  count,
  busy,
  onFile
}: {
  shown: VesselComparison
  count: number
  busy: boolean
  onFile: (f: File) => Promise<void>
}): React.JSX.Element {
  return (
    <>
      {shown.source ? (
        <p className="muted" style={{ margin: '0 0 8px' }}>
          Read from the policy {shown.source.kind === 'app' ? shown.source.name : ''}
          {shown.source.kind !== 'app' && <strong>{shown.source.name}</strong>} and the
          vessel&apos;s record
        </p>
      ) : (
        <div className="policy-compare-unread" role="note">
          <div>
            <strong>The wordings were not compared</strong>, only the vessel&apos;s record.{' '}
            {shown.notRead}.
          </div>
          <FileDrop
            variant="chip"
            accept=".doc,.docx"
            title="Choose the Word file"
            busy={busy}
            onFiles={([f]) => void onFile(f)}
          />
        </div>
      )}
      {shown.endorsements.length > 0 && (
        <p className="muted" style={{ margin: '0 0 8px' }}>
          Endorsements on this policy: {shown.endorsements.join(', ')}. What they changed is not in
          the policy&apos;s own text.
        </p>
      )}
      <div className="word-check-sum" role="status">
        {count === 0 ? (
          <>
            <CheckCircle2 size={18} className="word-check-good" />
            <strong>
              {shown.source ? 'The same as the policy' : "The same as the vessel's record"}
            </strong>
          </>
        ) : (
          <strong>{count === 1 ? '1 difference' : `${count} differences`}</strong>
        )}
      </div>
      {GROUPS.map(([group, title]) => {
        const own = shown.differences
          .filter((d) => d.group === group)
          .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
        if (own.length === 0) return null
        return (
          <section key={group} style={{ marginBottom: 18 }}>
            <h4 className="form-section-title">{title}</h4>
            {own.map((d, i) => (
              <div key={i} className="word-check-line">
                <div className="word-check-head">
                  <Badge tone={KINDS[d.kind].tone}>{KINDS[d.kind].label}</Badge>
                  <strong>{d.label}</strong>
                  {d.kind === 'note' && <span className="muted">{d.policy}</span>}
                </div>
                {d.kind !== 'note' && (
                  <dl>
                    <div>
                      <dt>Policy</dt>
                      <dd>{d.policy || 'Not there'}</dd>
                    </div>
                    <div>
                      <dt>Quotation</dt>
                      <dd>{d.quotation || 'Not there'}</dd>
                    </div>
                  </dl>
                )}
              </div>
            ))}
          </section>
        )
      })}
      {shown.same.length > 0 && (
        <details className="word-check-same">
          <summary>{shown.same.length} the same</summary>
          <ul>
            {shown.same.map((l, i) => (
              <li key={i}>
                <span className="muted">{l.label}</span> {l.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

/** Before a renewal is approved: how much differs from the policies it renews. Says nothing when
 *  nothing does */
export function PolicyDifferencesNote({
  quotationId
}: {
  quotationId: string
}): React.JSX.Element | null {
  const [state, setState] = useState<VesselComparison[] | 'loading' | 'failed'>('loading')
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    loadComparisonBase(quotationId)
      .then(compareAll)
      .then((r) => alive && setState(r))
      .catch(() => alive && setState('failed'))
    return () => {
      alive = false
    }
  }, [quotationId])

  if (state === 'loading') return <p className="muted">Comparing with the active policy...</p>
  const dialog = open !== null && (
    <QuotationVsPolicy
      quotationId={quotationId}
      vesselId={open || undefined}
      onClose={() => setOpen(null)}
    />
  )
  if (state === 'failed')
    return (
      <p>
        The comparison with the active policy could not be made.{' '}
        <button className="link-btn" onClick={() => setOpen('')}>
          Try again
        </button>
        {dialog}
      </p>
    )
  const told = state.filter((c) => c.policyId && (countOf(c) > 0 || !c.source))
  if (told.length === 0) return null
  return (
    <section className="quotation-changes" aria-label="Compared with the active policy">
      <h4>Compared with the active policy</h4>
      <ul>
        {told.map((c) => (
          <li key={c.vesselId}>
            {state.length > 1 && `${c.vesselName}, `}
            {c.number}:{' '}
            {countOf(c) === 0
              ? 'no difference'
              : countOf(c) === 1
                ? '1 difference'
                : `${countOf(c)} differences`}
            {!c.source && ' (its wordings were not read)'}.{' '}
            <button className="link-btn" onClick={() => setOpen(c.vesselId)}>
              See what differs
            </button>
          </li>
        ))}
      </ul>
      {dialog}
    </section>
  )
}
