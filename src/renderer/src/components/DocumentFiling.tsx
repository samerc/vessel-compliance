import { useEffect, useRef, useState } from 'react'
import { Eye, FolderOpen, Inbox, Loader2 } from 'lucide-react'
import type {
  DocFilingCandidate,
  DocFilingItem,
  DocFilingResult,
  DocFilingVesselInfo,
  DocumentType,
  Vessel
} from '../../../shared/types'
import SameTypeFiles from './SameTypeFiles'
import { filePaths } from '../utils/filePaths'
import { ok } from '../utils/ipc'
import { useFilePreview } from './useFilePreview'
import {
  sameTypeItems,
  sameTypeState,
  sameTypeUndecided,
  type SameType,
  type SameTypeChoice
} from '../utils/sameType'
import { Badge, Modal, FileDrop, DateInput } from './ui'
import { useToast } from '../contexts/ToastContext'
import { useAuth } from '../contexts/AuthContext'

// Filing several documents at once: dropped files (from Outlook, Downloads, a folder) get a guessed
// vessel and document type; the user reviews the list, then each file is moved into its vessel's
// folder, renamed (VESSEL - CODE - date) and linked. Nothing is filed before "File".

/** Opens the filing window from anywhere (Ctrl+K, the Vessels page) */
export const OPEN_FILING_EVENT = 'vc-open-document-filing'
/** Files dropped where no drop area took them (detail = File[]), sent by App's drop guard */
export const UNHANDLED_DROP_EVENT = 'vc-unhandled-file-drop'
/** Sent after filing, detail = the vessel ids: an open vessel page reloads its documents */
export const DOCUMENTS_FILED_EVENT = 'vc-documents-filed'

