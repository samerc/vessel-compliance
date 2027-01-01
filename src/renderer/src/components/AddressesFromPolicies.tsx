import { useEffect, useRef, useState } from 'react'
import { MapPin, RefreshCw } from 'lucide-react'
import {
  ADDRESS_MAX,
  type AddressReading,
  type AddressVessel
} from '../../../shared/policyAddresses'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { openAllVesselFolders } from '../utils/vesselFolders'
import { EmptyState, Modal, Spinner, TableWrap } from './ui'

interface Row {
  entityId: string
  name: string
  vessels: string[]
  address: string
  /** The file the address came from; '' = typed */
  paper: string
  on: boolean
  /** Other addresses the policies give for it */
  others: { address: string; paper: string }[]
  why: string
}

const WHY: Record<NonNullable<AddressReading['problem']>, string> = {
  'no-folder': 'the folder of the vessel is not known',
  'no-policy': 'no Word policy in the folder of the vessel',
  unreadable: 'the Word policy could not be read'
}
const AT_ONCE = 3
/** One vessel can be on a drive that is gone; so many in a row = the server is off */
const AWAY_STOPS = 6

/** The addresses of the insured companies that have none, read from the Word policies of their
 *  vessels. Nothing is saved before the user looked at them; the others can be typed here */
