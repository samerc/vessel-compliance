import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileCheck,
  FolderOpen,
  Loader2,
  Mail,
  RefreshCw,
  ScanLine,
  Scissors,
  TriangleAlert,
  Undo2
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
  SignedScanField,
  SignedScanFill,
  SignedScanResult,
  SignedScanSettings,
  SignedScanTarget
} from '../../../shared/signedScan'
import {
  groupScanPages,
  otherPolicyNumbers,
  readScanValues,
  typeForKind
} from '../../../shared/scanReading'
import type { ScanPageReading } from '../../../shared/scanReading'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import SignedScanEmail from './SignedScanEmail'
import { DateInput, EmptyState, Field, Modal, MoneyInput } from './ui'
import { formatDate, formatDateTime } from '../utils/dateUtils'
import { readScan } from '../utils/scanReader'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

// A policy's signed documents come back as one scan. The app reads the pages, splits them into
// documents and names each; the user checks the list, corrects it if needed, and saves.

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
                  <td>{formatDateTime(new Date(f.modified))}</td>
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

/** The enlarged page, with the arrows (buttons or keys) for the next ones */
function PageViewer({
  doc,
  page,
  onPage,
  onClose
}: {
  doc: PDFDocumentProxy
  page: number
  onPage: (page: number) => void
  onClose: () => void
}): React.JSX.Element {
  const last = doc.numPages - 1
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft' && page > 0) onPage(page - 1)
      if (e.key === 'ArrowRight' && page < last) onPage(page + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, last, onPage])
  return (
    <Modal
      title={`Page ${page + 1} of ${last + 1}`}
      onClose={onClose}
      width={860}
      footer={
        <>
          <button className="btn-secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>
            <ChevronLeft size={16} /> Previous
          </button>
          <button
            className="btn-secondary"
            disabled={page === last}
            onClick={() => onPage(page + 1)}
          >
            Next <ChevronRight size={16} />
          </button>
        </>
      }
    >
      <PdfPage key={page} doc={doc} page={page} width={800} />
    </Modal>
  )
}

const fieldText = (v: string | number): string =>
  typeof v === 'number' ? v.toLocaleString('en-US') : formatDate(v)

