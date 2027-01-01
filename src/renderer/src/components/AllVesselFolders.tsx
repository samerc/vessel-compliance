import { useEffect, useRef, useState } from 'react'
import { FolderCheck, FolderOpen, RefreshCw } from 'lucide-react'
import type { VesselFolderRow } from '../../../shared/vesselFolderRows'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { EmptyState, Modal, Spinner, TableWrap } from './ui'

interface Row extends VesselFolderRow {
  /** The folder to set; '' = none yet */
  folder: string
  on: boolean
  /** Chosen with the window of Windows */
  own?: boolean
  error?: string
}

const toRow = (r: VesselFolderRow): Row => ({
  ...r,
  // Of several, the only one with its policy is marked; the user still has to tick it
  folder:
    r.options.length === 1 || (r.options[0]?.proven && !r.options[1].proven)
      ? r.options[0].folder
      : '',
  on: r.sure
})
const errText = (e: unknown, other: string): string => (e instanceof Error && e.message) || other

/** The folder of every vessel that has none, found from its documents or its name on the share,
 *  set for its policies and documents together. Nothing is set before the user looked at it */
export default function AllVesselFolders({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [done, setDone] = useState(0)
  const [away, setAway] = useState(false)
  const [failed, setFailed] = useState('')
  const [searching, setSearching] = useState(false)
  const [partly, setPartly] = useState(false)
  const [all, setAll] = useState(false)
  const [search, setSearch] = useState('')
  const [saved, setSaved] = useState<number | null>(null)
  const [run, setRun] = useState(0)
  const closed = useRef(false)

  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
    }
  }, [])

  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      const list = ok(await window.api.vesselFoldersList())
      if (!alive) return
      setDone(list.done)
      if (list.away) return setAway(true)
      setRows(list.rows.map(toRow))
      const left = list.rows.filter((r) => r.options.length === 0).map((r) => r.vesselId)
      if (!left.length) return
      setSearching(true)
      try {
        const more = ok(await window.api.vesselFoldersSearch(left))
        if (!alive) return
        const found = new Map(more.rows.map((r) => [r.vesselId, r]))
        setPartly(!more.complete)
        setRows(
          (now) =>
            now &&
            now.map((r) => {
              const f = found.get(r.vesselId)
              // Chosen by the user meanwhile: that one stays
              return f && !r.folder ? toRow(f) : r
            })
        )
      } catch (e) {
        if (alive) showError(errText(e, 'The folders could not be searched'))
      } finally {
        if (alive) setSearching(false)
      }
    }
    load().catch((e) => alive && setFailed(errText(e, 'The folders could not be read')))
    return () => {
      alive = false
    }
  }, [run, showError])

  const again = (): void => {
    setRows(null)
    setAway(false)
    setFailed('')
    setRun((n) => n + 1)
  }
  const set = (ids: string[], to: Partial<Row>): void =>
    setRows((list) => list && list.map((r) => (ids.includes(r.vesselId) ? { ...r, ...to } : r)))

  const choose = async (r: Row): Promise<void> => {
    try {
      const dir = await window.api.dialogOpenFolder(r.folder || r.options[0]?.folder || undefined)
      if (dir && typeof dir === 'string')
        set([r.vesselId], { folder: dir, on: true, own: true, error: undefined })
    } catch (e) {
      showError(errText(e, 'The folder could not be chosen'))
    }
  }

  const q = search.trim().toLowerCase()
  const inView = (r: Row): boolean => all || r.insured
  const shown = (rows || []).filter(
    (r) => inView(r) && (!q || `${r.vesselName} ${r.imo} ${r.folder}`.toLowerCase().includes(q))
  )
  const byName = (r: Row): boolean => r.note === 'found by its name only'
  const ready = shown.filter((r) => r.sure)
  const named = shown.filter((r) => !r.sure && byName(r))
  const check = shown.filter((r) => !r.sure && !byName(r) && r.options.length > 0)
  const none = shown.filter((r) => r.options.length === 0)
  const others = (rows || []).filter((r) => !r.insured).length
  const ticked = (rows || []).filter((r) => inView(r) && r.on && r.folder)

  const save = async (): Promise<void> => {
    const list = ticked
    const errors: string[] = []
    setSaved(0)
    let n = 0
    for (const r of list) {
      if (closed.current) return
      try {
        await window.api.vesselFoldersSave(r.vesselId, r.folder)
        n++
        setRows((now) => now && now.filter((x) => x.vesselId !== r.vesselId))
        setDone((d) => d + 1)
      } catch (e) {
        errors.push(r.vesselId)
        set([r.vesselId], { on: false, error: errText(e, 'It was not set') })
      }
      setSaved(n + errors.length)
    }
    setSaved(null)
    if (n) showSuccess(`The folder of ${n} vessel${n === 1 ? '' : 's'} is set`)
    if (errors.length)
      showError(`${errors.length} could not be set: the reason is beside the vessel`)
  }

  const line = (r: Row): React.JSX.Element => (
    <tr key={r.vesselId}>
      <td style={{ width: '36px' }}>
        <input
          type="checkbox"
          aria-label={`Set the folder of ${r.vesselName}`}
          checked={r.on && !!r.folder}
          disabled={!r.folder || saved !== null}
          title={r.folder ? undefined : 'Choose the folder first'}
          onChange={(e) => set([r.vesselId], { on: e.target.checked })}
        />
      </td>
      <td style={{ width: '24%' }}>
        <div style={{ fontWeight: 600 }}>{r.vesselName}</div>
        <div className="muted" style={{ fontSize: '0.76rem' }}>
          {r.imo ? `IMO ${r.imo}` : ''}
        </div>
      </td>
      <td style={{ overflowWrap: 'anywhere' }}>
        {r.own || r.options.length < 2
          ? r.folder || <span className="muted">No folder found</span>
          : r.options.map((o) => (
              <label key={o.folder} style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
                <input
                  type="radio"
                  name={`folder-${r.vesselId}`}
                  checked={r.folder === o.folder}
                  disabled={saved !== null}
                  onChange={() => set([r.vesselId], { folder: o.folder, on: true })}
                />
                <span>
                  {o.folder}{' '}
                  <span className="muted" style={{ fontSize: '0.78rem' }}>
                    (
                    {[
                      o.year ? `newest year ${o.year}` : 'no year folders',
                      o.files && `${o.files} document${o.files === 1 ? '' : 's'}`,
                      o.proven && 'its policy is in it'
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    )
                  </span>
                </span>
              </label>
            ))}
        {r.note && !r.own && !byName(r) && r.options.length < 2 && (
          <div style={{ fontSize: '0.78rem', color: 'var(--warning)' }}>{r.note}</div>
        )}
        {r.error && <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>{r.error}</div>}
      </td>
      <td style={{ width: '110px', textAlign: 'right' }}>
        <button
          className="btn-ghost btn-sm"
          disabled={saved !== null}
          onClick={() => void choose(r)}
        >
          {r.folder ? 'Change...' : 'Choose...'}
        </button>
      </td>
    </tr>
  )

  const part = (title: string, list: Row[], tickAll = false): React.ReactNode =>
    list.length > 0 && (
      <>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: '14px 0 6px' }}>
          <h4 style={{ margin: 0 }}>
            {title} ({list.length})
          </h4>
          {tickAll && (
            <button
              type="button"
              className="link-btn"
              disabled={saved !== null}
              onClick={() => {
                const on = !list.every((r) => r.on)
                set(
                  list.map((r) => r.vesselId),
                  { on }
                )
              }}
            >
              {list.every((r) => r.on) ? 'Untick all' : 'Tick all'}
            </button>
          )}
        </div>
        <TableWrap>
          <table className="data-table">
            <tbody>{list.map(line)}</tbody>
          </table>
        </TableWrap>
      </>
    )

  return (
    <Modal
      title="Folders of all vessels"
      icon={<FolderCheck size={18} />}
      onClose={onClose}
      width={980}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            {saved !== null ? 'Stop' : 'Close'}
          </button>
          <button
            className="btn-primary"
            disabled={saved !== null || ticked.length === 0}
            title={ticked.length ? undefined : 'Tick the vessels first'}
            onClick={() => void save()}
          >
            {saved !== null
              ? `Setting, ${saved} done...`
              : `Set the folder of ${ticked.length} vessel${ticked.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        The vessels without a folder yet. What you tick becomes the folder of the vessel for its
        policies and its documents. No file is moved, and a folder already set is not changed.
      </p>
      {away || failed ? (
        <EmptyState
          compact
          icon={<FolderOpen size={30} />}
          title={away ? 'The server with the vessel folders cannot be reached' : failed}
          text="Nothing was changed. Check the network, then try again."
          action={
            <button className="btn-secondary btn-sm" onClick={again}>
              <RefreshCw size={13} /> Try again
            </button>
          }
        />
      ) : rows === null ? (
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <Spinner /> Looking at the folders of the documents...
        </div>
      ) : rows.length === 0 ? (
        <EmptyState compact title="Every vessel has its folder" />
      ) : (
        <>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="search"
              placeholder="Search a vessel or folder"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '230px' }}
            />
            {others > 0 && (
              <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
                Also the {others} without an active policy
              </label>
            )}
            <span role="status" className="muted" style={{ fontSize: '0.82rem' }}>
              {searching
                ? 'Searching the server for the others by their name...'
                : partly
                  ? 'The search took too long: some folders may not be listed.'
                  : `${done} vessel${done === 1 ? ' has' : 's have'} both folders already`}
            </span>
          </div>
          {part('Ready', ready, true)}
          {part('Look at these', check)}
          {part('Found by their name only', named, true)}
          {part(searching ? 'Not found yet' : 'Not found', none)}
          {shown.length === 0 && (
            <p className="muted">
              {q
                ? 'No vessel matches your search.'
                : 'Every vessel with an active policy has its folder.'}
            </p>
          )}
        </>
      )}
    </Modal>
  )
}
