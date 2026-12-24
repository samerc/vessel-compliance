import { useState } from 'react'
import { ClipboardList, FileWarning, Bell } from 'lucide-react'
import { KeepAlive, PageHeader, Tabs } from './ui'
import { useRequestedSubTab, type SubTabProps } from '../utils/useRequestedSubTab'
import { useAuth } from '../contexts/AuthContext'
import SurveyFollowUp from './SurveyFollowUp'
import ConditionSurveyList from './ConditionSurveyList'
import ConditionSurveyReport from './ConditionSurveyReport'

type SurveyTab = 'due' | 'endorsements' | 'list'

interface Props extends SubTabProps {
  /** Opens a vessel: on its policies (warranty) or on one of its surveys */
  onNavigateToVessel: (
    vesselId: string,
    section: 'policies' | 'surveys',
    tab: string,
    surveyId?: string
  ) => void
}

/**
 * Everything about surveys on one page: the warranties to chase (as a list, or by month with
 * the PDF), the endorsements not sent yet and the surveys carried out
 */
export default function SurveysPage({
  onNavigateToVessel,
  subTab,
  subTabNonce
}: Props): React.JSX.Element {
  const { hasPermission } = useAuth()
  // Reports users without the survey permission only see the due-by-month report
  const canSurveys = hasPermission('surveys:view')
  const [tab, setTab] = useState<SurveyTab>('due')
  const [dueView, setDueView] = useState<'list' | 'month'>(canSurveys ? 'list' : 'month')
  const [counts, setCounts] = useState<{ due: number; endorsements: number } | null>(null)
  useRequestedSubTab(
    subTab,
    subTabNonce,
    ['due', 'month', 'endorsements', 'list'] as const,
    (k) => {
      if (k === 'month') {
        setTab('due')
        setDueView('month')
      } else if (canSurveys) {
        setTab(k)
        if (k === 'due') setDueView('list')
      }
    }
  )

  const openPolicy = (vesselId: string): void => onNavigateToVessel(vesselId, 'policies', tab)

  return (
    <div className="fade-in page wide">
      <PageHeader
        icon={<ClipboardList size={26} />}
        title="Surveys"
        subtitle="Survey warranties to follow up, endorsements to send and the surveys carried out."
      />
      <Tabs
        style={{ marginBottom: '16px' }}
        value={tab}
        onChange={setTab}
        items={[
          {
            key: 'due',
            label: 'Due',
            icon: <FileWarning size={15} />,
            count: counts?.due || undefined
          },
          {
            key: 'endorsements',
            label: 'Endorsements to send',
            icon: <Bell size={15} />,
            count: counts?.endorsements || undefined,
            hidden: !canSurveys
          },
          {
            key: 'list',
            label: 'Survey reports',
            icon: <ClipboardList size={15} />,
            hidden: !canSurveys
          }
        ]}
        trailing={
          tab === 'due' && canSurveys ? (
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                className={`chip${dueView === 'list' ? ' active' : ''}`}
                onClick={() => setDueView('list')}
              >
                List
              </button>
              <button
                className={`chip${dueView === 'month' ? ' active' : ''}`}
                onClick={() => setDueView('month')}
              >
                By month
              </button>
            </div>
          ) : undefined
        }
      />
      <KeepAlive
        active={tab === 'list' ? 'list' : tab === 'due' && dueView === 'month' ? 'month' : 'todo'}
        panes={{
          todo: () => (
            <SurveyFollowUp
              view={tab === 'endorsements' ? 'endorsements' : 'warranties'}
              onCounts={setCounts}
              onNavigateToVessel={openPolicy}
            />
          ),
          month: () => <ConditionSurveyReport />,
          list: () => (
            <ConditionSurveyList
              onNavigateToVessel={(vesselId, surveyId) =>
                onNavigateToVessel(vesselId, 'surveys', 'list', surveyId)
              }
            />
          )
        }}
      />
    </div>
  )
}
