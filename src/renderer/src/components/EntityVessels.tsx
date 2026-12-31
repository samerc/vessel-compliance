import { useEffect, useState } from 'react'
import { Ship } from 'lucide-react'
import type { EntityVessels as Data, ManagedVessel, PlacedPolicy } from '../../../shared/brokers'
import { shownPolicyStatus } from '../../../shared/policyStatus'
import { localTodayISO } from '../../../shared/renewal'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { Badge, EmptyState, Spinner } from './ui'

interface Row {
  vesselId: string
  vesselName: string
  imoNumber: string
  fleetName: string | null
  active: boolean
  policies: PlacedPolicy[]
  roles?: string[]
}

const byVessel = (list: PlacedPolicy[]): Row[] => {
  const rows = new Map<string, Row>()
  for (const p of list) {
    const row = rows.get(p.vesselId) || { ...p, active: false, policies: [] }
    row.policies.push(p)
    row.active ||= p.status === 'active'
    rows.set(p.vesselId, row)
  }
  return [...rows.values()]
}

const openVessel = (id: string): void => {
  window.dispatchEvent(new CustomEvent('app-open-record', { detail: { type: 'vessel', id } }))
}

/** One list: its vessels by fleet, those with an active policy first, the others behind a button */
function VesselGroup({
  title,
  rows,
  past
}: {
  title?: string
  rows: Row[]
  past: string
}): React.JSX.Element | null {
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const active = rows.filter((r) => r.active)
  const shown = all ? rows : active
  const fleets = [...new Set(shown.map((r) => r.fleetName || ''))].sort(
    (a, b) => Number(!a) - Number(!b) || a.localeCompare(b)
  )
  const others = rows.length - active.length
  return (
    <section className="entity-vessels">
      {title && (
        <h4>
          {title} <span className="muted">{rows.length}</span>
        </h4>
      )}
      {!active.length && !all && <p className="muted">No vessel with an active policy.</p>}
      {fleets.map((f) => (
        <div key={f || '-'}>
          <div className="entity-fleet">{f || 'No fleet'}</div>
          {shown
            .filter((r) => (r.fleetName || '') === f)
            .map((r) => (
              <button
                key={r.vesselId}
                type="button"
                className="entity-vessel"
                title="Open the vessel"
                onClick={() => openVessel(r.vesselId)}
              >
                <span>
                  <strong>{r.vesselName}</strong> <span className="muted">{r.imoNumber}</span>
                  {!!r.roles?.length && <span className="muted"> · {r.roles.join(', ')}</span>}
                </span>
                <span className="entity-policies">
                  {r.policies
                    // Past policies only where nothing is active
                    .filter((p) => !r.active || p.status === 'active')
                    .slice(0, 6)
                    .map((p) => (
                      <Badge
                        key={p.id}
                        tone={
                          p.status !== 'active'
                            ? 'neutral'
                            : p.end && p.end < localTodayISO()
                              ? 'warning'
                              : 'success'
                        }
                        title={`${p.number || 'No number'} (${shownPolicyStatus(p.status, p.start)})`}
                      >
                        {p.typeName}
                        {p.end &&
                          ` ${p.end < localTodayISO() ? 'ended' : 'to'} ${formatDate(p.end)}`}
                      </Badge>
                    ))}
                </span>
              </button>
            ))}
        </div>
      ))}
      {others > 0 && (
        <button type="button" className="btn-ghost btn-sm" onClick={() => setAll(!all)}>
          {all ? 'Hide' : 'Show'} {others} {past}
        </button>
      )}
    </section>
  )
}

/**
 * The vessels of a broker (all placed through it), or of a company: those it manages or owns, and
 * those of others placed through it.
 */
export default function EntityVessels({
  entityId,
  broker = false,
  placedOnly = false,
  onCount
}: {
  entityId: string
  broker?: boolean
  /** The vessels they own or manage are listed elsewhere on the screen */
  placedOnly?: boolean
  onCount?: (n: number) => void
}): React.JSX.Element | null {
  const [data, setData] = useState<{ id: string; data?: Data; error?: string } | null>(null)

  useEffect(() => {
    let left = false
    window.api
      .brokersVesselsOf(entityId)
      .then((r) => {
        if (left) return
        setData({ id: entityId, data: ok(r) })
        onCount?.(new Set(r.placed.map((p) => p.vesselId)).size)
      })
      .catch((err) => {
        if (!left)
          setData({ id: entityId, error: (err instanceof Error && err.message) || 'Not read' })
      })
    return () => {
      left = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId])

  if (data?.id !== entityId) return <Spinner size={16} label="Reading the vessels..." />
  if (!data.data) return <p style={{ color: 'var(--danger)' }}>{data.error}</p>
  const { placed, managed } = data.data
  if (broker)
    return placed.length ? (
      <VesselGroup rows={byVessel(placed)} past="without an active policy through this broker" />
    ) : (
      <EmptyState
        compact
        icon={<Ship size={22} />}
        title="No vessel through this broker yet"
        text="They appear here once a policy has it as the broker."
      />
    )
  const mine = new Set(managed.map((m) => m.vesselId))
  const own = managed.map((m: ManagedVessel): Row => ({
    ...m,
    policies: placed.filter((p) => p.vesselId === m.vesselId)
  }))
  const others = byVessel(placed.filter((p) => !mine.has(p.vesselId)))
  if (placedOnly && !others.length) return null
  return own.length || others.length ? (
    <>
      {!placedOnly && (
        <VesselGroup
          title="Vessels they own or manage"
          rows={own}
          past="without an active policy"
        />
      )}
      <VesselGroup
        title="Vessels placed through them"
        rows={others}
        past="without an active policy through them"
      />
    </>
  ) : (
    <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
      Not an assured of any vessel, and no policy placed through them.
    </p>
  )
}
