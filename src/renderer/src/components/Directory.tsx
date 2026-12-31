import { useEffect, useState } from 'react'
import { useRequestedSubTab, SubTabProps } from '../utils/useRequestedSubTab'
import { Users, ClipboardList, Flag, BookOpen, Handshake } from 'lucide-react'
import Brokers from './Brokers'
import EntityDirectory from './EntityDirectory'
import SurveyorDirectory from './SurveyorDirectory'
import FlagStateDirectory from './FlagStateDirectory'
import DynamicAddressBook from './DynamicAddressBook'
import { PageHeader, Tabs } from './ui'

/** The broker's page a vessel was opened from ('' = the list of the brokers) */
let lastBroker: string | null = null

interface DirectoryProps extends SubTabProps {
  onNavigateToVessel?: (vesselId: string) => void
  initialEntityId?: string | null
  onInitialEntityConsumed?: () => void
  openCreate?: boolean
  onCreateConsumed?: () => void
}

export default function Directory({
  onNavigateToVessel,
  initialEntityId,
  onInitialEntityConsumed,
  openCreate,
  onCreateConsumed,
  subTab,
  subTabNonce
}: DirectoryProps): React.JSX.Element {
  const [activeView, setActiveView] = useState<
    'entities' | 'brokers' | 'surveyors' | 'flag-states' | 'address-book'
  >(lastBroker !== null && !initialEntityId && !openCreate ? 'brokers' : 'entities')
  const [brokerId, setBrokerId] = useState<string | null>(
    initialEntityId || openCreate ? null : lastBroker || null
  )
  // Back from a vessel of a broker's page: that page again, once
  useEffect(() => {
    lastBroker = null
  }, [])
  // A record asked for (search, a link) is looked up in the entities, whatever tab was open
  const [asked, setAsked] = useState(initialEntityId ?? null)
  if ((initialEntityId ?? null) !== asked) {
    setAsked(initialEntityId ?? null)
    if (initialEntityId) setActiveView('entities')
  }
  useEffect(() => {
    if (activeView !== 'brokers') return
    const leaving = (e: Event): void => {
      if ((e as CustomEvent).detail?.type !== 'entity') lastBroker = brokerId || ''
    }
    window.addEventListener('app-open-record', leaving, true)
    return () => window.removeEventListener('app-open-record', leaving, true)
  }, [activeView, brokerId])
  useRequestedSubTab(
    subTab,
    subTabNonce,
    ['entities', 'brokers', 'surveyors', 'flag-states', 'address-book'] as const,
    setActiveView
  )

  return (
    <div className="fade-in page wide">
      <PageHeader
        icon={<BookOpen size={26} />}
        title="Directory"
        subtitle="Entities, brokers, surveyors, flag states, and the contact address book."
      />
      <Tabs
        style={{ marginBottom: '24px' }}
        value={activeView}
        onChange={setActiveView}
        items={[
          { key: 'entities', label: 'Entities', icon: <Users size={16} /> },
          { key: 'brokers', label: 'Brokers', icon: <Handshake size={16} /> },
          { key: 'surveyors', label: 'Surveyors', icon: <ClipboardList size={16} /> },
          { key: 'flag-states', label: 'Flag States', icon: <Flag size={16} /> },
          { key: 'address-book', label: 'Address Book', icon: <BookOpen size={16} /> }
        ]}
      />

      {/* Active view content */}
      {activeView === 'entities' && (
        <EntityDirectory
          initialEntityId={initialEntityId}
          onInitialEntityConsumed={onInitialEntityConsumed}
          openCreate={openCreate}
          onCreateConsumed={onCreateConsumed}
          onOpenBroker={(id) => {
            setBrokerId(id)
            setActiveView('brokers')
          }}
        />
      )}
      {activeView === 'brokers' && <Brokers openId={brokerId} onOpen={setBrokerId} />}
      {activeView === 'surveyors' && <SurveyorDirectory />}
      {activeView === 'flag-states' && (
        <FlagStateDirectory onNavigateToVessel={onNavigateToVessel} />
      )}
      {activeView === 'address-book' && <DynamicAddressBook />}
    </div>
  )
}
