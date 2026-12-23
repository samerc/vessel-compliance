import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  FileCheck,
  FolderOpen,
  GripVertical,
  Loader2,
  Mail,
  RefreshCw,
  ScanLine,
  Scissors,
  Undo2,
  ZoomIn
} from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  SIGNED_SCAN_SETTINGS_KEY,
  parseSignedScanSettings,
  signedScanFileName,
  signedScanTypeLabel,
  typesForCover
} from '../../../shared/signedScan'
import type {
  ScanFile,
  SignedScanResult,
  SignedScanSettings,
  SignedScanTarget,
  SignedScanType
} from '../../../shared/signedScan'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import SignedScanEmail from './SignedScanEmail'
import { EmptyState, Modal } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

// A policy's signed documents come back as one scan. The pages are split into documents, each is
// dragged onto its type (or picked in its list) and one button names and files them all.

/** Type of a part whose pages are not kept (a blank back page) */
const LEFT_OUT = '_left_out'

const errText = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
const pageRange = (from: number, to: number): string =>
  from === to ? `page ${from}` : `pages ${from} to ${to}`

interface PartInfo {
  typeId: string
  number: string
  subject: string
}
const NEW_PART: PartInfo = { typeId: '', number: '', subject: '' }

/** One page drawn on a canvas; `width` in CSS pixels */
function PdfPage({
  doc,
  page,
  width
}: {
  doc: PDFDocumentProxy
  page: number
  width: number
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let task: { cancel: () => void; promise: Promise<void> } | null = null
    let alive = true
    void (async () => {
      try {
        const p = await doc.getPage(page + 1)
        const canvas = ref.current
        if (!alive || !canvas) return
        const scale =
          (width * Math.min(window.devicePixelRatio || 1, 2)) / p.getViewport({ scale: 1 }).width
        const viewport = p.getViewport({ scale })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        task = p.render({ canvas, viewport })
        await task.promise
      } catch (e) {
        if (alive && (e as Error)?.name !== 'RenderingCancelledException') setFailed(true)
      }
    })()
    return () => {
      alive = false
      task?.cancel()
    }
  }, [doc, page, width])
  return (
    <>
      <canvas ref={ref} style={{ width, display: 'block', background: '#fff' }} />
      {failed && <span className="field-hint">No preview</span>}
    </>
  )
}

