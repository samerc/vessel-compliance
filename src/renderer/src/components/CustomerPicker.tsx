import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Plus } from 'lucide-react'
import type { Entity } from '../../../shared/types'
import type { EntityType } from '../../../shared/entityTypes'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { asArray } from '../utils/ipc'
import BrokerChooser from './BrokerChooser'
import { CaseToggleBtn } from './CaseToggle'
import { Combobox, defaultComboFilter, SegmentedControl } from './ui'

export interface CustomerChoice {
  id: string
  name: string
  type: 'broker' | 'direct' | ''
}

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Who places a policy or a quotation: a broker (only the brokers of the Directory are offered) or
 * the client itself. A company that is not a broker can still be taken: a line says so, with both
 * ways to put it right.
 */
export default function CustomerPicker({
  entities: given,
  value,
  onChange,
  onEntity,
  freeText = false
}: {
  entities: Entity[]
  value: CustomerChoice
  onChange: (v: CustomerChoice) => void
  /** Added to the Directory, or made a broker, from here */
  onEntity?: (e: Entity) => void
  /** The name may be of nobody in the Directory (quotations); saved on leaving the field */
  freeText?: boolean
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const [own, setOwn] = useState<Entity[]>([])
  const [typed, setTyped] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [usedBefore, setUsedBefore] = useState<Set<string> | null>(null)
  const entities = useMemo(
    () =>
      [...given.filter((e) => !own.some((o) => o.id === e.id)), ...own].sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    [given, own]
  )
  const chosen = entities.some((e) => e.type === 'broker')
  const nobodyYet = given.length > 0 && !chosen

  // Until the brokers are chosen: the companies used as one so far
  useEffect(() => {
    if (!nobodyYet) return
    let left = false
    window.api
      .brokersCandidates()
      .then((r) => !left && setUsedBefore(new Set(asArray(r).map((c) => c.id))))
      .catch(() => {})
    return () => {
      left = true
    }
  }, [nobodyYet])

  const isBroker = (e: Entity): boolean => (chosen ? e.type === 'broker' : !!usedBefore?.has(e.id))
  const current = entities.find((e) => e.id === value.id)
  const offered = value.type === 'broker' ? entities.filter(isBroker) : entities

  const pick = (e: Entity): void => {
    setTyped(null)
    onChange({ id: e.id, name: e.name, type: value.type || (isBroker(e) ? 'broker' : 'direct') })
  }
  const keep = (e: Entity): void => {
    setOwn((prev) => [...prev.filter((o) => o.id !== e.id), e])
    onEntity?.(e)
  }
  const add = async (
    name: string,
    type: EntityType = value.type === 'broker' ? 'broker' : 'company'
  ): Promise<void> => {
    setWorking(true)
    try {
      const scan = await OfacService.checkNewRecord(name)
      if (scan.warning) showError(scan.warning)
      const created = await window.api.addEntity({ name, type, ...scan.fields })
      keep(created)
      setTyped(null)
      onChange({
        id: created.id,
        name: created.name,
        type: type === 'broker' ? 'broker' : 'direct'
      })
      if (scan.result?.matchFound)
        showError(
          `${name} was added to the Directory, but the sanctions check found possible matches: review it in the Directory`
        )
      else showSuccess(`${name} added to the Directory${type === 'broker' ? ' as a broker' : ''}`)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'It was not added to the Directory')
    } finally {
      setWorking(false)
    }
  }
  const makeBroker = async (e: Entity): Promise<void> => {
    setWorking(true)
    try {
      await window.api.brokersSet([e.id], true)
      keep({ ...e, type: 'broker' })
      showSuccess(`${e.name} is now a broker`)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'It was not changed')
    } finally {
      setWorking(false)
    }
  }
  const leave = (text: string): void => {
    setTyped(null)
    if (!freeText || text === value.name) return
    const e = entities.find((x) => sameName(x.name, text))
    onChange({
      id: e?.id || '',
      name: text,
      type: value.type || (e ? (isBroker(e) ? 'broker' : 'direct') : '')
    })
  }

  // A typed name kept as text: offered as a record, so it is there for the policy too
  const loose = freeText && !value.id && typed === null && given.length > 0 ? value.name.trim() : ''
  const known = loose ? entities.find((e) => sameName(e.name, loose)) : undefined
  const notBroker = value.type === 'broker' && chosen && current && current.type !== 'broker'
  const isOne = value.type === 'direct' && current?.type === 'broker'

  return (
    <div style={{ display: 'grid', gap: '8px' }}>
      <div>
        <SegmentedControl
          value={value.type}
          onChange={(type) => onChange({ ...value, type })}
          items={[
            { key: 'broker', label: 'Through a broker' },
            { key: 'direct', label: 'Direct client' }
          ]}
        />
      </div>
      <div style={{ position: 'relative' }}>
        <Combobox
          inputStyle={freeText && value.name && !value.id ? { paddingRight: '44px' } : undefined}
          aria-label={value.type === 'direct' ? 'Customer' : 'Broker'}
          placeholder={
            value.type === 'broker'
              ? 'Search the brokers...'
              : `Search the Directory${freeText ? ' or type a name' : ''}...`
          }
          value={typed ?? (current?.name || value.name)}
          onInputChange={setTyped}
          onFocus={() => {
            if (!freeText) setTyped('')
          }}
          onBlur={leave}
          autoHighlight={!freeText}
          options={freeText ? offered : [{ id: '', name: 'None' } as Entity, ...offered]}
          filter={(list, q) =>
            q.trim()
              ? defaultComboFilter(
                  list.filter((e) => e.id),
                  q,
                  (e) => e.name
                )
              : list
          }
          getKey={(e) => e.id || 'none'}
          getLabel={(e) => e.name}
          onSelect={(e) => {
            if (e.id) return pick(e)
            setTyped(null)
            onChange({ id: '', name: '', type: '' })
          }}
          emptyText={value.type === 'broker' ? 'No broker with this name' : 'No matches'}
          footer={(q, close) => {
            const name = q.trim()
            if (!name) return null
            const others =
              value.type === 'broker'
                ? defaultComboFilter(
                    entities.filter((e) => !isBroker(e)),
                    name,
                    (e) => e.name
                  ).slice(0, 3)
                : []
            const known = entities.some((e) => sameName(e.name, name))
            if (!others.length && (known || !hasPermission('entities:create'))) return null
            return (
              <>
                {others.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ width: '100%', justifyContent: 'flex-start' }}
                    onClick={() => {
                      close()
                      pick(e)
                    }}
                  >
                    {e.name} <span className="muted">in the Directory, not a broker</span>
                  </button>
                ))}
                {!known && hasPermission('entities:create') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ width: '100%', justifyContent: 'flex-start' }}
                    disabled={working}
                    onClick={() => {
                      close()
                      void add(name)
                    }}
                  >
                    <Plus size={13} /> Add “{name}” as a new{' '}
                    {value.type === 'broker' ? 'broker' : 'company'}
                  </button>
                )}
              </>
            )
          }}
        />
        {freeText && !value.id && typed === null && (
          <CaseToggleBtn value={value.name} onChange={(name) => onChange({ ...value, name })} />
        )}
      </div>
      {loose && (
        <div className="picker-note" role="status">
          <span>
            {loose} is{' '}
            {known ? 'in the Directory: link it to its record.' : 'not in the Directory yet.'}
          </span>
          {known ? (
            <button type="button" className="btn-secondary btn-sm" onClick={() => pick(known)}>
              Link it
            </button>
          ) : hasPermission('entities:create') ? (
            <>
              {value.type !== 'direct' && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={working}
                  onClick={() => void add(loose, 'broker')}
                >
                  <Plus size={13} /> Create the broker
                </button>
              )}
              {value.type !== 'broker' && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={working}
                  onClick={() => void add(loose, 'company')}
                >
                  <Plus size={13} /> Create the client
                </button>
              )}
            </>
          ) : (
            <span className="muted">It is printed as typed.</span>
          )}
        </div>
      )}
      {(notBroker || isOne) && (
        <div className="picker-note" role="status">
          <AlertTriangle size={14} />
          <span>
            {current.name} {notBroker ? 'is not one of your brokers.' : 'is one of your brokers.'}
          </span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => onChange({ ...value, type: notBroker ? 'direct' : 'broker' })}
          >
            {notBroker ? 'Enter as direct client' : 'Enter as broker'}
          </button>
          {notBroker && current.type === 'company' && hasPermission('entities:edit') && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={working}
              onClick={() => void makeBroker(current)}
            >
              Make it a broker
            </button>
          )}
        </div>
      )}
      {nobodyYet && value.type === 'broker' && hasPermission('entities:edit') && (
        <div className="picker-note muted">
          <span>The brokers are not chosen yet: these are the companies used as one so far.</span>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setChoosing(true)}>
            Choose the brokers
          </button>
        </div>
      )}
      {choosing && (
        <BrokerChooser
          onClose={() => setChoosing(false)}
          onSaved={(ids) => {
            for (const e of entities) if (ids.includes(e.id)) keep({ ...e, type: 'broker' })
          }}
        />
      )}
    </div>
  )
}
