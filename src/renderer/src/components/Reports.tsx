import { useState, lazy, Suspense } from 'react'
import { useRequestedSubTab, SubTabProps } from '../utils/useRequestedSubTab'
import { ArrowLeft, FileBarChart2, Table2, BarChart2, Receipt, type LucideIcon } from 'lucide-react'
import { KeepAlive, PageHeader, Spinner, Tabs } from './ui'
import LossRecordReport from './LossRecordReport'
import StatementReport from './StatementReport'
import { useAuth } from '../contexts/AuthContext'

const ReportBuilder = lazy(() => import('./ReportBuilder'))
const OtherListsReport = lazy(() => import('./OtherListsReport'))
const FleetAnalytics = lazy(() => import('./FleetAnalytics'))

type ReportTab = 'report-builder' | 'loss-record' | 'statement' | 'analytics'
/** 'other-lists' = the older builder, for the lists the new one does not have yet */
type Pane = ReportTab | 'other-lists'

const TABS: { id: ReportTab; label: string; icon: LucideIcon }[] = [
  { id: 'report-builder', label: 'Report Builder', icon: Table2 },
  { id: 'loss-record', label: 'Loss Record', icon: FileBarChart2 },
  { id: 'statement', label: 'Statement of Account', icon: Receipt },
  { id: 'analytics', label: 'Fleet Analytics', icon: BarChart2 }
]

export default function Reports({ subTab, subTabNonce }: SubTabProps = {}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const tabs = TABS.filter((t) =>
    hasPermission(t.id === 'analytics' ? 'analytics:view' : 'reports:view')
  )
  const [activeTab, setActiveTab] = useState<Pane>(tabs[0]?.id ?? 'report-builder')
  const [preset, setPreset] = useState<{ id: string; nonce: number }>()
  // The assured report is one of the builder's ready-made ones
  useRequestedSubTab<ReportTab | 'assured-report'>(
    subTab,
    subTabNonce,
    [
      ...tabs.map((t) => t.id),
      ...(hasPermission('reports:view') ? ['assured-report' as const] : [])
    ],
    (key) => {
      if (key === 'assured-report')
        setPreset((p) => ({ id: 'assureds', nonce: (p?.nonce || 0) + 1 }))
      setActiveTab(key === 'assured-report' ? 'report-builder' : key)
    }
  )

  return (
    <div className="fade-in page wide">
      <PageHeader
        icon={<FileBarChart2 size={26} />}
        title="Reports"
        subtitle="Build a list of anything, with your own columns, filters and totals."
      />

      <Tabs
        style={{ marginBottom: '24px' }}
        value={activeTab === 'other-lists' ? 'report-builder' : activeTab}
        onChange={setActiveTab}
        items={tabs.map((t) => ({ key: t.id, label: t.label, icon: <t.icon size={16} /> }))}
      />

      {/* Opened reports stay mounted: switching tabs keeps their filters and results */}
      <KeepAlive
        active={activeTab}
        panes={{
          'report-builder': () => (
            <Suspense fallback={<Spinner label="Loading..." />}>
              <ReportBuilder preset={preset} onOtherLists={() => setActiveTab('other-lists')} />
            </Suspense>
          ),
          'other-lists': () => (
            <Suspense fallback={<Spinner label="Loading..." />}>
              <button
                className="btn-ghost btn-sm"
                style={{ marginBottom: 12 }}
                onClick={() => setActiveTab('report-builder')}
              >
                <ArrowLeft size={14} /> Back to the Report Builder
              </button>
              <OtherListsReport />
            </Suspense>
          ),
          'loss-record': () => <LossRecordReport />,
          statement: () => <StatementReport />,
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
