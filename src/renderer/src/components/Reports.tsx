import { useState, lazy, Suspense } from 'react'
import { useRequestedSubTab, SubTabProps } from '../utils/useRequestedSubTab'
import { FileBarChart2, Database, Users, BarChart2, Receipt, type LucideIcon } from 'lucide-react'
import { KeepAlive, PageHeader, Spinner, Tabs } from './ui'
import LossRecordReport from './LossRecordReport'
import StatementReport from './StatementReport'
import AssuredReport from './AssuredReport'
import { useAuth } from '../contexts/AuthContext'

const ReportBuilder = lazy(() => import('./ReportBuilder'))
const FleetAnalytics = lazy(() => import('./FleetAnalytics'))

type ReportTab = 'assured-report' | 'loss-record' | 'statement' | 'analytics' | 'report-builder'

// Ready-made reports first; the Report Builder (for anything else) last
const TABS: { id: ReportTab; label: string; icon: LucideIcon }[] = [
  { id: 'assured-report', label: 'Assured Report', icon: Users },
  { id: 'loss-record', label: 'Loss Record', icon: FileBarChart2 },
  { id: 'statement', label: 'Statement of Account', icon: Receipt },
  { id: 'analytics', label: 'Fleet Analytics', icon: BarChart2 },
  { id: 'report-builder', label: 'Report Builder', icon: Database }
]

export default function Reports({ subTab, subTabNonce }: SubTabProps = {}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const tabs = TABS.filter((t) =>
    hasPermission(t.id === 'analytics' ? 'analytics:view' : 'reports:view')
  )
  const [activeTab, setActiveTab] = useState<ReportTab>(tabs[0]?.id ?? 'assured-report')
  useRequestedSubTab(
    subTab,
    subTabNonce,
    tabs.map((t) => t.id),
    setActiveTab
  )

  return (
    <div className="fade-in page wide">
      <PageHeader
        icon={<FileBarChart2 size={26} />}
        title="Reports"
        subtitle="Ready-made reports, fleet charts and your own reports."
      />

      <Tabs
        style={{ marginBottom: '24px' }}
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map((t) => ({ key: t.id, label: t.label, icon: <t.icon size={16} /> }))}
      />

      {/* Opened reports stay mounted: switching tabs keeps their filters and results */}
      <KeepAlive
        active={activeTab}
        panes={{
          'report-builder': () => (
            <Suspense
              fallback={
                <div
                  style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}
                >
                  Loading...
                </div>
              }
            >
              <ReportBuilder />
            </Suspense>
          ),
          'loss-record': () => <LossRecordReport />,
          statement: () => <StatementReport />,
          'assured-report': () => <AssuredReport />,
          analytics: () => (
            <Suspense fallback={<Spinner label="Loading..." />}>
              <FleetAnalytics />
            </Suspense>
          )
        }}
      />
    </div>
  )
}