export default function AddressesFromPolicies({
  onClose
}: {
  /** `changed` = addresses were added */
  onClose: (changed: boolean) => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [done, setDone] = useState(0)
  const [total, setTotal] = useState(0)
  const [running, setRunning] = useState(true)
  const [away, setAway] = useState(false)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [run, setRun] = useState(0)
  const stop = useRef(false)

  useEffect(() => {
    let alive = true
    stop.current = false
    const change = (id: string, to: (r: Row) => Row): void =>
      setRows((list) => list && list.map((r) => (r.entityId === id ? to(r) : r)))

    const readAll = async (vessels: AddressVessel[]): Promise<void> => {
      const queue = [...vessels]
      const found = new Set<string>()
      let offline = false
      let awayInRow = 0
      const worker = async (): Promise<void> => {
        for (let v = queue.shift(); v && alive && !stop.current && !offline; v = queue.shift()) {
          // A company found on another vessel is not looked for again
          const left = v.companies.filter((c) => !found.has(c.id))
          let reading: AddressReading = { found: [] }
          if (left.length)
            try {
              reading = ok(
                await window.api.addressesRead(
                  v.vesselId,
                  left.map((c) => c.id)
                )
              )
            } catch {
              reading = { found: [], problem: 'unreadable' }
            }
          if (!alive) return
          if (left.length) awayInRow = reading.away ? awayInRow + 1 : 0
          if (awayInRow >= AWAY_STOPS) {
            offline = true
            setAway(true)
            return
          }
          for (const c of left) {
            const mine = reading.found.filter((f) => f.entityId === c.id)
            if (mine.length && !found.has(c.id)) {
              found.add(c.id)
              const [first, ...others] = mine
              change(c.id, (r) =>
                // Typed meanwhile: that one stays
                r.address
                  ? r
                  : { ...r, address: first.address, paper: first.paper, on: !others.length, others }
              )
            } else
              change(c.id, (r) => ({
                ...r,
                why: reading.away
                  ? 'the folder of the vessel cannot be reached'
                  : reading.problem
                    ? WHY[reading.problem]
                    : 'not named with an address in the policy'
              }))
          }
          setDone((n) => n + 1)
        }
      }
      await Promise.all(Array.from({ length: AT_ONCE }, worker))
      if (alive) setRunning(false)
    }

    window.api
      .addressesVessels()
      .then(ok)
      .then((vessels) => {
        if (!alive) return
        const list = new Map<string, Row>()
        for (const v of vessels)
          for (const c of v.companies) {
            const r = list.get(c.id)
            if (r) r.vessels.push(v.vesselName)
            else
              list.set(c.id, {
                entityId: c.id,
                name: c.name,
                vessels: [v.vesselName],
                address: '',
                paper: '',
                on: false,
                others: [],
                why: ''
              })
          }
        // Read again: what was found or typed before stays
        setRows((old) =>
          [...list.values()].map(
            (r) => old?.find((o) => o.entityId === r.entityId && o.address) || r
          )
        )
        setTotal(vessels.length)
        return readAll(vessels)
      })
      .catch((e) => {
        if (!alive) return
        setRunning(false)
        setRows((r) => r || [])
        showError((e instanceof Error && e.message) || 'The companies could not be loaded')
      })
    return () => {
      alive = false
    }
  }, [run, showError])

  const set = (id: string, to: Partial<Row>): void =>
    setRows((list) => list && list.map((r) => (r.entityId === id ? { ...r, ...to } : r)))

  const q = search.trim().toLowerCase()
  const shown = (rows || []).filter(
    (r) => !q || `${r.name} ${r.vessels.join(' ')}`.toLowerCase().includes(q)
  )
  const withAddress = shown.filter((r) => r.paper)
  const without = shown.filter((r) => !r.paper)
  const noFolder = (rows || []).filter((r) => r.why === WHY['no-folder'] && !r.address).length
  const ticked = (rows || []).filter((r) => r.on && r.address.trim())

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const res = await window.api.addressesSave(
        ticked.map((r) => ({
          entityId: r.entityId,
          address: r.address.trim(),
          paper: r.paper || undefined
        }))
      )
      showSuccess(
        `${res.saved} address${res.saved === 1 ? '' : 'es'} added` +
          (res.skipped ? `, ${res.skipped} left as they are: added by someone else meanwhile` : '')
      )
      onClose(true)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The addresses were not saved')
      setSaving(false)
    }
  }

  const line = (r: Row): React.JSX.Element => (
    <tr key={r.entityId}>
      <td style={{ width: '36px' }}>
        <input
          type="checkbox"
          aria-label={`Add the address of ${r.name}`}
          checked={r.on && !!r.address.trim()}
          disabled={!r.address.trim()}
          title={r.address.trim() ? undefined : 'Type the address first'}
          onChange={(e) => set(r.entityId, { on: e.target.checked })}
        />
      </td>
      <td style={{ width: '32%' }}>
        <div style={{ fontWeight: 600 }}>{r.name}</div>
        <div className="muted" style={{ fontSize: '0.76rem' }} title={r.vessels.join(', ')}>
          {r.vessels.slice(0, 2).join(', ')}
          {r.vessels.length > 2 ? ` and ${r.vessels.length - 2} more` : ''}
        </div>
      </td>
      <td>
        <textarea
          aria-label={`Address of ${r.name}`}
          rows={r.address.length > 75 ? 2 : 1}
          maxLength={ADDRESS_MAX}
          value={r.address}
          placeholder="Type the address"
          onChange={(e) =>
            set(r.entityId, { address: e.target.value, on: !!e.target.value.trim() })
          }
          style={{ width: '100%', resize: 'vertical' }}
        />
        <div className="muted" style={{ fontSize: '0.76rem' }}>
          {r.paper ? `From ${r.paper}` : r.why && `Not found: ${r.why}`}
        </div>
        {r.others.map((o) => (
          <div key={o.address} style={{ fontSize: '0.8rem', marginTop: '4px' }}>
            <span style={{ color: 'var(--warning)' }}>Another policy says: </span>
            {o.address} <span className="muted">({o.paper})</span>{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() =>
                set(r.entityId, {
                  address: o.address,
                  paper: o.paper,
                  on: true,
                  others: [
                    ...r.others.filter((x) => x !== o),
                    { address: r.address, paper: r.paper }
                  ]
                })
              }
            >
              Use this one
            </button>
          </div>
        ))}
      </td>
    </tr>
  )

  const part = (title: string, list: Row[]): React.ReactNode =>
    list.length > 0 && (
      <>
        <h4 style={{ margin: '14px 0 6px' }}>
          {title} ({list.length})
        </h4>
        <TableWrap>
          <table className="data-table">
            <tbody>{list.map(line)}</tbody>
          </table>
        </TableWrap>
      </>
    )

  return (
    <Modal
      title="Addresses from the policies"
      icon={<MapPin size={18} />}
      onClose={() => onClose(false)}
      width={920}
      guard
      footer={
        <>
          <button className="btn-secondary" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={saving || ticked.length === 0}
            title={ticked.length ? undefined : 'Tick the addresses to add first'}
            onClick={() => void save()}
          >
            {saving
              ? 'Saving...'
              : `Add ${ticked.length || ''} address${ticked.length === 1 ? '' : 'es'}`.replace(
                  '  ',
                  ' '
                )}
          </button>
        </>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        The insured companies without an address, with the one written in the Word policies of their
        vessels. Look at each one: it will print on the next quotations and policies. Nothing is
        added before you press the button.
      </p>
      {rows === null ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState compact title="Every insured company has an address" />
      ) : (
        <>
          <div
            role="status"
            style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}
          >
            {running && (
              <>
                <progress value={done} max={total || 1} />
                <span>
                  {done} of {total} vessels read
                </span>
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    stop.current = true
                    setRunning(false)
                  }}
                >
                  Stop reading
                </button>
              </>
            )}
            {!running && (done < total || noFolder > 0) && (
              <>
                <span style={{ color: away ? 'var(--warning)' : undefined }}>
                  {away
                    ? `The server with the policies cannot be reached: ${done} of ${total} vessels read. You can still type an address.`
                    : done < total
                      ? `Stopped after ${done} of ${total} vessels.`
                      : `${total} vessels read.`}
                </span>
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    setAway(false)
                    setDone(0)
                    setRunning(true)
                    setRun((n) => n + 1)
                  }}
                >
                  <RefreshCw size={13} /> Read again
                </button>
              </>
            )}
            <span style={{ flex: 1 }} />
            <input
              type="search"
              placeholder="Search a company or vessel"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '230px' }}
            />
          </div>
          {!running && noFolder > 0 && hasPermission('documents:upload') && (
            <p style={{ margin: '10px 0 0' }}>
              {noFolder} could not be looked for: the folder of the vessel is not known.{' '}
              <button
                type="button"
                className="link-btn"
                title="Opens in front of this window. Press Read again after it"
                onClick={openAllVesselFolders}
              >
                Set the folders of all vessels
              </button>
            </p>
          )}
          {part('Found', withAddress)}
          {part(running ? 'Not found yet' : 'Not found', without)}
        </>
      )}
    </Modal>
  )
}
