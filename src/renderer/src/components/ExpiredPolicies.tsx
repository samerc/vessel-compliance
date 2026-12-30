import { needsPermission } from '../../../shared/requests'
import { useEffect, useState } from 'react'
import { CheckCircle, Eye } from 'lucide-react'
import type { PolicyExpiryRow } from '../../../shared/types'
import CancelVesselPolicy from './CancelVesselPolicy'
import { Badge, EmptyState, Spinner, TableWrap, QuickLookButton } from './ui'
import { useAuth } from '../contexts/AuthContext'
import { asArray } from '../utils/ipc'
import { usePolicyStatus } from '../utils/usePolicyStatus'
import { startTrail, type TrailItem } from '../utils/recordTrail'
import { formatDateOrDash } from '../utils/dateUtils'

const daysAgo = (d: string): number => {
  const end = new Date(d)
  end.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((today.getTime() - end.getTime()) / 86400000)
}

/** Policies past their end date whose record still says Active: set the right status here */
export default function ExpiredPolicies({
  onCount,
  onNavigateToVessel
}: {
  onCount?: (n: number) => void
  onNavigateToVessel?: (vesselId: string) => void
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('policies:manage')
  const [rows, setRows] = useState<PolicyExpiryRow[] | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [cancelling, setCancelling] = useState<PolicyExpiryRow | null>(null)

  useEffect(() => {
    let alive = true
    window.api
      .getExpiredActivePolicies()
      .then((r) => {
        if (!alive) return
        const list = asArray<PolicyExpiryRow>(r)
        setRows(list)
        onCount?.(list.length)
      })
      .catch(() => alive && setRows([]))
    return () => {
      alive = false
    }
  }, [reloadKey, onCount])

  const reload = (): void => setReloadKey((k) => k + 1)
  const status = usePolicyStatus(reload)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const chosen = (rows || []).filter((r) => ticked.has(r.id))
  const setStatus = async (list: PolicyExpiryRow[], to: string): Promise<void> => {
    if (await status.change(list.map((r) => ({ id: r.id, from: 'active', to })))) {
      const gone = new Set(list.map((r) => r.id))
      setTicked((t) => new Set([...t].filter((id) => !gone.has(id))))
    }
  }

  // Stays open while its endorsement is written, also when the list is empty after it
  const cancelWindow = cancelling && (
    <CancelVesselPolicy
      policyId={cancelling.id}
      vesselId={cancelling.vesselId}
      vesselName={cancelling.vesselName}
      onClose={() => setCancelling(null)}
      onDone={() => {
        setCancelling(null)
        reload()
      }}
      onUndone={reload}
    />
  )

  if (!rows) return <Spinner label="Loading policies..." />
  if (rows.length === 0)
    return (
      <>
        {cancelWindow}
        <div className="glass-card">
          <EmptyState
            icon={<CheckCircle size={40} color="var(--success)" />}
            title="Nothing to correct"
            text="No policy past its end date is still marked Active."
          />
        </div>
      </>
    )

  return (
    <>
      {cancelWindow}
      {canEdit && (
        <div className="bulk-bar" role="group" aria-label="Change the ticked policies">
          <span className={chosen.length ? undefined : 'muted'}>
            {chosen.length
              ? `${chosen.length} ticked`
              : 'Tick the policies to change several at once.'}
          </span>
          {chosen.length > 0 && (
            <>
              <button
                className="btn-primary btn-sm"
                onClick={() => void setStatus(chosen, 'expired')}
              >
                Set to Expired
              </button>
              <button
                className="btn-secondary btn-sm"
                onClick={() => void setStatus(chosen, 'inactive')}
              >
                Set to Inactive
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setTicked(new Set())}>
                Clear
              </button>
            </>
          )}
        </div>
      )}
      <TableWrap>
        <table className="data-table">
          <caption className="sr-only">Expired policies still marked active</caption>
          <thead>
            <tr>
              {canEdit && (
                <th scope="col" style={{ width: '36px' }}>
                  <input
                    type="checkbox"
                    aria-label="Tick all"
                    checked={chosen.length === rows.length}
                    onChange={(e) =>
                      setTicked(new Set(e.target.checked ? rows.map((r) => r.id) : []))
                    }
                  />
                </th>
              )}
              <th scope="col">Vessel</th>
              <th data-drop="1" scope="col">
                Policy type
              </th>
              <th scope="col">Policy number</th>
              <th data-drop="2" scope="col">
                End date
              </th>
              <th scope="col">Ended</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={ticked.has(r.id) ? 'selected' : undefined}>
                {canEdit && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Tick ${r.policyNumber || r.vesselName}`}
                      checked={ticked.has(r.id)}
                      onChange={(e) => {
                        const next = new Set(ticked)
                        if (e.target.checked) next.add(r.id)
                        else next.delete(r.id)
                        setTicked(next)
                      }}
                    />
                  </td>
                )}
                <td style={{ fontWeight: 600 }}>{r.vesselName}</td>
                <td>{r.policyTypeName}</td>
                <td className="muted">{r.policyNumber || '-'}</td>
                <td>{formatDateOrDash(r.endDate)}</td>
                <td>
                  <Badge tone="danger">{daysAgo(r.endDate)} days ago</Badge>
                </td>
                <td>
                  <select
                    value={r.status || 'active'}
                    disabled={!canEdit}
                    title={canEdit ? undefined : needsPermission('policies:manage')}
                    aria-label={`Status of ${r.policyNumber || r.vesselName}`}
                    onChange={(e) =>
                      e.target.value === 'cancelled'
                        ? setCancelling(r)
                        : void setStatus([r], e.target.value)
                    }
                    style={{ padding: '4px 8px', fontSize: '0.78rem' }}
                  >
                    <option value="active">Active</option>
                    <option value="expired">Expired</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <QuickLookButton type="vesselPolicy" id={r.id} vesselId={r.vesselId} />{' '}
                  <button
                    onClick={() => {
                      const item = (x: PolicyExpiryRow): TrailItem => ({
                        type: 'vessel',
                        id: x.vesselId,
                        section: 'policies'
                      })
                      startTrail(rows.map(item), item(r), { back: 'renewals' })
                      onNavigateToVessel?.(r.vesselId)
                    }}
                    className="btn-secondary btn-sm"
                  >
                    <Eye size={13} /> View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </>
  )
}
