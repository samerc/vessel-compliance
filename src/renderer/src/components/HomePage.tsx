import { useCallback, useEffect, useMemo, useState } from 'react'
import { ThumbsDown } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import type { NavTarget } from '../features'
import { POLICY_CLIENTS_CHANGED_EVENT } from '../utils/policyClients'
import type {
  DocumentType,
  HomeTodo,
  HomeTodoItem,
  Vessel,
  VesselDocument
} from '../../../shared/types'
import { usePolicyStatus } from '../utils/usePolicyStatus'
import { asArray, ok } from '../utils/ipc'
import { formatDate } from '../utils/dateUtils'
import { startTrail, type TrailItem } from '../utils/recordTrail'
import { vesselDocIssues, type VesselDocIssues } from '../utils/vesselDocCompliance'
import { askBrokerTab } from '../utils/brokerTab'
import { LostQuotationModal } from './QuotationOutcome'
import { SegmentedControl } from './ui'

// Home: one list of what there is to do, read from the records

type VesselSection = 'documents' | 'policies' | 'surveys' | 'quotations'

interface Props {
  onNavigate: (target: NavTarget) => void
  onOpenVessel: (vesselId: string, section: VesselSection) => void
  onOpenQuotation: (quotationId: string) => void
}

const DAY = 86400000
/** Lines of a group shown before "Show all" */
const SHOWN = 6
/** The office asks for the documents within a week of the policy's start */
const DOCUMENT_DAYS = 7

const KIND: Record<HomeTodoItem['kind'], { label: string; section: VesselSection }> = {
  renewal: { label: 'Renewal', section: 'policies' },
  quotation: { label: 'Quotation', section: 'policies' },
  policy: { label: 'Policy', section: 'policies' },
  document: { label: 'Documents', section: 'documents' },
  survey: { label: 'Survey', section: 'surveys' }
}

/** yyyy-mm-dd, local */
const toISODate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dayOf = (s: string): Date => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}
const addDays = (s: string, n: number): string => {
  const d = dayOf(s)
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

const greeting = (): string => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

/** "3 documents missing, 1 expired" */
const documentsText = (i: VesselDocIssues | undefined): string => {
  if (!i) return ''
  const text = [
    i.missing.length ? `${i.missing.length} missing` : '',
    i.expired.length ? `${i.expired.length} expired` : ''
  ].filter(Boolean)
  return text.length ? `Documents: ${text.join(', ')}` : ''
}

function whenText(item: HomeTodoItem, today: Date): string {
  const days = Math.round((dayOf(item.date).getTime() - today.getTime()) / DAY)
  if (item.approval) return days === 0 ? 'Today' : days === -1 ? 'Yesterday' : `${-days} days ago`
  if (item.sent && days < 0) return days === -1 ? 'Yesterday' : `${-days} days ago`
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} late`
  return `In ${days} days`
}

function TodoGroup({
  title,
  items,
  today,
  tone,
  action,
  empty,
  onOpen,
  onLost,
  ticking
}: {
  title: string
  items: HomeTodoItem[]
  today: Date
  tone?: string
  action?: React.ReactNode
  empty?: string
  onOpen: (item: HomeTodoItem) => void
  onLost?: (item: HomeTodoItem) => void
  /** Several lines at once; null = no boxes shown */
  ticking?: { ticked: Set<string>; onTick: (item: HomeTodoItem, on: boolean) => void } | null
}): React.JSX.Element | null {
  const [all, setAll] = useState(false)
  if (!items.length && !empty) return null
  return (
    <section className="home-card" aria-label={title}>
      <div className="home-card-head">
        <h2 style={tone ? { color: tone } : undefined}>
          {title} <span className="muted">{items.length}</span>
        </h2>
        {action}
      </div>
      {!items.length && <div className="home-empty">{empty}</div>}
      {(all ? items : items.slice(0, SHOWN)).map((item) => (
        <div key={item.key} className="home-row home-todo">
          {ticking && (
            <input
              type="checkbox"
              className="home-tick"
              // Only what can be changed from here
              style={item.policyIds?.length ? undefined : { visibility: 'hidden' }}
              aria-label={`Tick ${item.vesselName}: ${item.title}`}
              checked={ticking.ticked.has(item.key)}
              onChange={(e) => ticking.onTick(item, e.target.checked)}
            />
          )}
          <button className="home-todo-open" onClick={() => onOpen(item)}>
            <span className="home-todo-when">
              <span style={tone && !item.sent ? { color: tone } : undefined}>
                {whenText(item, today)}
              </span>
              <span className="muted">{formatDate(item.date)}</span>
            </span>
            <span className="home-todo-what">
              <span>
                <b>{item.vesselName || item.quotations?.[0]?.reference}</b> {item.title}
              </span>
              {(item.note || item.quotations) && (
                <span className="muted">
                  {item.note || item.quotations?.map((q) => q.reference).join(', ')}
                </span>
              )}
            </span>
          </button>
          {onLost && item.quotations?.length === 1 && (item.sent || item.waiting) && (
            <button
              className="btn-ghost btn-icon"
              title="Mark as lost"
              aria-label={`Mark ${item.quotations[0].reference} as lost`}
              onClick={() => onLost(item)}
            >
              <ThumbsDown size={15} />
            </button>
          )}
          <span className="home-todo-kind muted">{KIND[item.kind].label}</span>
        </div>
      ))}
      {items.length > SHOWN && (
        <button className="btn-link home-more" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${items.length}`}
        </button>
      )}
    </section>
  )
}

