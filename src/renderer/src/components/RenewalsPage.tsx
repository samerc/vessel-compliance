import { useEffect, useState } from 'react'
import { AlertTriangle, Calendar } from 'lucide-react'
import { KeepAlive, PageHeader, Tabs } from './ui'
import { useAuth } from '../contexts/AuthContext'
import { useRequestedSubTab, type SubTabProps } from '../utils/useRequestedSubTab'
import PolicyRenewals from './PolicyRenewals'
import ExpiredPolicies from './ExpiredPolicies'

type RenewalTab = 'list' | 'expired'

/** Policies ending in a period, and the ones past their end date still marked Active */
export default function RenewalsPage({
  onNavigateToVessel,
  onCreateRenewalQuotation,
  subTab,
  subTabNonce
}: SubTabProps & {
  onNavigateToVessel?: (vesselId: string) => void
  onCreateRenewalQuotation?: (quotationId: string) => void
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  // A Compliance user without the policies permission only sees the expired ones
  const canRenewals = hasPermission('policies:view')
  const [tab, setTab] = useState<RenewalTab>(canRenewals ? 'list' : 'expired')
  const [expired, setExpired] = useState<number | undefined>(undefined)
  useRequestedSubTab(subTab, subTabNonce, ['list', 'expired'] as const, (k) => {
    if (k === 'expired' || canRenewals) setTab(k)
  })

  useEffect(() => {
    let alive = true
    window.api
      .getExpiredActivePolicies()
      .then((r) => alive && Array.isArray(r) && setExpired(r.length))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="fade-in page wide">
      <PageHeader
        icon={<Calendar size={26} />}
        title="Renewals"
        subtitle="Policies expiring in the period you choose, with their renewal status."
      />
      <Tabs
        style={{ marginBottom: '12px' }}
        value={tab}
        onChange={setTab}
        items={[
          {
            key: 'list',
            label: 'Renewals',
            icon: <Calendar size={15} />,
            hidden: !canRenewals
          },
          {
            key: 'expired',
            label: 'Expired, still active',
            icon: <AlertTriangle size={15} />,
            count: expired || undefined
          }
        ]}
      />
      <KeepAlive
        active={tab}
        panes={{
          list: () => (
            <PolicyRenewals
              onNavigateToVessel={onNavigateToVessel}
              onCreateRenewalQuotation={onCreateRenewalQuotation}
            />
          ),
          expired: () => (
            <ExpiredPolicies onCount={setExpired} onNavigateToVessel={onNavigateToVessel} />
          )
        }}
      />
    </div>
  )
}
