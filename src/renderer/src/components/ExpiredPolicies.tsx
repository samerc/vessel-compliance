import { useEffect, useState } from 'react'
import { CheckCircle, Eye } from 'lucide-react'
import type { PolicyExpiryRow, VesselDynamicPolicy } from '../../../shared/types'
import CancelVesselPolicy from './CancelVesselPolicy'
import { Badge, EmptyState, Spinner, TableWrap } from './ui'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { asArray } from '../utils/ipc'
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
  const { showSuccess, showError } = useToast()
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

  const changeStatus = async (id: string, status: string): Promise<void> => {
    try {
      await window.api.updateVesselDynamicPolicy(id, {
        status: status as VesselDynamicPolicy['status']
      })
      showSuccess(`Policy status changed to ${status}`)
      setReloadKey((k) => k + 1)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to update the policy status')
    }
  }

  if (!rows) return <Spinner label="Loading policies..." />
  if (rows.length === 0)
    return (
      <div className="glass-card">
        <EmptyState
          icon={<CheckCircle size={40} color="var(--success)" />}
          title="Nothing to correct"
          text="No policy past its end date is still marked Active."
        />
      </div>
    )

  return (
    <>
      {cancelling && (
        <CancelVesselPolicy
          policyId={cancelling.id}
          vesselName={cancelling.vesselName}
          onClose={() => setCancelling(null)}
          onDone={() => {
            setCancelling(null)
            setReloadKey((k) => k + 1)
          }}
        />
      )}
      <TableWrap>
        <table className="data-table">
          <caption className="sr-only">Expired policies still marked active</caption>
          <thead>
            <tr>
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
              <tr key={r.id}>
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
                    aria-label={`Status of ${r.policyNumber || r.vesselName}`}
                    onChange={(e) =>
                      e.target.value === 'cancelled'
                        ? setCancelling(r)
                        : void changeStatus(r.id, e.target.value)
                    }
                    style={{ padding: '4px 8px', fontSize: '0.78rem' }}
                  >
                    <option value="active">Active</option>
                    <option value="expired">Expired</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </td>
                <td>
                  <button
                    onClick={() => onNavigateToVessel?.(r.vesselId)}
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