interface Counts {
  renewals: number | null
  expired: number | null
  sanctions: number | null
  api: number | null
}

export default function HomePage({
  onNavigate,
  onOpenVessel,
  onOpenQuotation
}: Props): React.JSX.Element {
  const { user, hasPermission } = useAuth()
  const canRenewals = hasPermission('policies:view')
  const canCompliance = hasPermission('compliance:view')
  const canReviewApi = hasPermission('api:review')
  const canLose = hasPermission('quotations:edit')
  const canPolicies = hasPermission('policies:manage')

  const [todo, setTodo] = useState<HomeTodo | null>(null)
  const [failed, setFailed] = useState(false)
  const [issues, setIssues] = useState<Map<string, VesselDocIssues>>(new Map())
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [counts, setCounts] = useState<Counts>({
    renewals: null,
    expired: null,
    sanctions: null,
    api: null
  })
  const [scope, setScope] = useState<'mine' | 'all' | null>(null)
  const [lost, setLost] = useState<{ id: string; reference: string } | null>(null)

  /** Late renewals ticked to be set to Expired; null = not ticking */
  const [ticked, setTicked] = useState<Set<string> | null>(null)

  const today = useMemo(() => new Date(new Date().setHours(0, 0, 0, 0)), [])

  const loadTodo = useCallback(async (): Promise<void> => {
    try {
      setTodo(ok(await window.api.getHomeTodo()))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    let alive = true
    const count = (key: keyof Counts, load: Promise<number>): void => {
      // One that fails is left out
      load.then((n) => alive && setCounts((c) => ({ ...c, [key]: n }))).catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the page
    void loadTodo()
    if (canRenewals)
      count(
        'renewals',
        window.api
          .getRenewalPipeline(toISODate(today), addDays(toISODate(today), 30))
          .then((r) => ok(r).length)
      )
    if (canCompliance) {
      count(
        'sanctions',
        window.api.complianceGetPendingResults().then((r) => ok(r).length)
      )
      count(
        'expired',
        Promise.all([
          window.api.getVessels(),
          window.api.getVesselDocuments(),
          window.api.getDocumentTypes(),
          window.api.getVesselPolicyExpiries()
        ]).then(([v, d, t, expiries]) => {
          const active = asArray<Vessel>(v).filter((x) => x.isActive)
          const found = vesselDocIssues(
            active,
            asArray<VesselDocument>(d).map((x) => ({ ...x, hasFile: !!x.filePath })),
            asArray<DocumentType>(t),
            ok(expiries)
          )
          if (alive) {
            setIssues(found)
            setNames(new Map(active.map((x) => [x.id, x.name])))
          }
          return [...found.values()].reduce((n, i) => n + i.expired.length, 0)
        })
      )
    }
    if (canReviewApi)
      count(
        'api',
        window.api.getApiRequestsWaiting().then((n) => Number(ok(n)))
      )
    return () => {
      alive = false
    }
  }, [canRenewals, canCompliance, canReviewApi, today, loadTodo])

  const groups = useMemo(() => {
    const items = (todo?.items || []).map((i) => {
      if (i.kind !== 'renewal') return i
      const quotation = [i.note, i.quotations?.map((q) => q.reference).join(', ')]
      const documents = documentsText(issues.get(i.vesselId || ''))
      return {
        ...i,
        note: [quotation.filter(Boolean).join(' '), documents].filter(Boolean).join('. ')
      }
    })
    // A vessel being renewed has its documents on that line
    const renewing = new Set(items.filter((i) => i.kind === 'renewal').map((i) => i.vesselId))
    for (const s of todo?.started || []) {
      const own = issues.get(s.vesselId)
      if (!own || renewing.has(s.vesselId) || !(own.missing.length + own.expired.length)) continue
      const list = [...own.missing, ...own.expired.map((n) => `${n} (expired)`)]
      items.push({
        key: `documents:${s.vesselId}`,
        kind: 'document',
        title: `${list.length} document${list.length === 1 ? '' : 's'} to get`,
        note: `${list.slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}`,
        vesselId: s.vesselId,
        vesselName: names.get(s.vesselId) || '',
        date: addDays(s.start, DOCUMENT_DAYS)
      })
    }
    const t = toISODate(today)
    const week = addDays(t, 7)
    // On a renewal line already: not asked twice
    const onRenewal = new Set(
      items.filter((i) => i.kind === 'renewal').flatMap((i) => i.quotations?.map((q) => q.group))
    )
    const waits = (i: HomeTodoItem): boolean => !!i.sent || (!!i.waiting && i.date > week)
    const due = items.filter((i) => !waits(i) && !i.approval)
    const soonest = (a: HomeTodoItem, b: HomeTodoItem): number => a.date.localeCompare(b.date)
    return {
      approve: items.filter((i) => i.approval).sort(soonest),
      // Renewals first, and the newest first: what just became late can still be saved
      late: due
        .filter((i) => i.date < t)
        .sort(
          (a, b) => Number(b.kind === 'renewal') - Number(a.kind === 'renewal') || soonest(b, a)
        ),
      week: due.filter((i) => i.date >= t && i.date <= week).sort(soonest),
      later: due.filter((i) => i.date > week).sort(soonest),
      waiting: items
        .filter(waits)
        .filter((i) => !i.sent || !i.quotations?.some((q) => onRenewal.has(q.group)))
        // Policies waiting for their broker, renewals by their end date, then the quotations
        // longest without an answer
        .sort(
          (a, b) =>
            Number(b.kind === 'policy') - Number(a.kind === 'policy') ||
            Number(!!a.sent) - Number(!!b.sent) ||
            soonest(a, b)
        )
    }
  }, [todo, issues, names, today])

  const status = usePolicyStatus(() => void loadTodo())
  useEffect(() => {
    const again = (): void => void loadTodo()
    window.addEventListener(POLICY_CLIENTS_CHANGED_EVENT, again)
    return () => window.removeEventListener(POLICY_CLIENTS_CHANGED_EVENT, again)
  }, [loadTodo])
  const notRenewed = groups.late.filter((i) => ticked?.has(i.key) && i.policyIds?.length)
  const setExpired = async (): Promise<void> => {
    const ids = [...new Set(notRenewed.flatMap((i) => i.policyIds || []))]
    if (await status.change(ids.map((id) => ({ id, from: 'active', to: 'expired' }))))
      setTicked(null)
  }

  const mine = groups.waiting.filter((i) => i.mine)
  const show = scope || (mine.length ? 'mine' : 'all')
  // A policy waiting for its broker is nobody's own: always shown
  const waiting =
    show === 'mine'
      ? groups.waiting.filter((i) => i.mine || i.key.startsWith('waiting:'))
      : groups.waiting

  const recordOf = (item: HomeTodoItem): TrailItem | null => {
    const list = item.quotations || []
    if (list.length === 1) return { type: 'quotation', id: list[0].id }
    if (!item.vesselId) return null
    const section = list.length ? 'quotations' : KIND[item.kind].section
    return { type: 'vessel', id: item.vesselId, section }
  }
  const open = (item: HomeTodoItem): void => {
    if (item.entityId) {
      askBrokerTab('profile')
      window.dispatchEvent(
        new CustomEvent('app-open-record', { detail: { type: 'entity', id: item.entityId } })
      )
      return
    }
    const record = recordOf(item)
    if (!record) return
    const list = [groups.approve, groups.late, groups.week, groups.later, waiting].find((g) =>
      g.includes(item)
    )
    startTrail(
      (list || []).flatMap((i) => recordOf(i) || []),
      record,
      { back: 'dashboard' }
    )
    if (record.type === 'quotation') onOpenQuotation(record.id)
    else onOpenVessel(record.id, record.section as VesselSection)
  }
  const group = { today, onOpen: open }
  const lose = canLose
    ? (item: HomeTodoItem): void => setLost(item.quotations?.[0] || null)
    : undefined

  const links = [
    {
      label: 'Renewals in 30 days',
      n: counts.renewals,
      target: { tab: 'renewals' }
    },
    {
      label: 'Draft quotations',
      n: todo?.drafts?.all ?? null,
      extra: todo?.drafts?.mine ? `${todo.drafts.mine} yours` : '',
      target: { tab: 'quotations' }
    },
    {
      label: 'Expired documents',
      n: counts.expired,
      target: { tab: 'compliance', sub: 'documents' }
    },
    {
      label: 'Survey warranties past their date',
      n: todo?.lateWarranties ?? null,
      target: { tab: 'surveys', sub: 'due' }
    },
    {
      label: todo?.noClient === 1 ? 'Policy without a client' : 'Policies without a client',
      n: todo?.noClient ?? null,
      target: { action: 'policy-clients' }
    },
    {
      label: 'Sanctions to review',
      n: counts.sanctions,
      target: { tab: 'compliance', sub: 'sanctions' }
    },
    {
      label: 'Claude requests to approve',
      n: counts.api,
      target: { tab: 'admin', sub: 'apiRequests' }
    }
  ].filter((l) => l.n) as { label: string; n: number; extra?: string; target: NavTarget }[]

  const nothing =
    !!todo &&
    !groups.approve.length &&
    !groups.late.length &&
    !groups.week.length &&
    !groups.later.length &&
    !waiting.length
  const firstName = (user?.fullName || user?.username || '').trim().split(/\s+/)[0]

  return (
    <div className="page home">
      <div>
        <div className="muted" style={{ fontSize: '0.82rem' }}>
          {new Date().toLocaleDateString('en-GB', { weekday: 'long' })} {formatDate(new Date())}
        </div>
        <h1>
          {greeting()}
          {firstName ? `, ${firstName}` : ''}
        </h1>
      </div>

      {links.length > 0 && (
        <nav className="home-counts" aria-label="Everything waiting">
          {links.map((l) => (
            <button key={l.label} className="home-count" onClick={() => onNavigate(l.target)}>
              <b>{l.n}</b> {l.label}
              {l.extra && <span className="muted"> ({l.extra})</span>}
            </button>
          ))}
        </nav>
      )}

      {(failed || !!todo?.failed.length) && (
        <p className="home-failed" role="alert">
          {failed
            ? 'The list could not be loaded.'
            : `Could not be read: ${todo?.failed.join(', ')}. The rest is shown.`}{' '}
          <button className="btn-link" onClick={() => void loadTodo()}>
            Try again
          </button>
        </p>
      )}
      {!todo && !failed && <div className="home-card home-empty">Loading...</div>}
      {nothing && !todo.failed.length && !groups.waiting.length && (
        <div className="home-card home-empty">Nothing needs you right now.</div>
      )}

      <TodoGroup {...group} title="To approve" items={groups.approve} />
      <TodoGroup
        {...group}
        title="Late"
        items={groups.late}
        tone="var(--danger)"
        onLost={lose}
        ticking={
          ticked && {
            ticked,
            onTick: (item, on) => {
              const next = new Set(ticked)
              if (on) next.add(item.key)
              else next.delete(item.key)
              setTicked(next)
            }
          }
        }
        action={
          canPolicies && groups.late.some((i) => i.policyIds?.length) ? (
            ticked ? (
              <span style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  className="btn-primary btn-sm"
                  disabled={!notRenewed.length}
                  title={!notRenewed.length ? 'Tick at least one policy first' : undefined}
                  onClick={() => void setExpired()}
                >
                  Not renewed: set {notRenewed.length || ''} to Expired
                </button>
                <button className="btn-ghost btn-sm" onClick={() => setTicked(null)}>
                  Done
                </button>
              </span>
            ) : (
              <button
                className="btn-ghost btn-sm"
                title="Tick renewals that will not happen and set their policies to Expired"
                onClick={() => setTicked(new Set())}
              >
                Bulk select
              </button>
            )
          ) : undefined
        }
      />
      <TodoGroup {...group} title="This week" items={groups.week} onLost={lose} />
      <TodoGroup {...group} title="Next weeks" items={groups.later} />
      {groups.waiting.length > 0 && (
        <TodoGroup
          {...group}
          title="Waiting for an answer"
          items={waiting}
          empty="None of yours."
          onLost={lose}
          action={
            <SegmentedControl
              value={show}
              onChange={setScope}
              items={[
                { key: 'mine', label: 'Mine' },
                { key: 'all', label: 'Everyone' }
              ]}
            />
          }
        />
      )}

      {lost && (
        <LostQuotationModal
          quotation={{ ...lost, lost: false, notes: null }}
          onClose={() => setLost(null)}
          onSaved={() => {
            setLost(null)
            void loadTodo()
          }}
        />
      )}
    </div>
  )
}
