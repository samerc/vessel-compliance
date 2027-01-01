import { useCallback, useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import type { FolderMove } from '../../../shared/movedFiles'
import type { VesselFolderKind, VesselFolders } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { asArray, ok } from '../utils/ipc'
import { formatDate } from '../utils/dateUtils'
import { openAllVesselFolders } from '../utils/vesselFolders'
import { Modal, Spinner } from './ui'

const ROWS = [
  {
    kind: 'documents',
    label: 'Documents folder',
    hint: 'New documents are moved here. The year is the one the active policy started in: pick the vessel folder once.',
    permission: 'documents:upload'
  },
  {
    kind: 'policies',
    label: 'Policy folder',
    hint: 'The vessel folder: the app makes the year folders (2026, 2027...) of its policies in it.',
    permission: 'policies:manage'
  }
] as const

const errText = (e: unknown, other: string): string => (e instanceof Error && e.message) || other

/** Where the app files a vessel's papers: seen, opened and changed here */
export default function VesselFoldersModal({
  vessel,
  onMovesChanged,
  onClose
}: {
  vessel: { id: string; name: string }
  onMovesChanged: () => void
  onClose: () => void
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const { showError, showSuccess } = useToast()
  const [folders, setFolders] = useState<VesselFolders | null>(null)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [moves, setMoves] = useState<FolderMove[]>([])

  const load = useCallback(
    (): Promise<void> =>
      window.api
        .getVesselFolders(vessel.id)
        .then((r) => setFolders(ok(r)))
        .catch((e) => setFailed(errText(e, 'Could not read the folders'))),
    [vessel.id]
  )
  const loadMoves = useCallback(
    (): Promise<void> =>
      window.api
        .movedFilesList({ kind: 'vessel', id: vessel.id })
        .then((r) => setMoves(asArray(r)))
        .catch(() => {}),
    [vessel.id]
  )
  useEffect(() => {
    void load()
    void loadMoves()
  }, [load, loadMoves])

  const putBack = async (m: FolderMove): Promise<void> => {
    setBusy(true)
    try {
      await window.api.movedFilesRestore(m.id)
      showSuccess('The old place is in the records again')
      onMovesChanged()
      await Promise.all([load(), loadMoves()])
    } catch (e) {
      showError(errText(e, 'It was not put back'))
    } finally {
      setBusy(false)
    }
  }

  const change = async (kind: VesselFolderKind): Promise<void> => {
    const at = folders?.[kind].folder || folders?.documents.folder || folders?.policies.folder
    const dir = await window.api.dialogOpenFolder(at || undefined)
    if (!dir || typeof dir !== 'string') return
    setBusy(true)
    try {
      await window.api.setVesselFolder(vessel.id, kind, dir)
      showSuccess('Folder changed')
      await load()
    } catch (e) {
      showError(errText(e, 'The folder was not changed'))
    } finally {
      setBusy(false)
    }
  }
  const open = async (kind: VesselFolderKind): Promise<void> => {
    try {
      ok(await window.api.openVesselFolder(vessel.id, kind))
    } catch (e) {
      showError(errText(e, 'Could not open the folder'))
    }
  }

  return (
    <Modal title={`Folders of ${vessel.name}`} onClose={onClose} width={620}>
      {failed ? (
        <p style={{ color: 'var(--danger)' }}>{failed}</p>
      ) : !folders ? (
        <Spinner />
      ) : (
        ROWS.map(({ kind, label, hint, permission }) => {
          const { folder, exists, willBeMade } = folders[kind]
          return (
            <div key={kind} style={{ marginBottom: 18 }}>
              <strong>{label}</strong>
              <div className="muted" style={{ fontSize: '0.8rem' }}>
                {hint}
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  marginTop: 6
                }}
              >
                <span style={{ flex: 1, minWidth: 200, overflowWrap: 'anywhere' }}>
                  {folder || <span className="muted">Not set: asked the first time</span>}
                  {folder &&
                    !exists &&
                    (kind === 'documents' && willBeMade ? (
                      <span className="muted"> (made with the first document)</span>
                    ) : (
                      <span style={{ color: 'var(--danger)' }}> (not found)</span>
                    ))}
                </span>
                {folder && exists && (
                  <button className="btn-ghost btn-sm" onClick={() => void open(kind)}>
                    <FolderOpen size={14} /> Open
                  </button>
                )}
                {hasPermission(permission) && (
                  <button
                    className="btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void change(kind)}
                  >
                    {folder ? 'Change...' : 'Choose...'}
                  </button>
                )}
              </div>
            </div>
          )
        })
      )}
      <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>
        A change is for the next files. Files already filed stay where they are.
      </p>
      {moves.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <strong>Moved outside the app</strong>
          {moves.map((m) => (
            <div key={m.id} className="moved-files-row">
              <div className="moved-files-path">
                {m.to}
                <div className="muted">
                  {formatDate(m.at.slice(0, 10))}, before: {m.from}
                </div>
              </div>
              {hasPermission('documents:upload') && (
                <div>
                  <button
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    title={busy ? 'One moment' : undefined}
                    onClick={() => void putBack(m)}
                  >
                    Undo
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {hasPermission('policies:manage') && hasPermission('documents:upload') && (
        <p style={{ margin: '10px 0 0' }}>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              onClose()
              openAllVesselFolders()
            }}
          >
            Set the folders of all vessels in one go
          </button>
        </p>
      )}
    </Modal>
  )
}
