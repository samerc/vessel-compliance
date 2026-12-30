import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, CheckCircle2, Edit3, Eye, Loader2, RefreshCw } from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type {
  PolicyDocAddress,
  PolicyDocInstalment,
  PolicyDocument,
  PolicyReview,
  QuotationChange
} from '../../../shared/types'
import { twoAreaLists } from '../../../shared/wordPolicy'
import { formatDate } from '../utils/dateUtils'
import { compareWithQuotation, type PolicyDifference } from '../utils/policyQuotationSync'
import { useToast } from '../contexts/ToastContext'
import { PageViewer, PdfPage } from './PdfPages'
import { ChangesBySection } from './QuotationChanges'
import { SegmentedControl, Spinner } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

type DocKind = 'policy' | 'da' | 'ca'

export interface PolicyCheck {
  text: string
  level: 'problem' | 'info'
  action?: { label: string; run: () => void }
  /** That it is not reviewed: the Review tab says so itself */
  review?: boolean
}

/** The documents already made for the policy as it is now (its token), so coming back to the tab
 *  or going from one document to the other does not wait for Word again */
let made: { key: string; docs: Partial<Record<DocKind, Uint8Array>> } = { key: '', docs: {} }

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

function Section({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section style={{ marginBottom: '18px' }}>
      <h4 className="form-section-title">{title}</h4>
      {children}
    </section>
  )
}

/**
 * The policy read again before it is printed: the document as it prints beside what differs from
 * the quotation and what is missing. The reviewer may be who prepared it (user 2026-12-29).
 */
