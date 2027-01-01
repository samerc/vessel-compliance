import { useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, CheckCircle2, UserPlus } from 'lucide-react'
import type { PolicyClient, PolicyWithoutClient } from '../../../shared/policyClients'
import type { Entity } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { asArray, ok } from '../utils/ipc'
import { OPEN_POLICY_CLIENTS_EVENT, POLICY_CLIENTS_CHANGED_EVENT } from '../utils/policyClients'
import CustomerPicker, { type CustomerChoice } from './CustomerPicker'
import { EmptyState, Modal, Spinner } from './ui'

const errText = (e: unknown, other: string): string => (e instanceof Error && e.message) || other
const NOBODY: CustomerChoice = { id: '', name: '', type: '' }

/** The active policies entered without a broker or client, by vessel: one is taken from what the
 *  app knows, or chosen. Each choice is saved at once and can be undone */
function PoliciesWithoutClient({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { showError, showUndo } = useToast()
  const [list, setList] = useState<PolicyWithoutClient[] | null>(null)
  const [failed, setFailed] = useState('')
  const [entities, setEntities] = useState<Entity[]>([])
  const [search, setSearch] = useState('')
  const [picking, setPicking] = useState<string | null>(null)
  const [choice, setChoice] = useState<CustomerChoice>(NOBODY)
  const [apart, setApart] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      setList(ok(await window.api.policyClientsMissing()))
      setFailed('')
    } catch (err) {
      setFailed(errText(err, 'The list could not be read'))
    }
  }, [])
  useEffect(() => {
    const run = async (): Promise<void> => load()
    void run()
    window.api
      .getEntities()
      .then((r) => setEntities(asArray(r)))
      .catch(() => {})
  }, [load])

  const changed = async (): Promise<void> => {
    await load()
    window.dispatchEvent(new Event(POLICY_CLIENTS_CHANGED_EVENT))
  }
  const save = async (policies: PolicyWithoutClient[], client: PolicyClient): Promise<void> => {
    setSaving(true)
    try {
      const done = await window.api.policyClientsSet(
        policies.map((p) => ({ policyId: p.id, client }))
      )
      setPicking(null)
      await changed()
      if (!done.length) showError('Somebody else chose the client meanwhile: nothing was changed')
      else
        showUndo(`${client.name} is the client of ${policies[0].vesselName}`, async () => {
          await window.api.policyClientsSet(done.map((policyId) => ({ policyId, client: null })))
          await changed()
        })
    } catch (err) {
      showError(errText(err, 'The client was not saved'))
    } finally {
      setSaving(false)
    }
  }

  const q = search.trim().toLowerCase()
  const shown = (list || []).filter(
    (p) =>
      !q || `${p.vesselName} ${p.number || ''} ${p.clientFolder || ''}`.toLowerCase().includes(q)
  )
  // The policies of a vessel together: they nearly always have the same client
  const groups = new Map<string, PolicyWithoutClient[]>()
  for (const p of shown) {
    const key = p.docId || apart.has(p.vesselId) ? p.id : p.vesselId
    groups.set(key, [...(groups.get(key) || []), p])
  }

  const row = ([key, policies]: [string, PolicyWithoutClient[]]): React.JSX.Element => {
    const [first] = policies
    const known = policies
      .flatMap((p) => p.suggestions)
      .filter((s, i, all) => all.findIndex((x) => x.entityId === s.entityId) === i)
      .slice(0, 3)
    return (
      <section key={key} className="no-client">
        <div className="no-client-head">
          <div>
            <strong>{first.vesselName}</strong>{' '}
            {policies.map((p) => (
              <span key={p.id} className="muted">
                {p.typeName} {p.number}
                {p.end && ` to ${formatDate(p.end)}`}
                {p !== policies.at(-1) && ', '}
              </span>
            ))}
            {first.clientFolder && (
              <div className="muted" style={{ fontSize: '0.78rem' }}>
                Filed under {first.clientFolder}
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm btn-icon"
            title={first.docId ? 'Open the policy' : 'Open the vessel'}
            onClick={() => {
              onClose()
              window.dispatchEvent(
                new CustomEvent('app-open-record', {
                  detail: first.docId
                    ? { type: 'policy', id: first.docId }
                    : { type: 'vessel', id: first.vesselId, section: 'policies' }
                })
              )
            }}
          >
            <ArrowUpRight size={14} />
          </button>
        </div>
        {first.docId ? (
          <div className="muted" style={{ fontSize: '0.82rem' }}>
            Made in the app: open the policy and choose the client there.
          </div>
        ) : picking === key ? (
          <div style={{ display: 'grid', gap: '8px', maxWidth: '460px' }}>
            <CustomerPicker
              entities={entities}
              value={choice}
              onChange={setChoice}
              onEntity={(e) => setEntities((l) => [...l.filter((x) => x.id !== e.id), e])}
            />
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                className="btn-primary btn-sm"
                disabled={saving || !choice.id || !choice.type}
                title={choice.id ? undefined : 'Choose the broker or client first'}
                onClick={() =>
                  void save(policies, {
                    entityId: choice.id,
                    name: choice.name,
                    type: choice.type === 'broker' ? 'broker' : 'direct'
                  })
                }
              >
                Save
              </button>
              <button className="btn-secondary btn-sm" onClick={() => setPicking(null)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="no-client-choices">
            {known.map((s) => (
              <button
                key={s.entityId}
                type="button"
                className="btn-secondary btn-sm"
                disabled={saving}
                title={`Save ${s.name} as the ${s.type === 'broker' ? 'broker' : 'direct client'}`}
                onClick={() => void save(policies, s)}
              >
                {s.name}
                <span className="muted">
                  {s.type === 'broker' ? 'broker' : 'direct'}, {s.why}
                </span>
              </button>
            ))}
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={saving}
              onClick={() => {
                setChoice(NOBODY)
                setPicking(key)
              }}
            >
              {known.length ? 'Another...' : 'Choose...'}
            </button>
            {policies.length > 1 && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setApart((a) => new Set(a).add(first.vesselId))}
              >
                One by one
              </button>
            )}
          </div>
        )}
      </section>
    )
  }

  return (
    <Modal
      title="Policies without a client"
      icon={<UserPlus size={18} />}
      onClose={onClose}
      width={820}
      footer={
        <button className="btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <p className="field-hint" style={{ margin: '0 0 12px' }}>
        Active policies entered without their broker or client. Click who placed it: it is saved at
        once. You can stop at any time and go on later.
      </p>
      {failed ? (
        <EmptyState
          compact
          title={failed}
          action={
            <button className="btn-secondary btn-sm" onClick={() => void load()}>
              Try again
            </button>
          }
        />
      ) : !list ? (
        <Spinner size={18} label="Reading the policies..." />
      ) : !list.length ? (
        <EmptyState
          compact
          icon={<CheckCircle2 size={24} />}
          title="Every active policy has its broker or client"
        />
      ) : (
        <>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '8px' }}>
            <input
              type="search"
              placeholder="Search a vessel, number or folder"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '260px' }}
            />
            <span className="muted" role="status" style={{ fontSize: '0.82rem' }}>
              {list.length} polic{list.length === 1 ? 'y' : 'ies'} left
            </span>
          </div>
          {[...groups].map(row)}
          {!groups.size && <p className="muted">No vessel matches your search.</p>}
        </>
      )}
    </Modal>
  )
}

/** Opened from Home, Data Quality and the search */
export default function GlobalPolicyClients(): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError } = useToast()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onOpen = (): void => {
      if (hasPermission('policies:manage')) setOpen(true)
      else showError('Permission required: policies:manage')
    }
    window.addEventListener(OPEN_POLICY_CLIENTS_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_POLICY_CLIENTS_EVENT, onOpen)
  }, [hasPermission, showError])
  return open ? <PoliciesWithoutClient onClose={() => setOpen(false)} /> : null
}
