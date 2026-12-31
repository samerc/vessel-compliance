import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, Handshake, ListChecks, Pencil, Plus, Search } from 'lucide-react'
import type { BrokerDocProblem, BrokerRow } from '../../../shared/brokers'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { formatDate } from '../utils/dateUtils'
import { askedBrokerTab, brokerTabShown, type BrokerTab } from '../utils/brokerTab'
import { ok } from '../utils/ipc'
import BrokerChooser from './BrokerChooser'
import BrokerMistakes from './BrokerMistakes'
import { confirmDialog, promptDialog } from './DialogHost'
import EntityBusinessSection from './EntityBusinessSection'
import EntityEditPanel from './EntityEditPanel'
import EntityNotesHistory from './EntityNotesHistory'
import EntityVessels from './EntityVessels'
import { Badge, EmptyState, SanctionsBadge, Spinner, TableWrap, Tabs } from './ui'

const problemText = (p: BrokerDocProblem): string =>
  p.state === 'missing'
    ? `${p.name} missing`
    : `${p.name} ${p.state === 'expired' ? 'expired' : 'ends'} ${formatDate(p.expiry)}`

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

function DocBadges({ problems }: { problems: BrokerDocProblem[] }): React.JSX.Element {
  if (!problems.length) return <Badge tone="success">Complete</Badge>
  // Quiet: at the start every broker misses them
  const missing = problems.filter((p) => p.state === 'missing')
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '4px' }}>
      {problems
        .filter((p) => p.state !== 'missing')
        .map((p) => (
          <Badge key={p.name} tone={p.state === 'expiring' ? 'warning' : 'danger'}>
            {problemText(p)}
          </Badge>
        ))}
      {missing.length > 0 && (
        <Badge tone="neutral" title={missing.map((p) => p.name).join(', ')}>
          {missing.length === 1 ? problemText(missing[0]) : `${missing.length} missing`}
        </Badge>
      )}
    </span>
  )
}

/** Directory > Brokers: every broker with what is placed through it, and the page of one */
export default function Brokers({
  openId,
  onOpen
}: {
  /** The broker shown, or null for the list */
  openId: string | null
  onOpen: (id: string | null) => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('entities:edit')
  const [list, setList] = useState<BrokerRow[] | null>(null)
  const [wrong, setWrong] = useState(0)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<'choose' | 'wrong' | null>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      const [brokers, mistakes] = await Promise.all([
        window.api.brokersList(),
        window.api.brokersMistakes()
      ])
      setList(ok(brokers))
      setWrong(ok(mistakes).filter((m) => m.current).length)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The brokers could not be read')
      setList((l) => l || [])
    }
  }, [showError])
  useEffect(() => {
    const run = async (): Promise<void> => load()
    void run()
  }, [load])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (list || []).filter((b) => !q || b.name.toLowerCase().includes(q))
  }, [list, search])

  const add = async (): Promise<void> => {
    const name = (await promptDialog('Name of the broker', '', 'New broker', 'Add'))?.trim()
    if (!name) return
    try {
      const known = ok(await window.api.getEntities()).find(
        (e) => e.name.trim().toLowerCase() === name.toLowerCase()
      )
      if (known) {
        if (known.type === 'company') {
          const yes = await confirmDialog(`${known.name} is in the Directory. Make it a broker?`, {
            title: 'Already in the Directory',
            confirmLabel: 'Make it a broker'
          })
          if (!yes) return
          await window.api.brokersSet([known.id], true)
        } else if (known.type === 'person')
          return showError(`${known.name} is in the Directory as a person`)
        await load()
        return onOpen(known.id)
      }
      const scan = await OfacService.checkNewRecord(name)
      if (scan.warning) showError(scan.warning)
      const made = await window.api.addEntity({ name, type: 'broker', ...scan.fields })
      if (scan.result?.matchFound)
        showError(`${name} was added, but the sanctions check found possible matches: review it`)
      else showSuccess(`${name} added`)
      await load()
      onOpen(made.id)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The broker was not added')
    }
  }

  const dialogs = (
    <>
      {modal === 'choose' && (
        <BrokerChooser onClose={() => setModal(null)} onSaved={() => void load()} />
      )}
      {modal === 'wrong' && (
        <BrokerMistakes onClose={() => setModal(null)} onChanged={() => void load()} />
      )}
    </>
  )

  if (!list) return <Spinner size={18} label="Reading the brokers..." />

  const open = openId ? list.find((b) => b.id === openId) : null
  if (open)
    return <BrokerPage key={open.id} broker={open} onBack={() => onOpen(null)} onChanged={load} />

  if (!list.length)
    return (
      <>
        <EmptyState
          icon={<Handshake size={30} />}
          title="No broker chosen yet"
          text="Choose them once from the companies used as brokers so far. Their vessels, policies and documents are then here."
          action={
            canEdit ? (
              <button className="btn-primary" onClick={() => setModal('choose')}>
                <ListChecks size={16} /> Choose the brokers
              </button>
            ) : (
              <span className="muted">Someone who can edit entities has to choose them.</span>
            )
          }
        />
        {dialogs}
      </>
    )

  return (
    <>
      <div className="brokers-bar">
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '360px' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 11, top: 12, color: 'var(--text-secondary)' }}
          />
          <input
            type="text"
            aria-label="Search a broker"
            placeholder="Search a broker..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%', paddingLeft: '34px' }}
          />
        </div>
        <span style={{ flex: 1 }} />
        {canEdit && (
          <button className="btn-secondary" onClick={() => setModal('choose')}>
            <ListChecks size={15} /> Choose the brokers
          </button>
        )}
        {hasPermission('entities:create') && (
          <button className="btn-primary" onClick={() => void add()}>
            <Plus size={15} /> New broker
          </button>
        )}
      </div>
      {wrong > 0 && (
        <div className="picker-note" style={{ marginBottom: '14px' }}>
          <span>
            {wrong === 1
              ? '1 active policy or open quotation has as broker a company that is not on this list.'
              : `${wrong} active policies and open quotations have as broker a company that is not on this list.`}
          </span>
          <button className="btn-secondary btn-sm" onClick={() => setModal('wrong')}>
            Look at them
          </button>
        </div>
      )}
      <TableWrap>
        <table className="data-table">
          <thead>
            <tr>
              <th>Broker</th>
              <th className="num">Vessels</th>
              <th className="num" data-drop="1">
                Active policies
              </th>
              <th data-drop="2">Next to end</th>
              <th>Documents</th>
              <th data-drop="3">Sanctions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.id} className="clickable" onClick={() => onOpen(b.id)}>
                <td>
                  <strong>{b.name}</strong>
                  {b.identifier && <div className="muted">{b.identifier}</div>}
                </td>
                <td className="num">
                  {b.vessels}
                  {b.pastVessels > 0 && <div className="muted">{b.pastVessels} past</div>}
                </td>
                <td className="num">{b.policies}</td>
                <td>{formatDate(b.nextEnd) || '-'}</td>
                <td>
                  <DocBadges problems={b.docProblems} />
                </td>
                <td>
                  <SanctionsBadge status={b.ofacStatus} />
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No broker with this name
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </TableWrap>
      {dialogs}
    </>
  )
}

