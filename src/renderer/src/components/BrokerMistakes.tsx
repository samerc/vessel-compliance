import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, CheckCircle2 } from 'lucide-react'
import type { BrokerMistake } from '../../../shared/brokers'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { ok } from '../utils/ipc'
import { EmptyState, Modal, Spinner } from './ui'

const keyOf = (m: BrokerMistake): string => `${m.kind}:${m.id}`
const plural = (n: number): string => `${n} ${n === 1 ? 'entry' : 'entries'}`

/**
 * Policies and quotations entered as "broker" with a company that is not one, by company: made
 * direct one by one or together. Nothing changes by itself, and a change can be undone.
 */
export default function BrokerMistakes({
  onClose,
  onChanged
}: {
  onClose: () => void
  onChanged: () => void
}): React.JSX.Element {
  const { showError, showUndo } = useToast()
  const { hasPermission } = useAuth()
  const [list, setList] = useState<BrokerMistake[] | null>(null)
  const [past, setPast] = useState(false)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      setList(ok(await window.api.brokersMistakes()))
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The list could not be read')
      setList([])
    }
  }, [showError])
  useEffect(() => {
    const run = async (): Promise<void> => load()
    void run()
  }, [load])

  const denied = (m: BrokerMistake): string | null =>
    m.fixed ||
    (hasPermission(m.kind === 'policy' ? 'policies:manage' : 'quotations:edit')
      ? null
      : `You do not have the right to change ${m.kind === 'policy' ? 'policies' : 'quotations'}`)
  const shown = useMemo(() => (list || []).filter((m) => past || m.current), [list, past])
  const pastCount = (list || []).filter((m) => !m.current).length
  const companies = useMemo(() => {
    const by = new Map<string, BrokerMistake[]>()
    for (const m of shown) by.set(m.entityId, [...(by.get(m.entityId) || []), m])
    return [...by.values()].sort((a, b) => a[0].entityName.localeCompare(b[0].entityName))
  }, [shown])
  const tick = (items: BrokerMistake[], on: boolean): void =>
    setTicked((prev) => {
      const next = new Set(prev)
      for (const m of items) {
        if (on && !denied(m)) next.add(keyOf(m))
        else next.delete(keyOf(m))
      }
      return next
    })
  // Only what is on the screen is changed
  const free = shown.filter((m) => !denied(m))
  const chosen = shown.filter((m) => ticked.has(keyOf(m)))

  const makeDirect = async (items: BrokerMistake[]): Promise<void> => {
    setSaving(true)
    try {
      const before = await window.api.brokersSetCustomerType(
        items.map((m) => ({ kind: m.kind, id: m.id, customerType: 'direct' }))
      )
      setTicked(new Set())
      await load()
      onChanged()
      const done = before.filter((b) => items.some((m) => m.kind === b.kind && m.id === b.id))
      showUndo(`${plural(done.length)} changed to direct client`, async () => {
        await window.api.brokersSetCustomerType(before)
        await load()
        onChanged()
      })
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Nothing was changed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Entered as broker, but not a broker"
      onClose={onClose}
      width={860}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Close
          </button>
          <button
            className="btn-primary"
            disabled={!chosen.length || saving}
            title={!chosen.length ? 'Tick the ones to change first' : undefined}
            onClick={() => void makeDirect(chosen)}
          >
            {saving ? 'Changing...' : `Change ${chosen.length || ''} to direct client`}
          </button>
        </>
      }
    >
      <p className="field-hint" style={{ margin: '0 0 12px' }}>
        These name a company that is not one of your brokers. As a direct client it is not printed
        as c/o. If one of them is a broker, tick it in Choose the brokers instead.
      </p>
      {!list ? (
        <Spinner size={18} label="Reading the policies..." />
      ) : (
        <>
          {!companies.length && (
            <EmptyState
              compact
              icon={<CheckCircle2 size={24} />}
              title={pastCount ? 'Nothing active is left to change' : 'Nothing to change'}
            />
          )}
          {companies.length > 1 && (
            <label className="broker-mistakes-head">
              <input
                type="checkbox"
                checked={!!free.length && chosen.length === free.length}
                disabled={!free.length}
                ref={(el) => {
                  if (el) el.indeterminate = chosen.length > 0 && chosen.length < free.length
                }}
                onChange={(e) => tick(shown, e.target.checked)}
              />
              All of them <span className="muted">{shown.length}</span>
            </label>
          )}
          {companies.map((items) => {
            const free = items.filter((m) => !denied(m))
            const on = free.filter((m) => ticked.has(keyOf(m))).length
            return (
              <section key={items[0].entityId} className="broker-mistakes">
                <label className="broker-mistakes-head">
                  <input
                    type="checkbox"
                    aria-label={`All of ${items[0].entityName}`}
                    disabled={!free.length}
                    checked={!!free.length && on === free.length}
                    ref={(el) => {
                      if (el) el.indeterminate = on > 0 && on < free.length
                    }}
                    onChange={(e) => tick(items, e.target.checked)}
                  />
                  <strong>{items[0].entityName}</strong>
                  <span className="muted">{items.length}</span>
                </label>
                {items.map((m) => (
                  <div key={keyOf(m)} className="broker-mistakes-row">
                    <label title={denied(m) || undefined}>
                      <input
                        type="checkbox"
                        aria-label={`${m.vesselName} ${m.label}`}
                        disabled={!!denied(m)}
                        checked={ticked.has(keyOf(m))}
                        onChange={(e) => tick([m], e.target.checked)}
                      />
                      <span>
                        {m.vesselName && <strong>{m.vesselName}</strong>} {m.label}
                        {m.end && <span className="muted"> · to {formatDate(m.end)}</span>}
                        {denied(m) && <span className="muted"> · {denied(m)}</span>}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="btn-ghost btn-sm btn-icon"
                      title={`Open the ${m.open.type}`}
                      onClick={() => {
                        onClose()
                        window.dispatchEvent(new CustomEvent('app-open-record', { detail: m.open }))
                      }}
                    >
                      <ArrowUpRight size={14} />
                    </button>
                  </div>
                ))}
              </section>
            )
          })}
          {pastCount > 0 && (
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPast(!past)}>
              {past ? 'Hide' : 'Show'} {pastCount} expired or cancelled
            </button>
          )}
        </>
      )}
    </Modal>
  )
}
