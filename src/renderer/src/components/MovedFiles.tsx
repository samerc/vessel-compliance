import { useEffect, useEffectEvent, useState } from 'react'
import { FolderInput, FolderSearch, X } from 'lucide-react'
import type {
  FileOwner,
  FolderMove,
  MissingFiles,
  MovedFilesCheck,
  MoveSuggestion
} from '../../../shared/movedFiles'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import { Modal } from './ui'

const errText = (e: unknown, other: string): string => (e instanceof Error && e.message) || other
const files = (n: number): string => (n === 1 ? '1 file' : `${n} files`)

/** Files of a vessel or company that are no longer where the app has them. Looked at when it is
 *  opened; a folder that only moved is corrected by the app itself, the rest is asked or told */
export default function MovedFiles({
  kind,
  id,
  name,
  onChanged
}: {
  kind: FileOwner['kind']
  id: string
  name: string
  /** Saved paths were changed: what is shown must be read again */
  onChanged: () => void
}): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError, showSuccess, showUndo } = useToast()
  const [state, setState] = useState<{ id: string; check: MovedFilesCheck } | null>(null)
  const [moved, setMoved] = useState<{ id: string; list: FolderMove[] }>({ id, list: [] })
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<{ files: MissingFiles; found: MoveSuggestion } | null>(null)
  const [busy, setBusy] = useState(false)
  const may = hasPermission('documents:upload')
  const owner: FileOwner = { kind, id }

  const take = useEffectEvent((forId: string, check: MovedFilesCheck): void => {
    if (!check || !Array.isArray(check.moved)) return
    setState({ id: forId, check })
    if (check.moved.length) {
      setMoved({ id: forId, list: check.moved })
      onChanged()
    }
  })
  useEffect(() => {
    let current = true
    window.api
      .movedFilesCheck({ kind, id })
      .then((r) => {
        if (current) take(id, r)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [kind, id])

  const look = async (again: boolean): Promise<void> => {
    const check = ok(await window.api.movedFilesCheck(owner, again))
    setState({ id, check })
    if (check.moved.length) {
      setMoved({ id, list: check.moved })
      onChanged()
    }
    if (!check.suggestions.length && !check.missing.length) setOpen(false)
  }
  const run = async (what: () => Promise<void>, failed: string): Promise<void> => {
    setBusy(true)
    try {
      await what()
    } catch (e) {
      showError(errText(e, failed))
    } finally {
      setBusy(false)
    }
  }
  const putBack = async (m: FolderMove): Promise<void> => {
    await window.api.movedFilesRestore(m.id)
    setMoved((was) => ({ ...was, list: was.list.filter((x) => x.id !== m.id) }))
    onChanged()
    await look(false)
  }
  const apply = (s: MoveSuggestion): Promise<void> =>
    run(async () => {
      const done = await window.api.movedFilesApply(owner, s)
      setChosen(null)
      onChanged()
      await look(false)
      if (done) showUndo(`${files(s.items.length)} found in ${s.to}`, () => putBack(done))
      else showSuccess('Already corrected')
    }, 'The files were not changed')
  const choose = (m: MissingFiles): Promise<void> =>
    run(async () => {
      const dir = await window.api.dialogOpenFolder()
      if (!dir || typeof dir !== 'string') return
      const paths = m.files.map((f) => f.path)
      setChosen({ files: m, found: ok(await window.api.movedFilesLookIn(owner, paths, dir)) })
    }, 'The folder could not be looked at')
  const dismiss = async (m: MissingFiles): Promise<void> => {
    const sure = await confirmDialog(
      `Stop telling about ${files(m.files.length)} that can no longer be found? They stay in the records, and nothing is deleted.`,
      { title: 'They are gone?', confirmLabel: 'They are gone' }
    )
    if (!sure) return
    await run(async () => {
      await window.api.movedFilesDismiss(
        owner,
        m.files.map((f) => f.path)
      )
      await look(false)
    }, 'Not saved')
  }

  const check = state?.id === id ? state.check : null
  const news = moved.id === id ? moved.list : []
  const asked = check?.suggestions.length || 0
  const lost = (check?.missing || []).reduce((n, m) => n + m.files.length, 0)
  const found = new Set((check?.suggestions || []).flatMap((s) => s.items.map((i) => i.from))).size
  if (!news.length && !asked && !lost) return null

  const names = (list: { label: string; path: string }[]): React.JSX.Element => (
    <details>
      <summary className="muted">{files(list.length)}</summary>
      <ul className="moved-files-list">
        {list.map((f) => (
          <li key={f.path} title={f.path}>
            {f.label} <span className="muted">{f.path.split(/[\\/]/).pop()}</span>
          </li>
        ))}
      </ul>
    </details>
  )

  return (
    <div className={kind === 'entity' ? 'moved-files in-panel' : 'moved-files'}>
      {news.map((m) => (
        <div key={m.id} className="moved-files-bar">
          <FolderInput size={16} aria-hidden />
          <span>
            {m.isDir ? 'Folder' : 'File'} moved: found in <strong>{m.to}</strong>
          </span>
          {may && (
            <button
              className="btn-ghost btn-sm"
              disabled={busy}
              title={busy ? 'One moment' : undefined}
              onClick={() => void run(() => putBack(m), 'It was not put back')}
            >
              Undo
            </button>
          )}
          <button
            className="btn-ghost btn-icon"
            aria-label="Close this message"
            onClick={() => setMoved({ id, list: news.filter((x) => x.id !== m.id) })}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {(asked > 0 || lost > 0) && (
        <div className="moved-files-bar warn">
          <FolderSearch size={16} aria-hidden />
          <span>
            {[
              found && `${files(found)} moved: is this the new place?`,
              lost && `${files(lost)} no longer where the app has ${lost === 1 ? 'it' : 'them'}`
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button className="btn-secondary btn-sm" onClick={() => setOpen(true)}>
            Show
          </button>
        </div>
      )}
      {open && check && (
        <Modal
          title={`Missing files of ${name}`}
          icon={<FolderSearch size={18} />}
          onClose={() => setOpen(false)}
          width={720}
          footer={
            <>
              <button
                className="btn-secondary"
                disabled={busy}
                title={busy ? 'One moment' : undefined}
                onClick={() => void run(() => look(true), 'The search failed')}
              >
                {busy ? 'Looking...' : 'Look again'}
              </button>
              <button className="btn-secondary" onClick={() => setOpen(false)}>
                Close
              </button>
            </>
          }
        >
          <p className="muted" style={{ margin: '0 0 12px' }}>
            They were moved, renamed or deleted outside the app. Only the app&apos;s records change
            here, never the files.
          </p>
          {check.suggestions.map((s) => (
            <section key={`${s.from}|${s.to}`} className="moved-files-row">
              <strong>Is this it?</strong>
              <div className="moved-files-path">{s.to}</div>
              <div className="muted">
                {s.why === 'policy'
                  ? 'It has the name of the vessel and holds its policy'
                  : s.why === 'undone'
                    ? 'It is the same folder; the change was undone before'
                    : s.from
                      ? 'It has the name of the vessel'
                      : 'Files with the same names'}
                {s.from && `. Before: ${s.from}`}
              </div>
              {names(s.items.map((i) => ({ label: i.label, path: i.to })))}
              <div className="moved-files-actions">
                <button
                  className="btn-primary btn-sm"
                  disabled={busy}
                  title={busy ? 'One moment' : undefined}
                  onClick={() => void apply(s)}
                >
                  Yes, use this
                </button>
              </div>
            </section>
          ))}
          {check.missing.map((m) => (
            <section key={m.folder} className="moved-files-row">
              <strong>{m.folderGone ? 'Folder not found' : 'No longer in this folder'}</strong>
              <div className="moved-files-path">{m.folder}</div>
              {names(m.files)}
              {chosen?.files.folder === m.folder &&
                (chosen.found.items.length ? (
                  <div>
                    {chosen.found.items.length} of {files(m.files.length)} found in{' '}
                    <strong>{chosen.found.to}</strong>
                    {names(chosen.found.items.map((i) => ({ label: i.label, path: i.to })))}
                  </div>
                ) : (
                  <div style={{ color: 'var(--danger)' }}>
                    None of them is in {chosen.found.to}. Choose another folder.
                  </div>
                ))}
              <div className="moved-files-actions">
                {chosen?.files.folder === m.folder && chosen.found.items.length > 0 && (
                  <button
                    className="btn-primary btn-sm"
                    disabled={busy}
                    title={busy ? 'One moment' : undefined}
                    onClick={() => void apply(chosen.found)}
                  >
                    Use these
                  </button>
                )}
                <button
                  className="btn-secondary btn-sm"
                  disabled={busy}
                  title={busy ? 'One moment' : undefined}
                  onClick={() => void choose(m)}
                >
                  Choose folder...
                </button>
                <button
                  className="btn-ghost btn-sm"
                  disabled={busy}
                  title={busy ? 'One moment' : undefined}
                  onClick={() => void dismiss(m)}
                >
                  They are gone
                </button>
              </div>
            </section>
          ))}
        </Modal>
      )}
    </div>
  )
}
