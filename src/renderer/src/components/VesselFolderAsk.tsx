import { useEffect, useState } from 'react'
import { FolderOpen, FolderPlus, Loader2 } from 'lucide-react'
import type { VesselFolderIdeas } from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { inFolder } from '../utils/vesselFolder'
import { EmptyState } from './ui'

/**
 * A vessel without a folder: the one with its name is offered, or a new one in its client's folder
 */
export default function VesselFolderAsk({
  vessel,
  suggested,
  error,
  onChoose,
  onUse
}: {
  vessel: { id: string; name: string }
  /** Where its documents are already */
  suggested?: string | null
  error?: string
  /** The Windows folder window */
  onChoose: () => void
  onUse: (folder: string) => Promise<void>
}): React.JSX.Element {
  const { showError } = useToast()
  const [ideas, setIdeas] = useState<VesselFolderIdeas | null>(null)
  const [looking, setLooking] = useState(!suggested)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (suggested) return
    let live = true
    void window.api
      .getVesselFolderIdeas({ vesselId: vessel.id, name: vessel.name })
      .then((r) => live && setIdeas(ok(r)))
      // Without ideas the user chooses, as before
      .catch(() => {})
      .finally(() => live && setLooking(false))
    return () => {
      live = false
    }
  }, [vessel.id, vessel.name, suggested])

  const run = async (get: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    try {
      const folder = await get()
      if (folder) await onUse(folder)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not use this folder')
    } finally {
      setBusy(false)
    }
  }
  const create = async (parent: string | null): Promise<string | null> => {
    const dir = parent || (await window.api.dialogOpenFolder())
    return dir && typeof dir === 'string'
      ? ok(await window.api.createVesselFolder(dir, vessel.name))
      : null
  }

  const matches = suggested ? [suggested] : ideas?.matches || []
  const createIn = matches.length ? [] : ideas?.createIn || []
  // One clear answer is the main button
  const clear = matches.length + createIn.length === 1
  const button = (first: boolean): string => (first && clear ? 'btn-primary' : 'btn-secondary')

  return (
    <EmptyState
      icon={<FolderOpen size={40} />}
      title={`Where are the policies of ${vessel.name} kept?`}
      text={
        error ||
        (createIn.length
          ? 'No folder has its name yet. Other vessels of the same assureds or fleet are in the folder below.'
          : 'The app makes the year folder in it and puts the signed files there. It asks once per vessel.')
      }
      action={
        <div className="scan-folder-ask">
          {looking && (
            <span className="muted" role="status">
              <Loader2 size={14} className="spin" /> Looking for a folder with its name...
            </span>
          )}
          {matches.map((dir) => (
            <button
              key={dir}
              className={button(true)}
              disabled={busy}
              onClick={() => void run(() => Promise.resolve(dir))}
            >
              <FolderOpen size={16} /> Use {dir}
            </button>
          ))}
          {createIn.map((dir) => (
            <button
              key={dir}
              className={button(true)}
              disabled={busy}
              onClick={() => void run(() => create(dir))}
            >
              <FolderPlus size={16} /> Create {inFolder(dir, ideas?.folderName || vessel.name)}
            </button>
          ))}
          {ideas && !matches.length && (
            <button
              className="btn-secondary"
              disabled={busy}
              title="Choose the folder of its client: the app makes the vessel's folder in it"
              onClick={() => void run(() => create(null))}
            >
              <FolderPlus size={16} /> Make a new folder for {vessel.name} in
              {createIn.length ? ' another folder...' : '...'}
            </button>
          )}
          <button
            className={matches.length || ideas ? 'btn-secondary' : 'btn-primary'}
            disabled={busy}
            title="Choose the vessel's own folder: the year folders go straight in it"
            onClick={onChoose}
          >
            <FolderOpen size={16} />{' '}
            {matches.length ? 'Use another folder...' : 'Use an existing folder...'}
          </button>
        </div>
      }
    />
  )
}