export default function SignedScanModal({
  vesselPolicyId,
  onClose,
  onSaved
}: {
  /** The vessel's policy record (a policy made outside the app) */
  vesselPolicyId: string
  onClose: () => void
  /** Files were saved: the record has its folder and perhaps new values */
  onSaved?: () => void
}): React.JSX.Element {
  const { showError, showToast } = useToast()
  const [target, setTarget] = useState<SignedScanTarget | null>(null)
  const [settings, setSettings] = useState<SignedScanSettings | null>(null)
  const [loadError, setLoadError] = useState('')
  const [chosenFolder, setChosenFolder] = useState<string | null>(null)
  const [tcId, setTcId] = useState('')
  const [tcCounts, setTcCounts] = useState<Record<string, number>>({})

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
  /** Parts whose pages are shown to be cut or joined, by first page */
  const [openParts, setOpenParts] = useState<number[]>([])
  const [readings, setReadings] = useState<ScanPageReading[] | null>(null)
  /** Pages read so far; null = not reading */
  const [reading, setReading] = useState<number | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  /** The user started by hand before the reading ended: the app's split waits for a click */
  const touched = useRef(false)
  const [offerSplit, setOfferSplit] = useState(false)
  /** Values read from the scan for the record's empty fields, as the user left them */
  const [fill, setFill] = useState<Partial<Record<SignedScanField['key'], string | number>>>({})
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
        setOpenParts([])
        setReadings(null)
        setReadFailed(false)
        setOfferSplit(false)
        setFill({})
        touched.current = false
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

  // The T&C added behind the policy: the one for its number, or another the user picks
  const tc = target?.tcs.find((t) => t.id === tcId) || target?.tcs[0] || null
  const tcPages = tc ? tcCounts[tc.id] : undefined
  const countId = tc?.kind === 'docx' ? tc.id : ''
  const typeCode = target?.typeCode || ''
  // Counted once per T&C file (a Word conversion the first time), then stored
  useEffect(() => {
    if (!countId) return
    void window.api
      .tcPageCount(typeCode, undefined, countId)
      .then((n) => {
        if (alive.current && typeof n === 'number') setTcCounts((c) => ({ ...c, [countId]: n }))
      })
      .catch(() => {})
  }, [countId, typeCode])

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
    const dir = await window.api.dialogOpenFolder(
      chosenFolder || target?.folder || target?.suggestedFolder || undefined
    )
    if (dir && typeof dir === 'string') await setPolicyFolder(dir)
  }
  const setPolicyFolder = async (dir: string): Promise<void> => {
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

  /** The documents the app found on the pages */
  const applyReadings = useCallback(
    (pages: ScanPageReading[]): void => {
      const groups = groupScanPages(pages)
      const next: Record<number, PartInfo> = {}
      for (const g of groups) {
        const type = g.kind === 'blank' ? null : typeForKind(types, g.kind)
        next[g.start] = {
          typeId: g.kind === 'blank' ? LEFT_OUT : type?.id || '',
          number: g.endorsementNumber,
          subject: g.subject
        }
      }
      setInfo(next)
      setCuts(groups.map((g) => g.start).filter((s) => s > 0))
      setOpenParts(groups.filter((g) => !next[g.start].typeId).map((g) => g.start))
      setOfferSplit(false)
    },
    [types]
  )

  const policyNumber = target?.policyNumber || ''
  const applyRef = useRef(applyReadings)
  useEffect(() => {
    applyRef.current = applyReadings
  }, [applyReadings])
  useEffect(() => {
    if (!doc || !policyNumber) return
    let live = true
    void (async () => {
      setReading(0)
      const r = await readScan(doc, policyNumber, () => live, setReading).catch(() => null)
      if (!live) return
      setReading(null)
      if (!r || r.failed === r.pages.length) {
        setReadFailed(true)
        return
      }
      setReadings(r.pages)
      const v = readScanValues(r.pages)
      setFill({
        ...(v.inception ? { inception: v.inception } : {}),
        ...(v.end ? { end: v.end } : {}),
        ...(v.premium ? { premium: v.premium } : {})
      })
      if (touched.current) setOfferSplit(true)
      else applyRef.current(r.pages)
    })()
    return () => {
      live = false
    }
  }, [doc, policyNumber])
  const scanValues = useMemo(() => (readings ? readScanValues(readings) : null), [readings])

  const setPart = (start: number, patch: Partial<PartInfo>): void => {
    touched.current = true
    setInfo((m) => ({ ...m, [start]: { ...(m[start] || NEW_PART), ...patch } }))
  }
  const cutBefore = (page: number): void => {
    touched.current = true
    setCuts((c) => [...new Set([...c, page])].sort((a, b) => a - b))
    setOpenParts((o) => [...new Set([...o, page])])
  }
  const joinWithPrevious = (start: number): void => {
    touched.current = true
    setCuts((c) => c.filter((x) => x !== start))
    setInfo((m) => {
      const next = { ...m }
      delete next[start]
      return next
    })
  }

  const nameOf = (p: Part): string =>
    settings && target && p.type
      ? signedScanFileName(
          settings,
          p.type,
          { ...target, tc: tc ? 'docx' : 'none' },
          {
            endorsementNumber: p.number,
            subject: p.subject
          }
        )
      : ''

  const pagesOf = (p: Part): number[] =>
    Array.from({ length: p.end - p.start + 1 }, (_, i) => p.start + i)
  const kept = parts.filter((p) => p.type)
  const leftOut = parts.filter((p) => p.typeId === LEFT_OUT)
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

  // What the pages say against the policy record
  const others = readings && target ? otherPolicyNumbers(readings, target.policyNumber) : []
  const wrongScan =
    others.length > 0 &&
    !readings?.some((p) => p.policyNumber && !others.some((o) => o.number === p.policyNumber))
  const numberWarning = !others.length
    ? ''
    : wrongScan
      ? `This scan shows policy ${others.map((o) => o.number).join(', ')}, but the policy here is ${target?.policyNumber}. Check that it is the right scan, or correct the policy number.`
      : `${others
          .map(
            (o) =>
              `${o.pages.length > 1 ? `Pages ${o.pages.join(', ')} show` : `Page ${o.pages[0]} shows`} ${o.number}`
          )
          .join('; ')}, not ${target?.policyNumber}. Check it.`
  // The scan's premium is in one currency; another one on the record is not filled
  const fields = (target?.fields || []).filter(
    (f) =>
      f.key !== 'premium' ||
      (scanValues?.currency === target?.currency &&
        !(target?.typeCode === 'H' && scanValues?.increasedValue))
  )
  const toFill = fields.filter((f) => f.current === null && scanValues?.[f.key])
  const different = fields.filter(
    (f) => f.current !== null && scanValues?.[f.key] && scanValues[f.key] !== f.current
  )
  /** "Page x of N" of the signed pages: N read on two of them (the stamp often covers one) */
  const signedTotal = (() => {
    const totals = policyParts
      .flatMap(pagesOf)
      .map((i) => readings?.[i]?.pageOf?.total)
      .filter((t): t is number => !!t)
    const t = totals.find((x) => totals.filter((y) => y === x).length > 1)
    return t || null
  })()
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
            : policyPart && tc?.kind === 'html'
              ? "This cover's T&C is written in the app. Upload its Word file in Policy Settings, T&C Templates, to add it to a scan."
              : !target.folder
                ? target.folderError || 'Choose the policy folder.'
                : ''

  const save = async (): Promise<void> => {
    if (!scan || !target || problem) return
    const warnings: string[] = numberWarning ? [numberWarning] : []
    if (policyPart && !tc)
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
    setBusy(policyPart && tc ? 'Adding the T&C and saving. This can take a minute...' : 'Saving...')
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
          chosenFolder,
          tcId: tc?.id,
          fill: toFill.flatMap((f): SignedScanFill[] => {
            const v = fill[f.key]
            if (!v) return []
            return typeof v === 'number'
              ? [{ characteristicId: f.characteristicId, valueAmount: v }]
              : [{ characteristicId: f.characteristicId, valueDate: v }]
          }),
          instalments: scanValues?.instalments || []
        })
      )
      setResult(r)
      onSaved?.()
      if (r.fillError)
        showToast(
          `The documents are saved, but the policy record was not completed: ${r.fillError}`,
          'warning'
        )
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
      touched.current &&
      !(await confirmDialog('Close without saving? The scan stays in its folder.', {
        title: 'Signed scan',
        confirmLabel: 'Close',
        isDangerous: false
      }))
    )
      return
    onClose()
  }

  /** The T&C behind the policy, and whether the signed pages already count them */
  const tcNote = (): React.JSX.Element | null => {
    if (!target) return null
    const n = policyParts.flatMap(pagesOf).length
    if (!tc)
      return (
        <p className="scan-differs">
          <TriangleAlert size={14} /> No T&amp;C will be added: {target.typeName} has none in Policy
          Settings.
        </p>
      )
    if (tc.kind === 'html') return null
    if (!tcPages) return <p className="scan-note">The T&amp;C is added. Counting its pages...</p>
    const all = n + tcPages
    if (signedTotal && signedTotal !== all)
      return (
        <p className="scan-differs">
          <TriangleAlert size={14} /> The signed pages say &quot;of {signedTotal}&quot;, but the
          policy with its T&amp;C has {all} pages.
        </p>
      )
    return (
      <p className="scan-note">
        T&amp;C added: pages {n + 1} to {all}.
        {signedTotal
          ? ' The signed pages say the same.'
          : ` The signed pages must say "of ${all}".`}
      </p>
    )
  }

  const title = `Signed scan${target ? `: ${target.policyNumber} - ${target.vesselName}` : ''}`

  let body: React.JSX.Element
  if (loadError) body = <p className="field-error">{loadError}</p>
  else if (result)
    body = (
      <div>
        <p style={{ marginTop: 0 }}>
          {plural(result.files.length, 'document')} saved in {result.folder}
        </p>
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
  else if (target && !target.folder)
    // Asked once per vessel, before anything else; the scan is read meanwhile
    body = (
      <EmptyState
        icon={<FolderOpen size={40} />}
        title={`Where are the policies of ${target.vesselName} kept?`}
        text={
          target.folderError ||
          'The app makes the year folder in it and puts the signed files there. It asks once per vessel.'
        }
        action={
          <div className="scan-folder-ask">
            {target.suggestedFolder && (
              <button
                className="btn-primary"
                onClick={() => void setPolicyFolder(target.suggestedFolder as string)}
              >
                <FolderOpen size={16} /> Use {target.suggestedFolder}
              </button>
            )}
            <button
              className={target.suggestedFolder ? 'btn-secondary' : 'btn-primary'}
              onClick={() => void choosePolicyFolder()}
            >
              <FolderOpen size={16} />{' '}
              {target.suggestedFolder ? 'Choose another folder' : 'Choose folder'}
            </button>
          </div>
        }
      />
    )
  else if (doc && target)
    body = (
      <div aria-busy={!!busy}>
        {numberWarning && (
          <p className="scan-warning" role="alert">
            <TriangleAlert size={16} /> {numberWarning}
          </p>
        )}
        {reading !== null && (
          <div className="scan-reading" role="status">
            <span>
              <Loader2 size={14} className="spin" /> Reading the pages and naming the documents...{' '}
              {reading} of {total}
            </span>
            <progress max={total} value={reading} />
          </div>
        )}
        {readFailed && (
          <p className="scan-warning" role="status">
            <TriangleAlert size={16} /> The pages could not be read. Click the scissors where a new
            document starts and choose the type of each.
          </p>
        )}
        {offerSplit && readings && (
          <p className="scan-note" role="status">
            The pages are read. You started by hand, so nothing was changed.{' '}
            <button className="btn-secondary btn-sm" onClick={() => applyReadings(readings)}>
              Use the app&apos;s split
            </button>
          </p>
        )}
        {(toFill.length > 0 || different.length > 0) && (
          <section className="scan-values">
            {toFill.length > 0 && (
              <>
                <b>Read from the scan, added to the policy when you save</b>
                <div className="scan-values-row">
                  {toFill.map((f) => (
                    <Field key={f.key} label={f.name}>
                      {f.key === 'premium' ? (
                        <MoneyInput
                          aria-label={f.name}
                          value={fill.premium as number | undefined}
                          onChange={(v) => setFill((x) => ({ ...x, premium: v }))}
                        />
                      ) : (
                        <DateInput
                          aria-label={f.name}
                          value={String(fill[f.key] || '')}
                          onChange={(e) => {
                            const v = e.target.value
                            setFill((x) => ({ ...x, [f.key]: v }))
                          }}
                        />
                      )}
                    </Field>
                  ))}
                </div>
              </>
            )}
            {different.map((f) => (
              <p key={f.key} className="scan-differs">
                <TriangleAlert size={14} /> {f.name}: the scan says{' '}
                {fieldText(scanValues?.[f.key] as string | number)}, the policy record says{' '}
                {fieldText(f.current as string | number)}. The record is not changed.
              </p>
            ))}
          </section>
        )}
        {parts.map((p, i) => {
          const count = p.end - p.start + 1
          const open = openParts.includes(p.start)
          const pagesText = pageRange(p.start + 1, p.end + 1)
          return (
            <section
              key={p.start}
              className={`scan-part${!p.typeId && reading === null ? ' unnamed' : ''}`}
            >
              <div className="scan-row">
                <button
                  className="scan-peek"
                  onClick={() => setZoomed(p.start)}
                  title="Click to see the whole page"
                  aria-label={`See page ${p.start + 1}`}
                >
                  <PdfPage doc={doc} page={p.start} width={560} />
                </button>
                <div className="scan-row-info">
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
                    <option value={LEFT_OUT}>Leave out (blank page, copy)</option>
                  </select>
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
                  <div className="scan-row-name">
                    {p.type && <span>{nameOf(p)}</span>}{' '}
                    <span className="muted">
                      {pagesText}
                      {(docs.find((d) => d.includes(p))?.length || 0) > 1 &&
                        ', joined into one file with the same name'}
                    </span>
                  </div>
                  {p.type?.kind === 'document' && docs.some((d) => d.indexOf(p) > 0) && (
                    <p className="scan-note">
                      The same document as above. If it is a second copy, choose Leave out.
                    </p>
                  )}
                  {p.type?.kind === 'policy' && p === policyPart && tcNote()}
                  {p === policyPart && target && tc && target.tcs.length > 1 && (
                    <select
                      aria-label="T&C added behind the policy"
                      value={tc.id}
                      onChange={(e) => setTcId(e.target.value)}
                    >
                      {target.tcs.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="scan-row-actions">
                    {count > 1 && (
                      <button
                        className="btn-ghost btn-sm"
                        aria-expanded={open}
                        onClick={() =>
                          setOpenParts((o) =>
                            o.includes(p.start) ? o.filter((x) => x !== p.start) : [...o, p.start]
                          )
                        }
                      >
                        <Scissors size={14} /> {open ? 'Hide pages' : 'Split'}
                      </button>
                    )}
                    {i > 0 && (
                      <button
                        className="btn-ghost btn-sm"
                        onClick={() => joinWithPrevious(p.start)}
                        title="Put these pages back with the document above"
                      >
                        <Undo2 size={14} /> Join with above
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {open && count > 1 && (
                <>
                  <p className="field-hint" style={{ margin: '10px 0 8px' }}>
                    Click the scissors where a new document starts.
                  </p>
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
                          <span>{page + 1}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )
        })}
        <div className="scan-folder">
          <span className="muted">Saved in</span>
          <span style={{ flex: 1, wordBreak: 'break-all' }}>
            {target.folder}
            {!target.folderExists && <span className="muted"> (new folder)</span>}
          </span>
          <button
            className="btn-ghost btn-sm"
            onClick={() => void choosePolicyFolder()}
            disabled={!!busy}
            title="Choose the vessel's folder (the year folder is found or created in it) or a year folder"
          >
            <FolderOpen size={14} /> Change
          </button>
        </div>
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

  const splitting = !!doc && !result && !!target?.folder
  return (
    <>
      <Modal
        title={title}
        icon={<ScanLine size={18} />}
        onClose={() => void close()}
        width={splitting ? 'min(1100px, 95vw)' : 640}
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
                {busy || (reading !== null ? '' : problem)}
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
                disabled={!!busy || !!problem || reading !== null}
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
          instalments={scanValues?.instalments}
          onClose={() => setEmailing(false)}
        />
      )}
      {zoomed !== null && doc && (
        <PageViewer doc={doc} page={zoomed} onPage={setZoomed} onClose={() => setZoomed(null)} />
      )}
    </>
  )
}