const sectionLabel: React.CSSProperties = {
  fontSize: '0.7rem',
  textTransform: 'uppercase',
  letterSpacing: '0.7px',
  color: 'var(--text-secondary)',
  fontWeight: 600
}

function BrokerPage({
  broker,
  onBack,
  onChanged
}: {
  broker: BrokerRow
  onBack: () => void
  onChanged: () => Promise<void>
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const [tab, setTab] = useState<BrokerTab>(askedBrokerTab)
  const [editing, setEditing] = useState(false)
  const [notes, setNotes] = useState<number | null>(null)

  useEffect(brokerTabShown, [])
  useEffect(() => {
    window.api
      .recentItemsAdd('entity', broker.id, broker.name, 'broker')
      .then(() => window.dispatchEvent(new Event('recent-item-added')))
      .catch(() => {})
  }, [broker.id, broker.name])

  return (
    <div className="broker-page">
      <button className="btn-ghost btn-sm" onClick={onBack}>
        <ChevronLeft size={15} /> All brokers
      </button>
      <div className="broker-head">
        <div>
          <h2>{broker.name}</h2>
          <div className="muted">
            {plural(broker.vessels, 'vessel')} ·{' '}
            {plural(broker.policies, 'active policy', 'active policies')}
            {broker.nextEnd && ` · next to end ${formatDate(broker.nextEnd)}`}
          </div>
        </div>
        <SanctionsBadge status={broker.ofacStatus} />
        <DocBadges problems={broker.docProblems} />
        <span style={{ flex: 1 }} />
        {hasPermission('entities:edit') && (
          <button
            className="btn-secondary"
            onClick={() => {
              setTab('profile')
              setEditing(true)
            }}
          >
            <Pencil size={14} /> Edit
          </button>
        )}
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        style={{ marginBottom: '16px' }}
        items={[
          { key: 'vessels', label: 'Vessels' },
          { key: 'business', label: 'Renewals, quotations and policies' },
          { key: 'profile', label: 'Documents and address' },
          { key: 'notes', label: 'Notes & history', count: notes || undefined }
        ]}
      />
      <div className="glass-card" style={{ padding: tab === 'vessels' ? '16px 20px' : 0 }}>
        {tab === 'vessels' && <EntityVessels entityId={broker.id} broker />}
        {tab === 'business' && (
          <EntityBusinessSection
            entityId={broker.id}
            sectionLabel={sectionLabel}
            alwaysOpen
            broker
          />
        )}
        {tab === 'profile' && (
          <EntityEditPanel
            entityId={broker.id}
            canManage={hasPermission('entities:edit')}
            onChanged={() => void onChanged()}
            editing={editing}
            onEditingChange={setEditing}
            hideBusiness
          />
        )}
        {tab === 'notes' && (
          <EntityNotesHistory
            entityId={broker.id}
            canAdd={hasPermission('entities:edit')}
            onCountChange={setNotes}
          />
        )}
      </div>
    </div>
  )
}