type Row = DocFilingCandidate & {
  choice: string
  vesselChoice: string
  expiry: string
  /** Expiry date read from the file */
  read?: { date: string; words: string; scan: boolean }
  reading?: boolean
  /** The user typed the expiry (or cleared it) */
  typed?: boolean
  result?: string
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

/** The review list: vessel (unless fixed), type, expiry per file, the folder of each vessel */
function FilingReview({
  files,
  vesselInfo,
  fixedVessel,
  onClose,
  onFiled
}: {
  files: DocFilingCandidate[]
  vesselInfo: Record<string, DocFilingVesselInfo>
  /** Dropped on this vessel's page: no vessel column */
  fixedVessel?: Vessel
  onClose: () => void
  onFiled: (vesselIds: string[]) => void
}): React.JSX.Element {
  const { showError, showSuccess, showToast } = useToast()
  const [rows, setRows] = useState<Row[]>(() =>
    files.map((f) => ({
      ...f,
      choice: f.typeId || '',
      vesselChoice: f.vesselId || '',
      expiry: '',
      reading: !f.error
    }))
  )
  const [info, setInfo] = useState(vesselInfo)
  const [folders, setFolders] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(
      Object.entries(vesselInfo).map(([id, v]) => [id, v.choice ? null : v.folder])
    )
  )
  const [docTypes, setDocTypes] = useState<DocumentType[]>([])
  const [vessels, setVessels] = useState<Vessel[]>(fixedVessel ? [fixedVessel] : [])
  const [filing, setFiling] = useState(false)
  // Several files of one type: what the user chose, by vessel and type
  const [sameChoice, setSameChoice] = useState<Record<string, SameTypeChoice>>({})
  const sameRef = useRef<HTMLDivElement>(null)
  const { showFile, preview } = useFilePreview()

  useEffect(() => {
    let alive = true
    void window.api.getDocumentTypes().then((t) => {
      if (alive && Array.isArray(t)) setDocTypes(t)
    })
    if (!fixedVessel)
      void window.api.getVessels().then((v) => {
        if (alive && Array.isArray(v))
          setVessels([...v].sort((a, b) => a.name.localeCompare(b.name)))
      })
    return () => {
      alive = false
    }
  }, [fixedVessel])

  // Expiry dates, read one file after the other while the list is reviewed; a typed date stays
  const filingRef = useRef(false)
  useEffect(() => {
    let alive = true
    const run = async (): Promise<void> => {
      for (const f of files) {
        if (f.error) continue
        if (!alive || filingRef.current) return
        const read = await window.api.docFilingReadExpiry(f.path).catch(() => null)
        if (!alive || filingRef.current) return
        setRows((rs) =>
          rs.map((x) =>
            x.path !== f.path
              ? x
              : {
                  ...x,
                  reading: false,
                  read: read?.date ? read : undefined,
                  expiry: read?.date && !x.typed ? read.date : x.expiry
                }
          )
        )
      }
    }
    void run()
    return () => {
      alive = false
    }
  }, [files])
  // Annual documents expire with the P&I policy: a date read from them is not used
  const isAnnual = (r: Row): boolean => !!docTypes.find((t) => t.id === r.choice)?.annualRenewal
  const expiryOf = (r: Row): string => (isAnnual(r) && !r.typed ? '' : r.expiry)

  const typesOf = (vesselId: string): { id: string; name: string }[] => [
    ...docTypes.map((t) => ({ id: t.id, name: t.name })),
    ...(info[vesselId]?.customTypes || [])
  ]
  const vesselName = (id: string): string => vessels.find((v) => v.id === id)?.name || ''

  const setRow = (path: string, patch: Partial<Row>): void =>
    setRows((rs) => rs.map((x) => (x.path === path ? { ...x, ...patch } : x)))

  const chooseVessel = async (row: Row, vesselId: string): Promise<void> => {
    setRow(row.path, { vesselChoice: vesselId })
    if (!vesselId || info[vesselId]) return
    try {
      const vi = await window.api.docFilingVesselInfo(vesselId)
      setInfo((m) => ({ ...m, [vesselId]: vi }))
      setFolders((m) => (vesselId in m ? m : { ...m, [vesselId]: vi.choice ? null : vi.folder }))
      // A type of the previous vessel's own list does not exist on this one
      if (
        row.choice &&
        row.choice !== 'skip' &&
        !docTypes.some((t) => t.id === row.choice) &&
        !vi.customTypes.some((t) => t.id === row.choice)
      )
        setRow(row.path, { choice: '' })
    } catch {
      showError('The vessel could not be loaded')
    }
  }

  // One that failed stays open: another choice (or the same again) can be filed
  const open = rows.filter((r) => !r.error && r.choice !== 'skip')
  const chosen = open.filter((r) => r.choice && r.vesselChoice)
  const incomplete = open.filter((r) => !r.choice || !r.vesselChoice)
  const groups = [...new Set(chosen.map((r) => r.vesselChoice))]
  // Files of one vessel with the same type: joined, or one kept and the others in History
  const same: SameType[] = groups.flatMap((vid) => {
    const mine = chosen.filter((r) => r.vesselChoice === vid)
    return [...new Set(mine.map((r) => r.choice))].flatMap((typeId): SameType[] => {
      const key = `${vid}|${typeId}`
      const list = mine
        .filter((r) => r.choice === typeId)
        .map((r) => ({
          path: r.path,
          name: r.name,
          expiry: expiryOf(r),
          reading: !!r.reading && !isAnnual(r)
        }))
      if (list.length < 2) return []
      const typeName = typesOf(vid).find((x) => x.id === typeId)?.name || ''
      return [
        {
          ...sameTypeState(
            key,
            fixedVessel ? typeName : `${typeName}, ${vesselName(vid)}`,
            typeName,
            list,
            sameChoice[key]
          ),
          error: mine.find((r) => r.choice === typeId && r.result)?.result
        }
      ]
    })
  })
  const sameOf = (r: Row): SameType | undefined =>
    chosen.includes(r) ? same.find((s) => s.key === `${r.vesselChoice}|${r.choice}`) : undefined
  const undecided = same.filter(sameTypeUndecided)
  /** What is sent for a vessel: joined files as one, a kept file after its earlier ones */
  const itemsOf = (vid: string): DocFilingItem[] => {
    const done = new Set<string>()
    return chosen
      .filter((r) => r.vesselChoice === vid)
      .flatMap((r): DocFilingItem[] => {
        const s = sameOf(r)
        if (!s) return [{ path: r.path, documentTypeId: r.choice, expiryDate: expiryOf(r) || null }]
        if (done.has(s.key)) return []
        done.add(s.key)
        return sameTypeItems(s, r.choice)
      })
  }
  const count =
    chosen.length -
    same.filter((s) => s.mode === 'join').reduce((n, s) => n + s.files.length - 1, 0)
  const noFolder = groups.filter((vid) => !folders[vid])
  const problem =
    incomplete.length > 0
      ? `Choose the ${fixedVessel ? 'type' : 'vessel and type'} of ${plural(incomplete.length, 'file')} (or Skip).`
      : undecided.length > 0
        ? `Several files of one type: choose what to do with ${undecided.map((s) => s.title).join(', ')}.`
        : noFolder.length > 0
          ? noFolder.some((vid) => info[vid]?.choice)
            ? `Tick above which year the documents are for: ${noFolder.map(vesselName).join(', ')}.`
            : `Choose the folder of ${noFolder.map(vesselName).join(', ')}.`
          : ''
  const canFile = chosen.length > 0 && !problem

  const pickFolder = async (vid: string): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(
      folders[vid] || info[vid]?.folder || info[vid]?.suggestedFolder || undefined
    )
    if (dir) await acceptFolder(vid, dir)
  }
  const acceptFolder = async (vid: string, dir: string): Promise<void> => {
    try {
      // The vessel's folder stands for its year's Documents
      const place = ok(await window.api.docFilingPlace(vid, dir))
      if (place.choice) setInfo((m) => ({ ...m, [vid]: { ...m[vid], ...place } }))
      setFolders((m) => ({ ...m, [vid]: place.choice ? null : place.folder }))
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The folder cannot be used')
    }
  }

  const file = async (): Promise<void> => {
    setFiling(true)
    const sent = new Set(chosen.map((r) => r.path))
    // Dates still being read are not filled in any more
    filingRef.current = true
    setRows((rs) => rs.map((x) => ({ ...x, reading: false, result: undefined })))
    try {
      const results: DocFilingResult[] = []
      for (const vid of groups)
        results.push(...(await window.api.docFilingFile(vid, folders[vid] as string, itemsOf(vid))))
      // A joined document answers for each of its files
      const joinedWith = (path: string): string =>
        same.find((s) => s.mode === 'join' && s.files.some((f) => f.path === path))?.files[0]
          .path || path
      results
        .filter((r) => r.renameError)
        .forEach((r) => showToast(r.renameError as string, 'warning'))
      const done = results.filter((r) => r.ok)
      const failed = results.filter((r) => !r.ok)
      if (done.length > 0) {
        const filedVessels = [
          ...new Set(
            chosen
              .filter((r) => done.some((d) => d.path === joinedWith(r.path)))
              .map((r) => r.vesselChoice)
          )
        ]
        showSuccess(
          `${plural(done.length, 'document')} filed${
            filedVessels.length === 1
              ? ` for ${vesselName(filedVessels[0])}`
              : ` for ${filedVessels.length} vessels`
          }`
        )
        onFiled(filedVessels)
      }
      if (failed.length === 0) onClose()
      else
        setRows((rs) =>
          rs
            .filter((x) => !sent.has(x.path) || !done.some((d) => d.path === joinedWith(x.path)))
            .map((x) => ({
              ...x,
              result: failed.find((f) => f.path === joinedWith(x.path))?.error || x.result
            }))
        )
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The documents were not filed')
    } finally {
      setFiling(false)
    }
  }

  const badge = (r: Row): React.JSX.Element | null => {
    if (r.error) return <Badge tone="danger">{r.error}</Badge>
    if (r.result) return <Badge tone="danger">{r.result}</Badge>
    if (r.choice === 'skip') return null
    const s = sameOf(r)
    if (s) {
      if (undecided.includes(s))
        return <Badge tone="warning">{s.files.length} files of this type</Badge>
      const n = s.files.findIndex((f) => f.path === r.path) + 1
      return (
        <Badge tone="info">
          {s.mode === 'join'
            ? `Joined, part ${n} of ${s.files.length}`
            : r.path === s.current
              ? 'Kept as the document'
              : 'Goes to History'}
        </Badge>
      )
    }
    if (r.source && r.choice === r.typeId)
      return (
        <Badge tone="success">
          Type {r.source === 'name' ? 'from the file name' : 'from the content'}: {r.matched}
        </Badge>
      )
    if (!r.choice) return <Badge tone="warning">Type not recognised</Badge>
    return null
  }

  return (
    <Modal
      title={fixedVessel ? `File documents for ${fixedVessel.name}` : 'File documents'}
      icon={<Inbox size={18} />}
      onClose={() => !filing && onClose()}
      guard
      width={fixedVessel ? 980 : 1180}
      footer={
        <>
          <span style={{ marginRight: 'auto', fontSize: '0.82rem', color: 'var(--danger)' }}>
            {problem}
            {undecided.length > 0 && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => sameRef.current?.scrollIntoView({ behavior: 'smooth' })}
              >
                Show
              </button>
            )}
          </span>
          <button type="button" className="btn-secondary" disabled={filing} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!canFile || filing}
            title={
              problem || (chosen.length === 0 ? 'Tick at least one document first' : undefined)
            }
            onClick={() => void file()}
          >
            {filing ? <Loader2 size={14} className="spinner" /> : null}
            File {plural(count, 'document')}
          </button>
        </>
      }
    >
      {groups.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
          {groups.map((vid) => (
            <div
              key={vid}
              style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}
            >
              <FolderOpen size={16} />
              <strong style={{ fontSize: '0.88rem' }}>
                {fixedVessel ? 'Vessel folder' : `${vesselName(vid)} folder`}
              </strong>
              <span
                style={{
                  fontSize: '0.85rem',
                  color: folders[vid] ? 'inherit' : 'var(--text-secondary)',
                  wordBreak: 'break-all',
                  flex: 1
                }}
              >
                {folders[vid] ||
                  (info[vid]?.choice && 'Choose one below.') ||
                  (info[vid]?.suggestedFolder
                    ? `Suggested: ${info[vid]?.suggestedFolder} (where its documents are). Is it right?`
                    : 'None yet: choose the folder of this vessel.')}
              </span>
              {!folders[vid] && !info[vid]?.choice && info[vid]?.suggestedFolder && (
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => void acceptFolder(vid, info[vid].suggestedFolder as string)}
                >
                  Use it
                </button>
              )}
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void pickFolder(vid)}
              >
                {folders[vid] || info[vid]?.folder
                  ? 'Change...'
                  : info[vid]?.suggestedFolder
                    ? 'Another...'
                    : 'Choose...'}
              </button>
              {info[vid]?.choice && (
                <div
                  role="radiogroup"
                  aria-label={`Folder of the documents of ${vesselName(vid)}`}
                  style={{ flexBasis: '100%', display: 'flex', gap: '18px', flexWrap: 'wrap' }}
                >
                  <span style={{ fontSize: '0.85rem' }}>
                    {info[vid].choice?.note} These documents are for:
                  </span>
                  {info[vid].choice?.options.map((o) => (
                    <label
                      key={o.label}
                      style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <input
                        type="radio"
                        name={`policy-${vid}`}
                        checked={folders[vid] === o.folder}
                        onChange={() => setFolders((m) => ({ ...m, [vid]: o.folder }))}
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div ref={sameRef}>
        {same.map((s) => (
          <SameTypeFiles
            key={s.key}
            same={s}
            undecided={undecided.includes(s)}
            onChange={(patch) =>
              setSameChoice((m) => ({ ...m, [s.key]: { ...m[s.key], ...patch } }))
            }
            onPreview={showFile}
          />
        ))}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">File</th>
              {!fixedVessel && <th scope="col">Vessel</th>}
              <th scope="col">Document type</th>
              <th scope="col">Expiry (optional)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const current =
                r.choice && r.choice !== 'skip'
                  ? info[r.vesselChoice]?.current.find((c) => c.documentTypeId === r.choice)
                  : undefined
              return (
                <tr key={r.path}>
                  <td style={{ maxWidth: '300px' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                      <div style={{ wordBreak: 'break-all', fontWeight: 600, flex: 1 }}>
                        {r.name}
                      </div>
                      {!r.error && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          title="Preview"
                          aria-label={`Preview ${r.name}`}
                          onClick={() => showFile(r)}
                        >
                          <Eye size={15} />
                        </button>
                      )}
                    </div>
                    <div
                      style={{ marginTop: '4px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}
                    >
                      {badge(r)}
                    </div>
                  </td>
                  {!fixedVessel && (
                    <td style={{ minWidth: '200px' }}>
                      {!r.error && (
                        <>
                          <select
                            value={r.vesselChoice}
                            onChange={(e) => void chooseVessel(r, e.target.value)}
                            aria-label={`Vessel of ${r.name}`}
                            style={{
                              width: '100%',
                              borderColor:
                                !r.vesselChoice && r.choice !== 'skip'
                                  ? 'var(--warning)'
                                  : undefined
                            }}
                          >
                            <option value="">Choose the vessel...</option>
                            {vessels.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name}
                                {v.imoNumber ? ` (${v.imoNumber})` : ''}
                                {v.isActive === false ? ' - inactive' : ''}
                              </option>
                            ))}
                          </select>
                          {r.vesselSource &&
                            r.vesselSource !== 'given' &&
                            r.vesselChoice === r.vesselId && (
                              <div style={{ marginTop: '4px' }}>
                                <Badge tone="success">
                                  {r.vesselSource === 'name' ? 'File name' : 'Content'}:{' '}
                                  {r.vesselMatched}
                                </Badge>
                              </div>
                            )}
                          {!r.vesselChoice && r.choice !== 'skip' && (
                            <div style={{ marginTop: '4px' }}>
                              <Badge tone="warning">Vessel not recognised</Badge>
                            </div>
                          )}
                        </>
                      )}
                    </td>
                  )}
                  <td>
                    {!r.error && (
                      <>
                        <select
                          value={r.choice}
                          onChange={(e) => setRow(r.path, { choice: e.target.value })}
                          aria-label={`Document type of ${r.name}`}
                          style={{
                            width: '100%',
                            borderColor: !r.choice ? 'var(--warning)' : undefined
                          }}
                        >
                          <option value="">Choose the type...</option>
                          <option value="skip">Skip (do not file)</option>
                          {typesOf(r.vesselChoice).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        {current && (
                          <div
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--text-secondary)',
                              marginTop: '4px'
                            }}
                          >
                            Replaces {current.fileName} (kept in History)
                          </div>
                        )}
                      </>
                    )}
                  </td>
                  <td>
                    {sameOf(r)?.mode === 'join' ? (
                      <span className="muted" style={{ fontSize: '0.78rem' }}>
                        One date for the joined file
                      </span>
                    ) : !r.error && r.choice && r.choice !== 'skip' ? (
                      <>
                        <DateInput
                          value={expiryOf(r)}
                          onChange={(e) => setRow(r.path, { expiry: e.target.value, typed: true })}
                          aria-label={`Expiry date of ${r.name}`}
                        />
                        {!isAnnual(r) && (r.reading || r.read) && !filing && (
                          <div
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--text-secondary)',
                              marginTop: '4px',
                              maxWidth: '220px'
                            }}
                          >
                            {r.read
                              ? `${r.read.scan ? 'Scan' : 'File'}: "${r.read.words}"`
                              : 'Reading the date...'}
                          </div>
                        )}
                      </>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {preview}
    </Modal>
  )
}

/** A drop area + "Choose files" button; files go to `onFiles` */

/** The drop bar on a vessel's Documents tab: the vessel is known, only the types are guessed */
export default function DocumentFiling({
  vessel,
  onFiled
}: {
  vessel: Vessel
  onFiled: () => void
}): React.JSX.Element {
  const { showError } = useToast()
  const [reading, setReading] = useState(false)
  const [review, setReview] = useState<{
    files: DocFilingCandidate[]
    vessels: Record<string, DocFilingVesselInfo>
  } | null>(null)

  const start = async (files: File[]): Promise<void> => {
    if (files.length === 0) return
    setReading(true)
    try {
      setReview(await window.api.docFilingAnalyze(vessel.id, await filePaths(files)))
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The files could not be read')
    } finally {
      setReading(false)
    }
  }

  return (
    <>
      <FileDrop
        variant="bar"
        multiple
        busy={reading}
        busyText="Reading the files..."
        onFiles={(f) => void start(f)}
        title="Drop several files here to file them at once"
        hint="From Outlook, Downloads or a folder: the app suggests each type, you check, then they are moved to the vessel folder, renamed and linked."
        style={{ marginBottom: '16px' }}
      />
      {review && (
        <FilingReview
          files={review.files}
          vesselInfo={review.vessels}
          fixedVessel={vessel}
          onClose={() => setReview(null)}
          onFiled={onFiled}
        />
      )}
    </>
  )
}

/**
 * Filing from anywhere: files dropped on a part of the app that does not take files (a drop a
 * component handled is left alone), or the window opened from Ctrl+K / the Vessels page. The vessel
 * of each file is guessed too (IMO, then name, in the file name or its text).
 */
export function GlobalDocumentFiling(): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError } = useToast()
  const allowed = hasPermission('documents:upload')
  const [hint, setHint] = useState(false)
  const [picker, setPicker] = useState(false)
  const [reading, setReading] = useState(false)
  const [review, setReview] = useState<{
    files: DocFilingCandidate[]
    vessels: Record<string, DocFilingVesselInfo>
  } | null>(null)
  const busyRef = useRef(false)

  const start = async (files: File[]): Promise<void> => {
    if (files.length === 0 || busyRef.current) return
    busyRef.current = true
    setReading(true)
    try {
      const res = await window.api.docFilingAnalyze(null, await filePaths(files))
      setPicker(false)
      setReview(res)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The files could not be read')
    } finally {
      busyRef.current = false
      setReading(false)
    }
  }
  const startRef = useRef(start)
  useEffect(() => {
    startRef.current = start
  })

  useEffect(() => {
    if (!allowed) return
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
    const onOver = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      setHint(true)
      clearTimeout(hideTimer)
      hideTimer = setTimeout(() => setHint(false), 400)
    }
    const onDrop = (): void => setHint(false)
    // Files no drop area took (App's window drop guard sends them)
    const onUnhandled = (e: Event): void => {
      setHint(false)
      void startRef.current((e as CustomEvent<File[]>).detail || [])
    }
    const onOpen = (): void => setPicker(true)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    window.addEventListener(UNHANDLED_DROP_EVENT, onUnhandled)
    window.addEventListener(OPEN_FILING_EVENT, onOpen)
    return () => {
      clearTimeout(hideTimer)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener(UNHANDLED_DROP_EVENT, onUnhandled)
      window.removeEventListener(OPEN_FILING_EVENT, onOpen)
    }
  }, [allowed])

  if (!allowed) return null
  return (
    <>
      {hint && !review && (
        <div
          role="status"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: '24px',
            transform: 'translateX(-50%)',
            zIndex: 2000,
            pointerEvents: 'none',
            background: 'var(--bg-primary)',
            border: '1px solid var(--accent-border)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
            borderRadius: '10px',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.88rem'
          }}
        >
          <Inbox size={16} color="currentColor" /> Drop to file documents (the vessel and type are
          suggested)
        </div>
      )}
      {picker && !review && (
        <Modal
          title="File documents"
          icon={<Inbox size={18} />}
          onClose={() => !reading && setPicker(false)}
          width={620}
        >
          <FileDrop
            multiple
            busy={reading}
            busyText="Reading the files..."
            onFiles={(f) => void start(f)}
            title="Drop files here (from Outlook, Downloads or a folder)"
            hint="or click to choose them. The app suggests the vessel (IMO or name) and the document type of each; you check, then they are moved to the vessel folders, renamed and linked."
          />
        </Modal>
      )}
      {review && (
        <FilingReview
          files={review.files}
          vesselInfo={review.vessels}
          onClose={() => setReview(null)}
          onFiled={(ids) =>
            window.dispatchEvent(new CustomEvent(DOCUMENTS_FILED_EVENT, { detail: ids }))
          }
        />
      )}
    </>
  )
}