/** Which scan to open, when the folder holds several (or none) */
function ScanPicker({
  folder,
  files,
  error,
  loading,
  onRefresh,
  onChooseFolder,
  onOpen
}: {
  folder: string | null
  files: ScanFile[]
  error: string
  loading: boolean
  onRefresh: () => void
  onChooseFolder: () => void
  onOpen: (f: ScanFile) => void
}): React.JSX.Element {
  if (!folder)
    return (
      <EmptyState
        icon={<FolderOpen size={40} />}
        title="Choose your scan folder"
        text="The folder your scanner saves to. The app remembers it for you; you can change it in My profile."
        action={
          <button className="btn-primary" onClick={onChooseFolder}>
            <FolderOpen size={16} /> Choose folder
          </button>
        }
      />
    )
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span className="muted" style={{ flex: 1, fontSize: '0.82rem', wordBreak: 'break-all' }}>
          {folder}
        </span>
        <button className="btn-ghost btn-sm" onClick={onChooseFolder}>
          <FolderOpen size={14} /> Change
        </button>
        <button className="btn-secondary btn-sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spin' : undefined} /> Refresh
        </button>
      </div>
      {error ? (
        <p className="field-error">{error}</p>
      ) : files.length === 0 ? (
        !loading && (
          <EmptyState
            icon={<ScanLine size={40} />}
            title="No scan in the folder"
            text="Scan the signed documents to PDF, then press Refresh."
          />
        )
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Scan</th>
                <th>Scanned</th>
                <th className="num">Size</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.name} className="clickable" onClick={() => onOpen(f)}>
                  <td>{f.name}</td>
                  <td>
                    {new Date(f.modified).toLocaleString('en-GB', {
                      dateStyle: 'medium',
                      timeStyle: 'short'
                    })}
                  </td>
                  <td className="num">{(f.size / 1024 / 1024).toFixed(1)} MB</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="btn-secondary btn-sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpen(f)
                      }}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function SignedScanModal({
  vesselPolicyId,
  onClose
}: {
  /** The vessel's policy record (a policy made outside the app) */
  vesselPolicyId: string
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess, showToast } = useToast()
  const [target, setTarget] = useState<SignedScanTarget | null>(null)
  const [settings, setSettings] = useState<SignedScanSettings | null>(null)
  const [loadError, setLoadError] = useState('')
  const [chosenFolder, setChosenFolder] = useState<string | null>(null)
  const [tcPages, setTcPages] = useState<number | null>(null)

  const [scanFolder, setScanFolder] = useState<string | null>(null)
  const [files, setFiles] = useState<ScanFile[]>([])
  const [listError, setListError] = useState('')
  const [busy, setBusy] = useState('Looking in your scan folder...')

  const [scan, setScan] = useState<ScanFile | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  /** First page (0-based) of every part but the first */
  const [cuts, setCuts] = useState<number[]>([])
  /** Part details by its first page */
  const [info, setInfo] = useState<Record<number, PartInfo>>({})
  const [dragged, setDragged] = useState<number | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState<number | null>(null)
  const [result, setResult] = useState<SignedScanResult | null>(null)
  const [emailing, setEmailing] = useState(false)
  const alive = useRef(true)

  const openScan = useCallback(
    async (f: ScanFile): Promise<void> => {
      setBusy('Opening the scan...')
      try {
        const data = ok(await window.api.scanRead(f))
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise
        if (!alive.current) {
          void pdf.loadingTask.destroy()
          return
        }
        setScan(f)
        setDoc(pdf)
        setCuts([])
        setInfo({})
      } catch (e) {
        showError(
          /password|invalid pdf/i.test(errText(e, ''))
            ? `${f.name} could not be read: it is protected, damaged or still being written by the scanner.`
            : errText(e, 'Could not open the scan')
        )
      } finally {
        setBusy('')
      }
    },
    [showError]
  )

  /** The scans waiting; a single one opens by itself */
  const loadScans = useCallback(
    async (autoOpen: boolean): Promise<void> => {
      setBusy('Looking in your scan folder...')
      setListError('')
      try {
        const folder = ok(await window.api.scanGetFolder())
        setScanFolder(folder)
        const list = folder ? ok(await window.api.scanList()) : []
        setFiles(list)
        if (autoOpen && list.length === 1) {
          await openScan(list[0])
          return
        }
      } catch (e) {
        setFiles([])
        setListError(errText(e, 'Could not read the scan folder'))
      }
      setBusy('')
    },
    [openScan]
  )

  useEffect(() => {
    alive.current = true
    void (async () => {
      try {
        const [t, raw] = await Promise.all([
          window.api.scanTarget(vesselPolicyId).then(ok),
          window.api.getSetting(SIGNED_SCAN_SETTINGS_KEY)
        ])
        if (!alive.current) return
        setTarget(t)
        setSettings(parseSignedScanSettings(typeof raw === 'string' ? raw : null))
        // Counted once per T&C file (a Word conversion the first time), then stored
        if (t.tc === 'docx')
          void window.api
            .tcPageCount(t.typeCode)
            .then((n) => {
              if (alive.current && typeof n === 'number') setTcPages(n)
            })
            .catch(() => {})
        await loadScans(true)
      } catch (e) {
        if (alive.current) setLoadError(errText(e, 'Could not load the policy'))
      }
    })()
    return () => {
      alive.current = false
    }
  }, [vesselPolicyId, loadScans])

  useEffect(
    () => () => {
      void doc?.loadingTask.destroy()
    },
    [doc]
  )

  const chooseScanFolder = async (): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(scanFolder || undefined)
    if (!dir || typeof dir !== 'string') return
    try {
      await window.api.scanSetFolder(dir)
      await loadScans(true)
    } catch (e) {
      showError(errText(e, 'Could not save the scan folder'))
    }
  }

  const choosePolicyFolder = async (): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(chosenFolder || target?.folder || undefined)
    if (!dir || typeof dir !== 'string') return
    try {
      const t = ok(await window.api.scanTarget(vesselPolicyId, dir))
      if (t.folderError) {
        showError(t.folderError)
        return
      }
      setChosenFolder(dir)
      setTarget(t)
    } catch (e) {
      showError(errText(e, 'Could not use this folder'))
    }
  }

  const types = useMemo(
    () => (settings && target ? typesForCover(settings, target.typeCode) : []),
    [settings, target]
  )
  const total = doc?.numPages || 0
  const parts = useMemo(() => {
    const starts = [0, ...cuts].filter((s) => s < total)
    return starts.map((start, i) => {
      const end = (starts[i + 1] ?? total) - 1
      const d = info[start] || NEW_PART
      return { start, end, ...d, type: types.find((t) => t.id === d.typeId) || null }
    })
  }, [cuts, info, total, types])
  type Part = (typeof parts)[number]

  const setPart = (start: number, patch: Partial<PartInfo>): void =>
    setInfo((m) => ({ ...m, [start]: { ...(m[start] || NEW_PART), ...patch } }))
  const cutBefore = (page: number): void =>
    setCuts((c) => [...new Set([...c, page])].sort((a, b) => a - b))
  const joinWithPrevious = (start: number): void => {
    setCuts((c) => c.filter((x) => x !== start))
    setInfo((m) => {
      const next = { ...m }
      delete next[start]
      return next
    })
  }

  const nameOf = (p: Part): string =>
    settings && target && p.type
      ? signedScanFileName(settings, p.type, target, {
          endorsementNumber: p.number,
          subject: p.subject
        })
      : ''

  const kept = parts.filter((p) => p.type)
  const leftOut = parts.filter((p) => p.typeId === LEFT_OUT)
  const pagesOf = (p: Part): number[] =>
    Array.from({ length: p.end - p.start + 1 }, (_, i) => p.start + i)
  const rangesOf = (ps: Part[]): string =>
    ps.map((p) => pageRange(p.start + 1, p.end + 1)).join(', ')
  // Parts with the same file name are one document: a blank page scanned in its middle is cut out
  const byName = (ps: Part[]): Part[][] => {
    const m = new Map<string, Part[]>()
    for (const p of ps) {
      const k = nameOf(p).toLowerCase()
      m.set(k, [...(m.get(k) || []), p])
    }
    return [...m.values()]
  }
  const docs = byName(kept)
  const policyParts = kept.filter((p) => p.type?.kind === 'policy')
  const policyPart = policyParts[0]
  const problem = !target
    ? ''
    : parts.some((p) => !p.typeId)
      ? `Choose the type of ${parts
          .filter((p) => !p.typeId)
          .map((p) => pageRange(p.start + 1, p.end + 1))
          .join(', ')}.`
      : kept.some((p) => p.type?.kind === 'endorsement' && !(p.number.trim() && p.subject.trim()))
        ? 'Enter the number and the subject of the endorsement.'
        : docs.filter((d) => d[0].type?.kind === 'policy').length > 1 ||
            docs.some((d) => new Set(d.map((p) => p.typeId)).size > 1)
          ? 'Two different document types give the same file or are both the policy: check the types.'
          : kept.length === 0
            ? 'Nothing to save: every page is left out.'
            : policyPart && target.tc === 'html'
              ? "This cover's T&C is written in the app. Upload its Word file in Policy Settings, T&C Templates, to add it to a scan."
              : !target.folder
                ? target.folderError || 'Choose the policy folder.'
                : ''

  const save = async (): Promise<void> => {
    if (!scan || !target || problem) return
    const warnings: string[] = []
    if (policyPart && target.tc === 'none')
      warnings.push(
        `There is no T&C for ${target.typeName} in Policy Settings: the policy will be saved without it.`
      )
    if (leftOut.length)
      warnings.push(
        `Left out: ${leftOut.map((p) => pageRange(p.start + 1, p.end + 1)).join(', ')}. The scan is removed after saving, so these pages are not kept.`
      )
    if (
      warnings.length &&
      !(await confirmDialog(warnings.join('\n\n'), {
        title: 'Save the documents',
        confirmLabel: 'Save',
        isDangerous: false
      }))
    )
      return
    setBusy(
      policyPart && target.tc === 'docx'
        ? 'Adding the T&C and saving. This can take a minute...'
        : 'Saving...'
    )
    try {
      const r = ok(
        await window.api.scanSave({
          vesselPolicyId,
          scan,
          parts: docs.map((d) => ({
            typeId: d[0].typeId,
            pages: d.flatMap(pagesOf),
            endorsementNumber: d[0].number,
            subject: d[0].subject
          })),
          leftOut: leftOut.flatMap(pagesOf),
          chosenFolder
        })
      )
      setResult(r)
      showSuccess(`${plural(r.files.length, 'document')} saved in the policy folder`)
      if (r.scanDeleteError)
        showToast(
          `The documents are saved, but ${scan.name} could not be deleted from the scan folder: ${r.scanDeleteError}`,
          'warning'
        )
    } catch (e) {
      showError(errText(e, 'The documents were not saved. The scan is still in its folder.'))
    } finally {
      setBusy('')
    }
  }

  const close = async (): Promise<void> => {
    if (busy.startsWith('Adding') || busy.startsWith('Saving')) return
    if (
      doc &&
      !result &&
      (cuts.length > 0 || parts.some((p) => p.typeId)) &&
      !(await confirmDialog('Close without saving? The scan stays in its folder.', {
        title: 'Signed scan',
        confirmLabel: 'Close',
        isDangerous: false
      }))
    )
      return
    onClose()
  }

  const dropProps = (typeId: string): React.HTMLAttributes<HTMLDivElement> => ({
    onDragOver: (e) => {
      if (dragged === null) return
      e.preventDefault()
      if (over !== typeId) setOver(typeId)
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
    },
    onDrop: (e) => {
      if (dragged === null) return
      e.preventDefault()
      setPart(dragged, { typeId })
      setDragged(null)
      setOver(null)
    }
  })

  const typeCard = (t: SignedScanType | null): React.JSX.Element => {
    const id = t ? t.id : LEFT_OUT
    const mine = parts.filter((p) => p.typeId === id)
    return (
      <div key={id} className={`scan-type${over === id ? ' over' : ''}`} {...dropProps(id)}>
        <div className="scan-type-name">
          {mine.length > 0 && t && <Check size={14} color="var(--success)" />}
          {t ? signedScanTypeLabel(t) : 'Leave out (blank page)'}
        </div>
        {(t ? byName(mine) : mine.length ? [mine] : []).map((d) => (
          <div key={d[0].start} className="scan-type-file">
            {t ? nameOf(d[0]) : ''}{' '}
            <span className="muted">
              ({rangesOf(d)}
              {t && d.length > 1 ? ', joined into one file' : ''})
            </span>
          </div>
        ))}
      </div>
    )
  }

  const title = `Signed scan${target ? `: ${target.policyNumber} - ${target.vesselName}` : ''}`

  let body: React.JSX.Element
  if (loadError) body = <p className="field-error">{loadError}</p>
  else if (result)
    body = (
      <div>
        <p style={{ marginTop: 0 }}>Saved in {result.folder}</p>
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
          {result.files.map((f) => (
            <li key={f.path}>
              {f.name}{' '}
              <span className="muted">
                ({plural(f.pages + f.tcPages, 'page')}
                {f.tcPages > 0 ? `, T&C from page ${f.pages + 1}` : ''})
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  else if (doc && target)
    body = (
      <div className="scan-layout" aria-busy={!!busy}>
        <div className="scan-pages">
          <p className="field-hint" style={{ margin: '0 0 10px' }}>
            Click the scissors where a new document starts, then drag each document onto its type.
          </p>
          {parts.map((p, i) => {
            const count = p.end - p.start + 1
            return (
              <section
                key={p.start}
                className={`scan-part${dragged === p.start ? ' dragging' : ''}`}
              >
                <div
                  className="scan-drag"
                  // eslint-disable-next-line no-restricted-syntax -- dragged onto a document type, not a reorderable list; the type list in the header is the keyboard way
                  draggable={!busy}
                  onDragStart={() => setDragged(p.start)}
                  onDragEnd={() => {
                    setDragged(null)
                    setOver(null)
                  }}
                >
                  <header>
                    <GripVertical size={16} aria-hidden="true" />
                    <strong>Document {i + 1}</strong>
                    <span className="muted">{pageRange(p.start + 1, p.end + 1)}</span>
                    <select
                      aria-label={`Type of document ${i + 1}`}
                      value={p.typeId}
                      onChange={(e) => setPart(p.start, { typeId: e.target.value })}
                    >
                      <option value="">Choose type...</option>
                      {types.map((t) => (
                        <option key={t.id} value={t.id}>
                          {signedScanTypeLabel(t)}
                        </option>
                      ))}
                      <option value={LEFT_OUT}>Leave out (blank page)</option>
                    </select>
                    {i > 0 && (
                      <button
                        className="btn-ghost btn-sm"
                        onClick={() => joinWithPrevious(p.start)}
                        title="Put these pages back with the document above"
                      >
                        <Undo2 size={14} /> Join with above
                      </button>
                    )}
                  </header>
                  <div className="scan-thumbs">
                    {Array.from({ length: count }, (_, k) => p.start + k).map((page) => (
                      <div key={page} className="scan-thumb-wrap">
                        {page > p.start && (
                          <button
                            className="scan-cut"
                            onClick={() => cutBefore(page)}
                            title={`Start a new document at page ${page + 1}`}
                            aria-label={`Start a new document at page ${page + 1}`}
                          >
                            <Scissors size={14} />
                          </button>
                        )}
                        <button
                          className="scan-thumb"
                          onClick={() => setZoomed(page)}
                          title="Click to enlarge"
                          aria-label={`Enlarge page ${page + 1}`}
                        >
                          <PdfPage doc={doc} page={page} width={130} />
                          <span>
                            {page + 1} <ZoomIn size={11} />
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                {p.type?.kind === 'endorsement' && (
                  <div className="scan-end">
                    <input
                      type="text"
                      aria-label="Endorsement number"
                      placeholder="No."
                      value={p.number}
                      onChange={(e) => setPart(p.start, { number: e.target.value })}
                      style={{ width: 70 }}
                    />
                    <input
                      type="text"
                      aria-label="Endorsement subject"
                      placeholder="Subject, e.g. Change of flag"
                      value={p.subject}
                      onChange={(e) => setPart(p.start, { subject: e.target.value })}
                      style={{ flex: 1 }}
                    />
                  </div>
                )}
              </section>
            )
          })}
        </div>
        <aside className="scan-types">
          {types.map((t) => typeCard(t))}
          {typeCard(null)}
          {policyPart && target.tc === 'docx' && (
            <p className="scan-note" role="status">
              {(() => {
                const n = policyParts.flatMap(pagesOf).length
                return tcPages
                  ? `Policy pages 1 to ${n}, T&C pages ${n + 1} to ${n + tcPages}. The signed pages must say "of ${n + tcPages}".`
                  : `The T&C is added from page ${n + 1}. Counting its pages...`
              })()}
            </p>
          )}
          {policyPart && target.tc === 'none' && (
            <p className="scan-note" role="status">
              No T&amp;C will be added: {target.typeName} has no T&amp;C template. Upload its Word
              file in Policy Settings, T&amp;C Templates.
            </p>
          )}
          <div className="scan-folder">
            <span className="field-label">Saved in</span>
            <div style={{ fontSize: '0.8rem', wordBreak: 'break-all' }}>
              {target.folder ? (
                <>
                  {target.folder}
                  {!target.folderExists && <span className="muted"> (new folder)</span>}
                </>
              ) : (
                <span className="field-error">
                  {target.folderError || 'No policy folder for this vessel yet'}
                </span>
              )}
            </div>
            <button
              className="btn-secondary btn-sm"
              onClick={() => void choosePolicyFolder()}
              disabled={!!busy}
              title="Choose the vessel's folder (the year folder is found or created in it) or a year folder"
            >
              <FolderOpen size={14} /> {target.folder ? 'Change' : 'Choose folder'}
            </button>
          </div>
        </aside>
      </div>
    )
  else if (busy && !files.length)
    body = (
      <p className="muted">
        <Loader2 size={16} className="spin" /> {busy}
      </p>
    )
  else
    body = (
      <ScanPicker
        folder={scanFolder}
        files={files}
        error={listError}
        loading={!!busy}
        onRefresh={() => void loadScans(false)}
        onChooseFolder={() => void chooseScanFolder()}
        onOpen={(f) => void openScan(f)}
      />
    )

  const splitting = !!doc && !result
  return (
    <>
      <Modal
        title={title}
        icon={<ScanLine size={18} />}
        onClose={() => void close()}
        width={splitting ? 'min(1240px, 95vw)' : 640}
        closeOnOverlay={false}
        footer={
          result ? (
            <>
              <button
                className="btn-secondary"
                onClick={() =>
                  void window.api
                    .scanOpenFolder(vesselPolicyId)
                    .then(ok)
                    .catch((e) => showError(errText(e, 'Could not open the folder')))
                }
              >
                <FolderOpen size={16} /> Open folder
              </button>
              <button className="btn-secondary" onClick={onClose}>
                Done
              </button>
              <button className="btn-primary" onClick={() => setEmailing(true)}>
                <Mail size={16} /> Prepare email
              </button>
            </>
          ) : splitting ? (
            <>
              <span className="muted" style={{ flex: 1, fontSize: '0.82rem' }} role="status">
                {busy || problem}
              </span>
              <button
                className="btn-secondary"
                disabled={!!busy}
                onClick={() => {
                  setDoc(null)
                  setScan(null)
                  void loadScans(false)
                }}
              >
                Other scan
              </button>
              <button
                className="btn-primary"
                disabled={!!busy || !!problem}
                onClick={() => void save()}
              >
                {busy ? <Loader2 size={16} className="spin" /> : <FileCheck size={16} />} Save all
              </button>
            </>
          ) : undefined
        }
      >
        {body}
      </Modal>
      {emailing && result && target && settings && (
        <SignedScanEmail
          vesselPolicyId={vesselPolicyId}
          target={target}
          settings={settings}
          result={result}
          onClose={() => setEmailing(false)}
        />
      )}
      {zoomed !== null && doc && (
        <Modal title={`Page ${zoomed + 1}`} onClose={() => setZoomed(null)} width={860}>
          <PdfPage doc={doc} page={zoomed} width={800} />
        </Modal>
      )}
    </>
  )
}