export default function PolicyReviewTab({
  policy,
  instalments,
  addresses,
  review,
  checks,
  canReview,
  hasCommission,
  onEdit,
  onReviewed
}: {
  policy: PolicyDocument
  instalments: PolicyDocInstalment[]
  addresses: PolicyDocAddress[]
  review: PolicyReview | null
  checks: PolicyCheck[]
  canReview: boolean
  hasCommission: boolean
  onEdit?: () => void
  onReviewed: () => Promise<void>
}): React.JSX.Element {
  const { showSuccess, showError } = useToast()
  const [differences, setDifferences] = useState<PolicyDifference[] | null | 'failed'>(null)
  const [kind, setKind] = useState<DocKind>('policy')
  const [doc, setDoc] = useState<{ pdf: PDFDocumentProxy; token: string; kind: DocKind } | null>(
    null
  )
  const [making, setMaking] = useState(false)
  const [makeError, setMakeError] = useState('')
  const [page, setPage] = useState<number | null>(null)
  const [read, setRead] = useState(false)
  /** A war policy that names two lists of areas, as its pages print */
  const [lists, setLists] = useState('')
  const [saving, setSaving] = useState(false)
  const alive = useRef(true)
  const paper = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(560)
  const signed = !!policy.signedAt
  const token = review?.token || ''

  useEffect(() => {
    alive.current = true
    const el = paper.current
    const seen =
      el && new ResizeObserver(() => setWidth(Math.min(760, Math.floor(el.clientWidth) - 2)))
    if (el && seen) seen.observe(el)
    return () => {
      alive.current = false
      seen?.disconnect()
    }
  }, [])

  useEffect(() => {
    let on = true
    if (!review) return
    compareWithQuotation(policy, instalments, addresses, review.chosenOnQuotation)
      .then((d) => on && setDifferences(d))
      .catch(() => on && setDifferences('failed'))
    return () => {
      on = false
    }
  }, [policy, instalments, addresses, review])

  const show = async (which: DocKind, again = false): Promise<void> => {
    if (making) return
    setKind(which)
    setMaking(true)
    setMakeError('')
    try {
      const key = `${policy.id}|${token}`
      let data = again || made.key !== key ? undefined : made.docs[which]
      if (!data) {
        const { previewPolicyDocument } = await import('../services/PolicyExportService')
        data = await previewPolicyDocument(policy.id, which)
        if (made.key !== key) made = { key, docs: {} }
        made.docs[which] = data
      }
      // pdf.js takes the bytes it is given: a copy
      const pdf = await pdfjs.getDocument({ data: data.slice() }).promise
      if (which === 'policy') {
        const pages = await Promise.all(
          Array.from({ length: pdf.numPages }, async (_, i) => {
            const { items } = await (await pdf.getPage(i + 1)).getTextContent()
            return items.map((x) => ('str' in x ? x.str : '')).join(' ')
          })
        )
        if (alive.current) setLists(twoAreaLists(pages.join(' ')))
      }
      if (alive.current) setDoc({ pdf, token, kind: which })
      else void pdf.loadingTask.destroy()
    } catch (e) {
      if (alive.current) setMakeError(messageOf(e, 'The document could not be shown'))
    } finally {
      if (alive.current) setMaking(false)
    }
  }

  // Shown by itself when the tab opens, and again when the policy changed (once per version, so
  // a failure is not tried over and over)
  const tried = useRef('')
  const showNow = useEffectEvent(() => {
    if (tried.current === token) return
    tried.current = token
    void show(kind)
  })
  useEffect(() => {
    if (token && !making) showNow()
  }, [token, making])

  const approve = async (): Promise<void> => {
    if (!review || saving) return
    setSaving(true)
    try {
      await window.api.policyApproveReview(policy.id, review.token)
      showSuccess('Policy reviewed: ready to be printed')
      setRead(false)
    } catch (e) {
      showError(messageOf(e, 'The review was not saved'))
    } finally {
      if (alive.current) setSaving(false)
    }
    await onReviewed()
  }

  const current = doc && doc.token === token ? doc : null
  const kinds: { key: DocKind; label: string }[] = [
    { key: 'policy', label: 'Policy' },
    { key: 'da', label: 'Debit Advice' },
    ...(hasCommission ? [{ key: 'ca' as const, label: 'Credit Advice' }] : [])
  ]
  // The policy's own premium is compared above, and other vessels of the cover are not on it
  const vessel = policy.vesselName || ''
  const cover: QuotationChange[] = (review?.coverChanges || []).filter((c) =>
    c.section === 'Vessels'
      ? c.name.startsWith(vessel) && c.name !== `${vessel}, premium`
      : !(c.section === 'Premium' && c.name === 'Premium')
  )

  return (
    <div className="policy-review">
      <div className="glass-card" style={{ padding: '16px', minWidth: 0 }} ref={paper}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
            marginBottom: '12px'
          }}
        >
          <SegmentedControl items={kinds} value={kind} onChange={(k) => void show(k)} />
          <button
            className="btn-secondary btn-sm"
            disabled={making || !review}
            title={making || !review ? 'Still loading, wait a moment' : undefined}
            onClick={() => void show(kind, true)}
          >
            {making ? (
              <Loader2 size={14} className="spin" />
            ) : doc ? (
              <RefreshCw size={14} />
            ) : (
              <Eye size={14} />
            )}
            {making ? 'Preparing...' : doc ? 'Show again' : 'Show as it prints'}
          </button>
        </div>
        {makeError && <p style={{ color: 'var(--danger)' }}>{makeError}</p>}
        {doc && !current && !making && (
          <p style={{ color: 'var(--warning)' }}>
            The policy was changed since these pages were made. Show it again.
          </p>
        )}
        {making ? (
          <div className="policy-editor-wait" role="status">
            <Spinner size={28} />
            <b>
              Preparing the {(kinds.find((k) => k.key === kind)?.label || 'document').toLowerCase()}
              ...
            </b>
            <span className="muted">Word makes the pages. It takes a few seconds.</span>
          </div>
        ) : doc ? (
          Array.from({ length: doc.pdf.numPages }, (_, i) => (
            <button
              key={`${doc.kind}-${i}`}
              type="button"
              className="policy-review-page"
              title={`Page ${i + 1}: click to enlarge`}
              onClick={() => setPage(i)}
            >
              <PdfPage doc={doc.pdf} page={i} width={width - 34} />
            </button>
          ))
        ) : (
          <p className="muted">The document as it will be printed.</p>
        )}
      </div>

      <div className="glass-card" style={{ padding: '16px', minWidth: 0 }}>
        {!review ? (
          <Spinner />
        ) : (
          <>
            <Section title="Who">
              <div>
                Prepared by <b>{review.preparedBy || 'unknown'}</b>
                {review.preparedAt && ` on ${formatDate(review.preparedAt)}`}
              </div>
              <div>
                {review.reviewedAt ? (
                  <>
                    Reviewed by <b>{review.reviewedBy || 'unknown'}</b> on{' '}
                    {formatDate(review.reviewedAt)}
                  </>
                ) : (
                  <span className="muted">Not reviewed{signed ? '' : ' yet'}</span>
                )}
              </div>
              {review.wentAhead && (
                <div style={{ color: 'var(--warning)', marginTop: '4px' }}>
                  <b>{review.wentAhead.by}</b> went ahead without a review on{' '}
                  {formatDate(review.wentAhead.at)}: {review.wentAhead.reason}
                </div>
              )}
              {review.valid && !signed && (
                <div style={{ color: 'var(--success)', marginTop: '4px' }}>
                  <CheckCircle2 size={14} /> Ready to be printed
                </div>
              )}
            </Section>

            {!signed && review.reviewedAt && !review.valid && (
              <Section title="Changed since the review">
                {review.changedSince.length > 0 ? (
                  <ChangesBySection changes={review.changedSince} />
                ) : (
                  <p className="muted">The order of some items changed.</p>
                )}
              </Section>
            )}

            {!signed && (
              <Section title="To check">
                {checks.length === 0 && !lists ? (
                  <p className="muted">Nothing is missing.</p>
                ) : (
                  <ul>
                    {lists && (
                      <li>
                        The policy names two lists of areas (JWC), {lists}. Correct the trading
                        warranty or the conditions, so that both name the same one
                      </li>
                    )}
                    {checks.map((c, i) => (
                      <li key={i}>
                        <span className={c.level === 'info' ? 'muted' : undefined}>{c.text}</span>
                        {c.action && (
                          <button type="button" className="btn-ghost btn-sm" onClick={c.action.run}>
                            {c.action.label}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            <Section title="Different from the quotation">
              {differences === null ? (
                <p className="muted">Comparing...</p>
              ) : differences === 'failed' ? (
                <p style={{ color: 'var(--danger)' }}>
                  The quotation could not be read. Compare the policy with it yourself.
                </p>
              ) : differences.length + cover.length === 0 ? (
                <p className="muted">Nothing: the policy says what the quotation says.</p>
              ) : (
                <>
                  {differences.length > 0 && (
                    <ul>
                      {differences.map((d) => (
                        <li key={d.label}>
                          {d.label}:{' '}
                          {d.quotation && (
                            <span className="muted">
                              {d.quotation}
                              {d.policy ? ' to ' : ' removed'}
                            </span>
                          )}
                          {d.policy && <b>{d.policy}</b>}
                          {!d.quotation && ' added'}
                        </li>
                      ))}
                    </ul>
                  )}
                  <ChangesBySection changes={cover} />
                </>
              )}
              {!signed && policy.status === 'active' && onEdit && (
                <button className="btn-secondary btn-sm" onClick={onEdit}>
                  <Edit3 size={14} /> Edit Policy
                </button>
              )}
            </Section>

            {!signed && !review.valid && policy.status === 'active' && canReview && (
              <Section title="Review">
                <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                  <input
                    type="checkbox"
                    checked={read}
                    onChange={(e) => setRead(e.target.checked)}
                    style={{ marginTop: '3px' }}
                  />
                  I have read this policy again and it is ready to be printed
                </label>
                <button
                  className="btn-primary"
                  style={{ marginTop: '10px' }}
                  disabled={!read || saving}
                  title={!read ? 'Tick that you read the policy first' : undefined}
                  onClick={() => void approve()}
                >
                  {saving ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Mark as
                  reviewed
                </button>
              </Section>
            )}
          </>
        )}
      </div>

      {doc && page != null && (
        <PageViewer
          title={policy.policyNumber}
          doc={doc.pdf}
          page={page}
          onPage={setPage}
          onClose={() => setPage(null)}
        />
      )}
    </div>
  )
}
