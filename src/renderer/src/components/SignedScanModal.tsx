import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FileCheck,
  FolderOpen,
  Loader2,
  Mail,
  Plus,
  ScanLine,
  Scissors,
  Trash2,
  TriangleAlert,
  Undo2
} from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  SIGNED_SCAN_SETTINGS_KEY,
  hasRealPolicyNumber,
  parseSignedScanSettings,
  signedScanFileName,
  signedScanTypeLabel,
  typesForCover
} from '../../../shared/signedScan'
import type {
  ScanAddedFile,
  ScanFile,
  SignedEndorsement,
  SignedScanField,
  SignedScanFill,
  SignedScanNewPolicy,
  SignedScanPolicyRequest,
  SignedScanResult,
  SignedScanSettings,
  SignedScanTarget
} from '../../../shared/signedScan'
import {
  cardSuffixOf,
  groupJoinedPages,
  nearNumber,
  otherPolicyNumbers,
  readScanValues,
  typeForKind
} from '../../../shared/scanReading'
import type { ScanGroup, ScanPageReading } from '../../../shared/scanReading'
import { parseRecordRate, premiumBeforeDiscount, shortPeriodDays } from '../../../shared/premium'
import { coverOf, plainNumber, policiesOfScan, vesselProblem } from '../../../shared/scanPolicies'
import type {
  Entity,
  PolicyType,
  PolicyTypeCharacteristic,
  PolicyTypeCondition,
  VesselDynamicPolicy
} from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import { localTodayISO } from '../../../shared/renewal'
import { sameDays, sameDaysText } from '../utils/doubleCover'
import { PageViewer, PdfPage } from './PdfPages'
import ScanPolicyForm from './ScanPolicyForm'
import SignedScanEmail from './SignedScanEmail'
import VesselFolderAsk from './VesselFolderAsk'
import WordCheckLine from './WordCheckLine'
import WordPolicyCheck from './WordPolicyCheck'
import YearFolderChoice from './YearFolderChoice'
import { useWordCheckStates } from '../utils/useWordCheckStates'
import AcceptQuotation, { type AcceptedQuotation } from './AcceptQuotation'
import { DateInput, Field, FileDrop, Modal, MoneyInput } from './ui'
import { formatDate } from '../utils/dateUtils'
import { formDate, formProblem, newPolicyOf, suggestPolicy } from '../utils/scanPolicyForm'
import type { PolicyEdits, PolicySuggestions } from '../utils/scanPolicyForm'
import { UNREAD, readScan } from '../utils/scanReader'
import { readEndorsement, type EndorsementReading } from '../../../shared/scanEndorsement'
import { readScannedVessel } from '../../../shared/scanVessel'
import {
  PARTICULAR_LABELS,
  assuredDraftsOf,
  assuredsNotOn,
  compareWithScan,
  lacksDetails,
  loadVesselRecord,
  vesselPageOf,
  type VesselRecord
} from '../utils/scanVessel'
import { loadAssuredLists, type AssuredLists } from '../utils/assuredDraft'
import {
  planEndorsements,
  type EndorsementPlan,
  type FiledEndorsement
} from '../utils/endorsementChanges'
import { useAuth } from '../contexts/AuthContext'
import { forgetWork, keepWork, keptKey, readKept } from '../utils/keptWork'
import KeptNote from './KeptNote'
import EndorsementChanges from './EndorsementChanges'
import { ScanPicker } from './ScanPicker'
import ScanVesselDetails from './ScanVesselDetails'
import { useScanFolder } from './useScanFolder'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

// A policy's signed documents come back as one scan. The app reads the pages, splits them into
// documents and names each; the user checks the list, corrects it if needed, and saves.
// One scan can hold several policies of the vessel. A policy the vessel has no record of yet is
// added when saving, its form filled from the pages.

/** Type of a part whose pages are not kept (a blank back page) */
const LEFT_OUT = '_left_out'

const errText = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
const pageRange = (from: number, to: number): string =>
  from === to ? `page ${from}` : `pages ${from} to ${to}`

interface PartInfo {
  /** Key of its policy (Slot) */
  slot: string
  typeId: string
  number: string
  subject: string
  /** Effective date of an endorsement */
  date: string
}
/** The endorsement of this number made in the app, waiting for its signed scan */
const issuedOf = (
  record: VesselDynamicPolicy | undefined,
  number: string
): SignedEndorsement | undefined =>
  record?.endorsements?.find((e) => e.id && !e.name && e.number === String(parseInt(number, 10)))

const NEW_PART: PartInfo = { slot: '', typeId: '', number: '', subject: '', date: '' }

/** A policy of the scan */
interface Slot {
  key: string
  number: string
  /** Of a policy that is new to the vessel */
  typeId: string
  /** The number was read once only */
  unsure: boolean
  /** The record the window was opened for */
  recordId?: string
  tcId?: string
  /** Its pages hold the T&C already; undefined = the app's own answer */
  tcInside?: boolean
}
const FIRST = 'first'
const NO_EDITS: PolicyEdits = { values: {} }
type FillValues = Partial<Record<SignedScanField['key'], string | number | null>>

/** What the user changed of a scan, kept when the window is closed before saving */
interface KeptScan {
  slots: Slot[]
  edits: Record<string, PolicyEdits>
  fills: Record<string, FillValues>
  cuts: number[]
  info: Record<number, PartInfo>
  accepts: Record<string, AcceptedQuotation>
  nextKey: number
  added?: ScanAddedFile[]
}

export interface ScanVessel {
  id: string
  name: string
  imo: string | null
  /** Names it had */
  former?: string[]
}

/** An endorsement's pages as one text, once per reading */
const endorsementOf = (pages: ScanPageReading[]): EndorsementReading =>
  readEndorsement([0, 1].map((k) => pages.map((p) => p.texts[k] ?? p.texts[0] ?? '').join('\n')))

const fieldText = (v: string | number): string =>
  typeof v === 'number' ? v.toLocaleString('en-US') : formatDate(v)

/** The start date the policy record has already */
const recordedStart = (r: VesselDynamicPolicy | null | undefined): string | null =>
  r?.values?.find(
    (x) => x.fieldType === 'date' && /inception|start/i.test(x.characteristicName || '')
  )?.valueDate || null

export default function SignedScanModal({
  vessel,
  vesselPolicyId,
  records: currentRecords,
  policyTypes,
  characteristics,
  conditions,
  entities,
  onEntity,
  opened,
  detailsAsked,
  onOtherScan,
  onClose,
  onSaved,
  onVesselChanged
}: {
  vessel: ScanVessel
  /** The vessel's policy record the scan is for; without one the policies come from the scan */
  vesselPolicyId?: string
  /** The vessel's policy records */
  records: VesselDynamicPolicy[]
  policyTypes: PolicyType[]
  characteristics: PolicyTypeCharacteristic[]
  conditions: PolicyTypeCondition[]
  entities: Entity[]
  /** Added to the Directory, or made a broker, from here */
  onEntity: (e: Entity) => void
  /** A scan that is read already, its vessel found from it (ScanStart) */
  opened?: { file: ScanFile; pages: ScanPageReading[] }
  /** The vessel's missing details were just shown: they do not open by themselves */
  detailsAsked?: boolean
  /** Another scan may be of another vessel: the vessel is looked for again */
  onOtherScan?: () => void
  onClose: () => void
  /** Files were saved: the records have their folder and perhaps new values */
  onSaved?: () => void
  /** Details the vessel lacked were added to it from the scan */
  onVesselChanged?: () => void
}): React.JSX.Element {
  const { showError, showToast } = useToast()
  const { hasPermission, user } = useAuth()
  // As they were when the window opened: a save adds to them
  const [records] = useState(currentRecords)
  /** Where the vessel's policies are kept, known before the scan is read */
  const [base, setBase] = useState<SignedScanTarget | null>(null)
  const [settings, setSettings] = useState<SignedScanSettings | null>(null)
  const [loadError, setLoadError] = useState('')
  const [chosenFolder, setChosenFolder] = useState<string | null>(null)
  /** Start year -> the year folder chosen for it (December, no folder for that year yet) */
  const [folderYears, setFolderYears] = useState<Record<number, number>>({})
  const [tcCounts, setTcCounts] = useState<Record<string, number>>({})

  const [working, setBusy] = useState('')

  const firstSlot = useCallback(
    (): Slot => ({ key: FIRST, number: '', typeId: '', unsure: false, recordId: vesselPolicyId }),
    [vesselPolicyId]
  )
  const [scan, setScan] = useState<ScanFile | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [slots, setSlots] = useState<Slot[]>(() => [firstSlot()])
  const [targets, setTargets] = useState<
    Record<string, { of: string; target?: SignedScanTarget; error?: string }>
  >({})
  const [edits, setEdits] = useState<Record<string, PolicyEdits>>({})
  /** What the user changed in the values offered to an existing record, by policy */
  const [fills, setFills] = useState<Record<string, FillValues>>({})
  /** First page (0-based) of every part but the first */
  const [cuts, setCuts] = useState<number[]>([])
  /** Part details by its first page */
  const [info, setInfo] = useState<Record<number, PartInfo>>({})
  /** Parts whose pages are shown to be cut or joined, by first page */
  const [openParts, setOpenParts] = useState<number[]>([])
  /** Each page's reading; those of a PDF just added are UNREAD until they are read */
  const [readings, setReadings] = useState<ScanPageReading[] | null>(null)
  /** PDFs added to the scan: `doc` holds their pages behind the scan's */
  const [added, setAdded] = useState<ScanAddedFile[]>([])
  /**
   * What the pages of `doc` are for when it changes: a scan just opened, PDFs added to it (their
   * documents are placed, the rest stays as it is), or one taken away. `have` = read already.
   */
  const docIs = useRef<{
    why: 'opened' | 'added' | 'removed'
    have: ScanPageReading[]
    from: number
  }>({ why: 'opened', have: [], from: 0 })
  /** Pages being read */
  const [toRead, setToRead] = useState(0)
  /** Pages read so far; null = not reading */
  const [reading, setReading] = useState<number | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  /** The user started by hand before the reading ended: the app's split waits for a click */
  const touched = useRef(false)
  // Closed before it was saved: the same scan comes back as it was left
  const [kept, setKept] = useState<{ at: number; file: string } | null>(null)
  const workKeyOf = useCallback(
    (f: ScanFile): string =>
      keptKey(
        'signed-scan',
        user?.id,
        [vessel.id, vesselPolicyId || '', f.name, f.size, f.modified].join(':')
      ),
    [user?.id, vessel.id, vesselPolicyId]
  )
  const nextKey = useRef(1)
  const [offerSplit, setOfferSplit] = useState(false)
  const [zoomed, setZoomed] = useState<number | null>(null)
  const [accepts, setAccepts] = useState<Record<string, AcceptedQuotation>>({})
  const [saved, setSaved] = useState<
    | {
        id: string
        target: SignedScanTarget
        result: SignedScanResult
        instalments: string[]
        /** The quotation it accepted */
        accepts?: string
      }[]
    | null
  >(null)
  const [emailing, setEmailing] = useState(false)
  /** The vessel as the app has it: what it lacks is offered from the scan */
  const [vesselRecord, setVesselRecord] = useState<VesselRecord | null>(null)
  const [assuredLists, setAssuredLists] = useState<AssuredLists | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const alive = useRef(true)
  /** The endorsements just filed, and what they change of the vessel */
  const [filed, setFiled] = useState<FiledEndorsement[]>([])
  const [plan, setPlan] = useState<EndorsementPlan | null>(null)
  const [changesOpen, setChangesOpen] = useState(false)
  const wantDetails = useRef(false)
  const savedDetails = useRef(false)

  const openScan = useCallback(
    async (f: ScanFile): Promise<void> => {
      setBusy('Opening the scan...')
      try {
        const found = readKept<KeptScan>(workKeyOf(f))
        let files: ScanAddedFile[] = found?.value.added || []
        let data: Uint8Array | null = null
        if (files.length)
          try {
            data = ok(await window.api.scanReadJoined(f, files)).data
          } catch (e) {
            showToast(
              `Opened without the PDF you added: ${errText(e, 'it was not found')}`,
              'warning'
            )
          }
        const lost = files.length && !data ? files[0].start : Infinity
        if (!data) {
          files = []
          data = ok(await window.api.scanRead(f))
        }
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise
        if (!alive.current) {
          void pdf.loadingTask.destroy()
          return
        }
        setScan(f)
        docIs.current = { why: 'opened', have: opened?.file === f ? opened.pages : [], from: 0 }
        setDoc(pdf)
        setAdded(files)
        setSlots([firstSlot()])
        setEdits({})
        setFills({})
        setCuts([])
        setInfo({})
        setOpenParts([])
        setReadings(null)
        setReadFailed(false)
        setOfferSplit(false)
        touched.current = false
        setAccepts({})
        setKept(found && { at: found.at, file: f.name })
        if (found) {
          const w = found.value
          setSlots(w.slots)
          setEdits(w.edits)
          setFills(w.fills)
          setCuts(w.cuts.filter((c) => c < lost))
          setInfo(Object.fromEntries(Object.entries(w.info).filter(([k]) => Number(k) < lost)))
          setAccepts(w.accepts)
          nextKey.current = w.nextKey
          touched.current = true
        }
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
    [showError, showToast, firstSlot, workKeyOf, opened]
  )

  const {
    folder: scanFolder,
    files,
    error: listError,
    looking,
    load: loadScans,
    choose: chooseScanFolder
  } = useScanFolder(openScan)
  const busy = working || (looking && !opened ? 'Looking in your scan folder...' : '')

  const vesselId = vessel.id
  const wordChecks = useWordCheckStates(vesselId)
  /** The Word policy checked from here */
  const [checkingWord, setCheckingWord] = useState<string | null>(null)
  const anyType = policyTypes[0]?.id || ''
  const loadBase = useCallback(
    async (dir?: string): Promise<SignedScanTarget> =>
      ok(
        vesselPolicyId
          ? await window.api.scanTarget(vesselPolicyId, dir)
          : // No policy yet: only the folder of the vessel is looked at
            await window.api.scanNewTarget(
              { vesselId, policyTypeId: anyType, policyNumber: 'NEW' },
              dir
            )
      ),
    [vesselPolicyId, vesselId, anyType]
  )
  useEffect(() => {
    alive.current = true
    void (async () => {
      try {
        const [t, raw, rec] = await Promise.all([
          loadBase(),
          window.api.getSetting(SIGNED_SCAN_SETTINGS_KEY),
          // Without it the scan is filed all the same
          loadVesselRecord(vesselId).catch(() => null)
        ])
        if (!alive.current) return
        setBase(t)
        setSettings(parseSignedScanSettings(typeof raw === 'string' ? raw : null))
        setVesselRecord(rec)
        wantDetails.current = !!rec && (lacksDetails(rec) || !rec.hasAssureds)
        if (opened) await openScan(opened.file)
        else await loadScans(true)
      } catch (e) {
        if (alive.current) setLoadError(errText(e, 'Could not load the policy'))
      }
    })()
    return () => {
      alive.current = false
    }
  }, [loadBase, loadScans, openScan, opened, vesselId])

  useEffect(
    () => () => {
      void doc?.loadingTask.destroy()
    },
    [doc]
  )

  const total = doc?.numPages || 0
  const parts = useMemo(() => {
    const starts = [0, ...cuts].filter((s) => s < total)
    return starts.map((start, i) => {
      const end = (starts[i + 1] ?? total) - 1
      const d = info[start] || NEW_PART
      const slot = slots.some((s) => s.key === d.slot) ? d.slot : slots[0].key
      return { start, end, ...d, slot }
    })
  }, [cuts, info, total, slots])

  // Each policy with its record on the vessel, or the form of the one to add
  const policies = useMemo(
    () =>
      slots.map((slot) => {
        const record = slot.recordId
          ? undefined
          : records.find((r) => plainNumber(r.policyNumber) === plainNumber(slot.number))
        const recordId = slot.recordId || (plainNumber(slot.number) ? record?.id : undefined)
        const own = parts.filter((p) => p.slot === slot.key)
        const pageNumbers = own.flatMap((p) =>
          Array.from({ length: p.end - p.start + 1 }, (_, i) => p.start + i)
        )
        const pages = readings
          ? slots.length === 1
            ? readings
            : pageNumbers.map((i) => readings[i])
          : []
        return { slot, recordId, record, pageNumbers, pages }
      }),
    [slots, records, parts, readings]
  )
  const suggestions = useMemo(() => {
    const out: Record<string, PolicySuggestions> = {}
    for (const { slot, recordId, pages } of policies) {
      const type = policyTypes.find((t) => t.id === slot.typeId)
      if (type && !recordId)
        out[slot.key] = suggestPolicy(pages, type, characteristics, records, entities)
    }
    return out
  }, [policies, policyTypes, characteristics, records, entities])

  /** The start date on the scan (corrected by the user): it decides the year folder */
  const startOf = ({ slot, recordId, pages }: (typeof policies)[number]): string => {
    const s = suggestions[slot.key]
    if (!recordId)
      return s ? formDate(s, edits[slot.key] || NO_EDITS, characteristics, 'inception').value : ''
    const typed = fills[slot.key]
    return String(
      (typed && 'inception' in typed ? typed.inception : readScanValues(pages).inception) || ''
    )
  }
  const chosenYears = JSON.stringify(folderYears)

  // Folder, T&C and record values of each policy, asked again when its number, cover or start
  // date changes
  const wanted = JSON.stringify(
    policies.map((p) => {
      const { slot, recordId } = p
      return [
        slot.key,
        recordId || '',
        recordId || !slot.typeId || !hasRealPolicyNumber(slot.number)
          ? ''
          : `${slot.typeId}|${slot.number.trim()}`,
        chosenFolder || '',
        startOf(p),
        chosenYears
      ]
    })
  )
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      for (const [key, id, fresh, dir, start, years] of JSON.parse(wanted) as string[][]) {
        const of = [id, fresh, dir, start, years].join('|')
        const when = { start, years: JSON.parse(years) }
        if (!id && !fresh) continue
        const [policyTypeId, policyNumber] = fresh.split('|')
        void (
          id
            ? window.api.scanTarget(id, dir || null, when)
            : window.api.scanNewTarget({ vesselId, policyTypeId, policyNumber }, dir || null, when)
        )
          .then(ok)
          .then((target) => ({ of, target }))
          .catch((e) => ({ of, error: errText(e, 'Could not load the policy') }))
          .then((t) => {
            if (live) setTargets((m) => ({ ...m, [key]: t }))
          })
      }
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [wanted, vesselId])
  const ofNow = new Map(
    (JSON.parse(wanted) as string[][]).map(([key, ...of]) => [key, of.join('|')])
  )
  const targetOf = (key: string): SignedScanTarget | null => {
    const t = targets[key]
    return (t && t.of === ofNow.get(key) && t.target) || null
  }

  const tcOf = (slot: Slot): SignedScanTarget['tcs'][number] | null => {
    const tcs = targetOf(slot.key)?.tcs || []
    return tcs.find((t) => t.id === slot.tcId) || tcs[0] || null
  }
  // Counted once per T&C file (a Word conversion the first time), then stored
  const toCount = [
    ...new Set(
      slots.flatMap((s) => {
        const tc = tcOf(s)
        return tc?.kind === 'docx' ? [`${tc.id}|${targetOf(s.key)?.typeCode}`] : []
      })
    )
  ].join(',')
  useEffect(() => {
    for (const x of toCount.split(',').filter(Boolean)) {
      const [id, code] = x.split('|')
      void window.api
        .tcPageCount(code, undefined, id)
        .then((n) => {
          if (alive.current && typeof n === 'number') setTcCounts((c) => ({ ...c, [id]: n }))
        })
        .catch(() => {})
    }
  }, [toCount])

  const choosePolicyFolder = async (): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(
      chosenFolder || base?.folder || base?.suggestedFolder || undefined
    )
    if (dir && typeof dir === 'string') await setPolicyFolder(dir)
  }
  const setPolicyFolder = async (dir: string): Promise<void> => {
    try {
      const t = await loadBase(dir)
      if (t.folderError) {
        showError(t.folderError)
        return
      }
      setChosenFolder(dir)
      setFolderYears({})
      setBase(t)
    } catch (e) {
      showError(errText(e, 'Could not use this folder'))
    }
  }

  const codeOf = useCallback(
    (slot: Slot): string => {
      if (slot.recordId) return base?.typeCode || ''
      const no = plainNumber(slot.number)
      const record = no ? records.find((r) => plainNumber(r.policyNumber) === no) : undefined
      const typeId = record?.policyTypeId || slot.typeId
      return policyTypes.find((t) => t.id === typeId)?.code || ''
    },
    [records, policyTypes, base]
  )
  const typesOf = useCallback(
    (slot: Slot | undefined) =>
      settings && slot
        ? // Without a cover yet every type is offered
          codeOf(slot)
          ? typesForCover(settings, codeOf(slot))
          : settings.types
        : [],
    [settings, codeOf]
  )

  /** What the app says of a document it found, one of this policy */
  const infoOf = useCallback(
    (pages: ScanPageReading[], groups: ScanGroup[], g: ScanGroup, slot: Slot): PartInfo => {
      const type = g.kind === 'blank' ? null : typeForKind(typesOf(slot), g.kind)
      const end =
        g.kind === 'endorsement'
          ? endorsementOf(
              pages.slice(g.start, groups[groups.indexOf(g) + 1]?.start ?? pages.length)
            )
          : null
      // Issued in the app: its own subject counts
      const issued = issuedOf(
        records.find(
          (r) => slot.number && plainNumber(r.policyNumber) === plainNumber(slot.number)
        ),
        g.endorsementNumber
      )
      return {
        slot: slot.key,
        typeId: g.kind === 'blank' ? LEFT_OUT : type?.id || '',
        number: g.endorsementNumber,
        subject: issued?.subject || end?.subject || '',
        date: end?.date || issued?.date || ''
      }
    },
    [records, typesOf]
  )

  /** The policies and documents the app found on the pages */
  const applyReadings = useCallback(
    (pages: ScanPageReading[]): void => {
      const groups = groupJoinedPages(
        pages,
        added.map((a) => a.start)
      )
      const known = [
        vesselPolicyId ? base?.policyNumber : '',
        ...records.map((r) => r.policyNumber)
      ]
      const found = policiesOfScan(
        pages,
        groups,
        known.filter((n): n is string => hasRealPolicyNumber(n))
      )
      // The record the window was opened for is one of them, even under a mistyped number
      const own = plainNumber(base?.policyNumber)
      const main = vesselPolicyId
        ? found.find((f) => f.number === own) ||
          found.find((f) => nearNumber(f.number, own)) ||
          found.find((f) => f.number[0] === own[0]) ||
          found[0]
        : undefined
      const newSlots = found.map((f): Slot => {
        if (f === main) return firstSlot()
        const ownPages = groups.flatMap((g, i) =>
          f.starts.includes(g.start)
            ? pages.slice(g.start, groups[i + 1]?.start ?? pages.length)
            : []
        )
        const code = coverOf(f.number, ownPages)
        return {
          key: `p${nextKey.current++}`,
          number: f.number,
          typeId: (code && policyTypes.find((t) => t.code === code)?.id) || '',
          unsure: f.unsure
        }
      })
      if (!newSlots.length) newSlots.push(firstSlot())
      const next: Record<number, PartInfo> = {}
      let slot = newSlots[0]
      for (const g of groups) {
        const i = found.findIndex((f) => f.starts.includes(g.start))
        if (i >= 0) slot = newSlots[i]
        next[g.start] = infoOf(pages, groups, g, slot)
      }
      setSlots(newSlots)
      setEdits({})
      setFills({})
      setInfo(next)
      setCuts(groups.map((g) => g.start).filter((s) => s > 0))
      setOpenParts(groups.filter((g) => !next[g.start].typeId).map((g) => g.start))
      setOfferSplit(false)
    },
    [base, records, policyTypes, vesselPolicyId, firstSlot, infoOf, added]
  )

  /** The documents of the PDFs just added, each with its policy; what is there already stays */
  const placeAdded = useCallback(
    (pages: ScanPageReading[], from: number): void => {
      const groups = groupJoinedPages(
        pages,
        added.map((a) => a.start)
      )
      const fresh = groups.filter((g) => g.start >= from)
      const numberOf = (s: Slot): string => plainNumber(s.recordId ? base?.policyNumber : s.number)
      const found = policiesOfScan(
        pages.slice(from),
        fresh.map((g) => ({ ...g, start: g.start - from })),
        [...slots.map(numberOf), ...records.map((r) => r.policyNumber)].filter((n): n is string =>
          hasRealPolicyNumber(n)
        )
      )
      const all = [...slots]
      const slotOf = found.map((f): Slot => {
        const own =
          all.find((s) => numberOf(s) === f.number) ||
          all.find((s) => numberOf(s) && nearNumber(numberOf(s), f.number)) ||
          // Seen once only: more likely misread than another policy of the same cover
          (f.unsure ? all.find((s) => numberOf(s)[0] === f.number[0]) : undefined)
        if (own) return own
        const start = f.starts[0] + from
        const code = coverOf(f.number, pages.slice(start))
        const made: Slot = {
          key: `p${nextKey.current++}`,
          number: f.number,
          typeId: (code && policyTypes.find((t) => t.code === code)?.id) || '',
          unsure: f.unsure
        }
        // The first policy may still be an empty form: nothing was read on the scan
        const blank = all.findIndex((s) => !s.recordId && !s.number.trim() && !s.typeId)
        if (blank >= 0) {
          made.key = all[blank].key
          all[blank] = made
        } else all.push(made)
        return made
      })
      const next: Record<number, PartInfo> = {}
      // Without a number on it: the policy that has no policy document yet
      let slot =
        all.find(
          (s) =>
            !parts.some(
              (p) =>
                p.slot === s.key && typesOf(s).find((t) => t.id === p.typeId)?.kind === 'policy'
            )
        ) || all[0]
      for (const g of fresh) {
        const i = found.findIndex((f) => f.starts.includes(g.start - from))
        if (i >= 0) slot = slotOf[i]
        next[g.start] = infoOf(pages, groups, g, slot)
      }
      setSlots(all)
      setInfo((m) => ({
        ...Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) < from)),
        ...next
      }))
      setCuts((c) => [...c.filter((x) => x < from), ...fresh.map((g) => g.start)])
      setOpenParts((o) => [
        ...o.filter((x) => x < from),
        ...fresh.filter((g) => !next[g.start].typeId).map((g) => g.start)
      ])
    },
    [added, base, slots, records, policyTypes, parts, typesOf, infoOf]
  )

  /** The scan with these PDFs behind it, in place of the pages shown now */
  const showJoined = async (
    files: (Pick<ScanAddedFile, 'path'> & Partial<ScanAddedFile>)[]
  ): Promise<{ pdf: PDFDocumentProxy; files: ScanAddedFile[] } | null> => {
    const joined = ok(await window.api.scanReadJoined(scan as ScanFile, files))
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(joined.data) }).promise
    if (alive.current) return { pdf, files: joined.added }
    void pdf.loadingTask.destroy()
    return null
  }
  const addPdfs = async (paths: string[]): Promise<void> => {
    setBusy('Adding the PDF...')
    try {
      const r = await showJoined([...added, ...paths.map((path) => ({ path }))])
      if (!r) return
      const starts = r.files.slice(added.length).map((a) => a.start)
      docIs.current = { why: 'added', have: readings || [], from: starts[0] }
      touched.current = true
      setCuts((c) => [...c, ...starts])
      setInfo((m) => ({ ...m, ...Object.fromEntries(starts.map((x) => [x, NEW_PART])) }))
      if (readings)
        setReadings(Array.from({ length: r.pdf.numPages }, (_, i) => readings[i] || UNREAD))
      setAdded(r.files)
      setDoc(r.pdf)
    } catch (e) {
      showError(errText(e, 'The PDF could not be added'))
    } finally {
      setBusy('')
    }
  }
  const removePdf = async (file: ScanAddedFile): Promise<void> => {
    setBusy('Removing the PDF...')
    try {
      const r = await showJoined(added.filter((a) => a !== file))
      if (!r) return
      const end = file.start + file.pages
      const left = readings?.filter((_, i) => i < file.start || i >= end) || null
      const moved = (page: number): number[] =>
        page < file.start ? [page] : page >= end ? [page - file.pages] : []
      docIs.current = { why: 'removed', have: left || [], from: 0 }
      // The PDF after it starts a document of its own, also when it was joined to this one
      setCuts((c) =>
        [...new Set([...c, end])]
          .flatMap(moved)
          .filter((x) => x < r.pdf.numPages)
          .sort((a, b) => a - b)
      )
      setInfo((m) =>
        Object.fromEntries(
          Object.entries(m).flatMap(([k, v]) => moved(Number(k)).map((x) => [x, v]))
        )
      )
      setOpenParts((o) => o.flatMap(moved))
      // A policy that came with it goes with it
      setSlots((l) => {
        const kept = l.filter((s) => {
          const own = parts.filter((p) => p.slot === s.key)
          return (
            s.recordId || !own.length || own.some((p) => p.start < file.start || p.start >= end)
          )
        })
        return kept.length ? kept : [firstSlot()]
      })
      setZoomed(null)
      setReadings(left)
      setAdded(r.files)
      setDoc(r.pdf)
    } catch (e) {
      showError(errText(e, 'The PDF could not be removed'))
    } finally {
      setBusy('')
    }
  }

  const keptRef = useRef(false)
  useEffect(() => {
    keptRef.current = !!kept
  }, [kept])
  useEffect(() => {
    if (!scan || !doc || saved) return
    // Its documents are placed first
    if (docIs.current.why === 'added') return
    if (!touched.current && ![edits, fills, accepts].some((m) => Object.keys(m).length)) return
    touched.current = true
    keepWork<KeptScan>(workKeyOf(scan), {
      slots,
      edits,
      fills,
      cuts,
      info,
      accepts,
      nextKey: nextKey.current,
      added
    })
  }, [scan, doc, saved, slots, edits, fills, cuts, info, accepts, added, workKeyOf])
  const startAgain = (): void => {
    if (scan) forgetWork(workKeyOf(scan))
    setKept(null)
    touched.current = false
    setAccepts({})
    if (readings) applyReadings(readings)
    else {
      setSlots([firstSlot()])
      setEdits({})
      setFills({})
      setCuts([])
      setInfo({})
    }
  }

  const applyRef = useRef({ applyReadings, placeAdded })
  useEffect(() => {
    applyRef.current = { applyReadings, placeAdded }
  }, [applyReadings, placeAdded])
  const knownNumbers = useMemo(() => records.map((r) => plainNumber(r.policyNumber)), [records])
  useEffect(() => {
    if (!doc) return
    let live = true
    void (async () => {
      const { why, have, from } = docIs.current
      const count = doc.numPages - have.length
      setToRead(count)
      if (count > 0) setReading(0)
      const r =
        count > 0
          ? await readScan(
              doc,
              knownNumbers,
              wantDetails.current,
              () => live,
              setReading,
              have
            ).catch(() => null)
          : { pages: have, failed: 0 }
      if (!live) return
      setReading(null)
      docIs.current = { why: 'removed', have, from: 0 }
      if (!r || (count > 0 && r.failed === count)) {
        // The pages read before stay
        if (have.length)
          setReadings(Array.from({ length: doc.numPages }, (_, i) => have[i] || UNREAD))
        setReadFailed(true)
        return
      }
      setReadFailed(false)
      setReadings(r.pages)
      if (why === 'added') applyRef.current.placeAdded(r.pages, from)
      else if (why === 'removed' || keptRef.current) return
      else if (touched.current) setOfferSplit(true)
      else applyRef.current.applyReadings(r.pages)
    })()
    return () => {
      live = false
    }
  }, [doc, knownNumbers])

  // What the scan says of the vessel, against its record
  // (an endorsement says what changes: offered after saving)
  const scanned = useMemo(() => {
    if (!readings) return null
    const groups = groupJoinedPages(
      readings,
      added.map((a) => a.start)
    )
    return readScannedVessel(
      groups.flatMap((g, i) =>
        g.kind === 'endorsement'
          ? []
          : readings.slice(g.start, groups[i + 1]?.start ?? readings.length)
      )
    )
  }, [readings, added])
  /** Pages of another vessel say nothing of this one */
  const ofThisVessel =
    !!readings &&
    !!scanned &&
    (scanned.imo && vesselRecord?.now.imoNumber
      ? scanned.imo === vesselRecord.now.imoNumber.trim()
      : !vesselProblem(readings, vessel))
  const compared = useMemo(
    () =>
      vesselRecord && scanned && ofThisVessel
        ? compareWithScan(vesselRecord, scanned)
        : { fill: {}, different: [] },
    [vesselRecord, scanned, ofThisVessel]
  )
  const canAddAssureds =
    ofThisVessel &&
    !!scanned?.assureds.length &&
    !!vesselRecord &&
    !vesselRecord.hasAssureds &&
    hasPermission('assureds:manage')
  const notOnVessel =
    ofThisVessel && vesselRecord && scanned ? assuredsNotOn(vesselRecord, scanned) : []
  const toAdd = [
    ...(hasPermission('vessels:edit')
      ? Object.keys(compared.fill).map((k) =>
          PARTICULAR_LABELS[k as keyof typeof PARTICULAR_LABELS].toLowerCase()
        )
      : []),
    ...(canAddAssureds ? ['assureds'] : [])
  ].join(', ')
  // They open by themselves once per scan
  useEffect(() => {
    if (!canAddAssureds || assuredLists) return
    let live = true
    void loadAssuredLists()
      .then((l) => live && setAssuredLists(l))
      .catch((e) => showError(errText(e, 'The companies could not be loaded')))
    return () => {
      live = false
    }
  }, [canAddAssureds, assuredLists, showError])
  const detailsReady = !!toAdd && (!canAddAssureds || !!assuredLists)
  const [offeredFor, setOfferedFor] = useState<ScanFile | null>(
    (detailsAsked && opened?.file) || null
  )
  if (detailsReady && offeredFor !== scan && base?.folder) {
    setOfferedFor(scan)
    setDetailsOpen(true)
  }
  const reloadVessel = (): void => {
    onVesselChanged?.()
    void loadVesselRecord(vesselId)
      .then((r) => r && alive.current && setVesselRecord(r))
      .catch(() => {})
  }

  const setPart = (start: number, patch: Partial<PartInfo>): void => {
    touched.current = true
    setInfo((m) => ({ ...m, [start]: { ...(m[start] || NEW_PART), ...patch } }))
  }
  const cutBefore = (page: number, slot: string): void => {
    touched.current = true
    setCuts((c) => [...new Set([...c, page])].sort((a, b) => a - b))
    setInfo((m) => ({ ...m, [page]: { ...NEW_PART, slot } }))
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
  const patchSlot = (key: string, patch: Partial<Slot>): void => {
    touched.current = true
    setSlots((l) => l.map((s) => (s.key === key ? { ...s, ...patch } : s)))
  }
  const addSlot = (): void => {
    touched.current = true
    setSlots((l) => [...l, { key: `p${nextKey.current++}`, number: '', typeId: '', unsure: false }])
  }
  const removeSlot = (key: string): void => {
    touched.current = true
    const to = slots.filter((s) => s.key !== key)[0].key
    setInfo((m) =>
      Object.fromEntries(
        Object.entries(m).map(([k, v]) => [k, v.slot === key ? { ...v, slot: to } : v])
      )
    )
    setSlots((l) => l.filter((s) => s.key !== key))
  }

  type Part = (typeof parts)[number]
  const pagesOf = (p: Part): number[] =>
    Array.from({ length: p.end - p.start + 1 }, (_, i) => p.start + i)
  /** Pages of the scan itself, before those of the added PDFs */
  const scanPages = added[0]?.start ?? total
  const leftOut = parts.filter((p) => p.typeId === LEFT_OUT)

  /** Everything the window shows of one policy */
  const views = policies.map((policy) => {
    const { slot, recordId, record, pageNumbers, pages } = policy
    const target = targetOf(slot.key)
    const types = typesOf(slot)
    const tc = tcOf(slot)
    const own = parts
      .filter((p) => p.slot === slot.key)
      .map((p) => ({ ...p, type: types.find((t) => t.id === p.typeId) || null }))
    type OwnPart = (typeof own)[number]
    const suffixOf = (p: OwnPart): number =>
      p.type?.kind === 'document' ? cardSuffixOf(readings?.[p.start]) : 1
    const kept = own.filter((p) => p.type)
    const policyParts = kept.filter((p) => p.type?.kind === 'policy')
    /** "Page x of N" of the signed pages: N read on two of them (the stamp often covers one) */
    const totals = policyParts
      .flatMap(pagesOf)
      .map((i) => readings?.[i]?.pageOf?.total)
      .filter((t): t is number => !!t)
    const signedTotal = totals.find((x) => totals.filter((y) => y === x).length > 1) || null
    // A policy that came as a PDF may hold its T&C: "of 31" on its 31 pages, more than the T&C alone
    const policyPages = policyParts.flatMap(pagesOf).length
    const tcPages = (tc && tcCounts[tc.id]) || 0
    const tcInside =
      policyPages > 0 &&
      (slot.tcInside ?? (signedTotal === policyPages && policyPages > (tcPages || 10)))
    const nameOf = (p: OwnPart): string =>
      settings && target && p.type
        ? signedScanFileName(
            settings,
            p.type,
            { ...target, tc: tc || tcInside ? 'docx' : 'none' },
            { endorsementNumber: p.number, subject: p.subject, cardSuffix: suffixOf(p) }
          )
        : ''
    // Parts with the same file name are one document: a blank page scanned in its middle is cut out
    const byName = new Map<string, OwnPart[]>()
    for (const p of kept) {
      const k = nameOf(p).toLowerCase() || p.typeId
      byName.set(k, [...(byName.get(k) || []), p])
    }
    const docs = [...byName.values()]
    const values = readings ? readScanValues(pages) : null
    const number = recordId
      ? record?.policyNumber || target?.policyNumber || ''
      : slot.number.trim()
    const label = `${target?.typeName || policyTypes.find((t) => t.id === slot.typeId)?.name || 'New'} Policy ${number}`

    // What the pages say against the policy's number
    const others = readings && number ? otherPolicyNumbers(pages, number) : []
    const pageNo = (n: number): number => (slots.length === 1 ? n : pageNumbers[n - 1] + 1)
    const wrongScan =
      !!slot.recordId &&
      others.length > 0 &&
      !pages.some((p) => p.policyNumber && !others.some((o) => o.number === p.policyNumber))
    const numberWarning = !others.length
      ? ''
      : wrongScan
        ? `This scan shows policy ${others.map((o) => o.number).join(', ')}, but the policy here is ${number}. Check that it is the right scan, or correct the policy number.`
        : `${others
            .map(
              (o) =>
                `${o.pages.length > 1 ? `Pages ${o.pages.map(pageNo).join(', ')} show` : `Page ${pageNo(o.pages[0])} shows`} ${o.number}`
            )
            .join('; ')}, not ${number}. Check it.`

    const vesselWarning = readings && pages.length ? vesselProblem(pages, vessel) : ''

    // An existing record: its empty period and premium are filled. The scan's premium is in one
    // currency; another one on the record is not filled
    const fields = (recordId ? target?.fields || [] : []).filter(
      (f) =>
        f.key !== 'premium' ||
        (values?.currency === target?.currency &&
          !(target?.typeCode === 'H' && values?.increasedValue))
    )
    const toFill = fields.filter((f) => f.current === null && values?.[f.key])
    const different = fields.filter(
      (f) => f.current !== null && values?.[f.key] && values[f.key] !== f.current
    )
    // A pro-rata policy: its yearly premium, where the record has none
    const annual =
      recordId &&
      !target?.appPolicy &&
      !(target?.typeCode === 'H' && values?.increasedValue) &&
      values?.currency === target?.currency &&
      !records.find((r) => r.id === recordId)?.annualPremium
        ? values?.annualPremium || null
        : null
    // The premium before NCB / UPCC, when the record's premium is (or becomes) the scan's
    const rec = recordId ? records.find((r) => r.id === recordId) : undefined
    const rateOf = (name: string): number | null =>
      parseRecordRate(
        rec?.values?.find((x) => (x.characteristicName || '').trim().toUpperCase() === name)
          ?.valueText
      ).pct
    const premiumField = fields.find((f) => f.key === 'premium')
    const shortScan = shortPeriodDays(values?.inception, values?.end) > 0
    const beforeDiscount =
      rec &&
      !target?.appPolicy &&
      !rec.premiumBeforeDiscount &&
      premiumField &&
      (premiumField.current === null || premiumField.current === values?.premium)
        ? premiumBeforeDiscount(
            shortScan ? values?.annualPremium : values?.premium,
            rateOf('NCB'),
            rateOf('UPCC')
          )
        : null
    const fillValue = (f: SignedScanField): string | number | null => {
      const e = fills[slot.key]
      return e && f.key in e ? (e[f.key] ?? null) : values?.[f.key] || null
    }

    const s = suggestions[slot.key]
    const form = recordId
      ? ''
      : s
        ? formProblem(s, edits[slot.key] || NO_EDITS, characteristics)
        : ''
    const of = slots.length > 1 ? `${number || 'New policy'}: ` : ''
    const twin = slots.find(
      (x) => x !== slot && !x.recordId && plainNumber(x.number) === plainNumber(number)
    )
    const problem = own.some((p) => !p.typeId)
      ? `Choose the type of ${own
          .filter((p) => !p.typeId)
          .map((p) => pageRange(p.start + 1, p.end + 1))
          .join(', ')}.`
      : !recordId && !slot.typeId
        ? `${of}choose the policy type.`
        : !recordId && !hasRealPolicyNumber(slot.number)
          ? `${of}enter the policy number.`
          : twin && plainNumber(number)
            ? `${number} is there twice: remove one of them.`
            : form
              ? `${of}${form}.`
              : kept.some(
                    (p) => p.type?.kind === 'endorsement' && !(p.number.trim() && p.subject.trim())
                  )
                ? `${of}enter the number and the subject of the endorsement.`
                : docs.filter((d) => d[0].type?.kind === 'policy').length > 1 ||
                    docs.some((d) => new Set(d.map((p) => p.typeId)).size > 1)
                  ? `${of}two different document types give the same file or are both the policy: check the types.`
                  : kept.length === 0
                    ? slots.length > 1
                      ? `${of}no document. Remove this policy.`
                      : 'Nothing to save: every page is left out.'
                    : targets[slot.key]?.of === ofNow.get(slot.key) && targets[slot.key]?.error
                      ? `${of}${targets[slot.key].error}`
                      : !target
                        ? 'Loading the policy...'
                        : target.appPolicy && policyParts[0]
                          ? target.appPolicy.signed
                            ? `${of}${number} was made in the app and is signed there already. Choose Leave out for its pages, or open the policy.`
                            : `${of}${number} was made in the app: its signed pages are added on its own page, with Sign, Already signed by hand.`
                          : target.appPolicy && !kept.some((p) => p.type?.kind === 'endorsement')
                            ? `${of}the scan holds no endorsement of ${number}, made in the app.`
                            : policyParts[0] && !tcInside && tc?.kind === 'html'
                              ? `${of}this cover's T&C is written in the app. Upload its Word file in Policy Settings, T&C Templates, to add it to a scan.`
                              : !target.folder
                                ? target.folderError || 'Choose the policy folder.'
                                : target.askYears && !folderYears[target.startYear]
                                  ? 'Choose the year folder.'
                                  : ''
    return {
      slot,
      recordId,
      start: startOf(policy),
      target,
      types,
      tc,
      own,
      docs,
      nameOf,
      suffixOf,
      policyParts,
      policyPages,
      tcInside,
      values,
      number,
      label,
      vesselWarning,
      numberWarning,
      toFill,
      annual,
      beforeDiscount,
      different,
      fillValue,
      signedTotal,
      problem
    }
  })
  type View = (typeof views)[number]
  const problem = settings && doc ? views.find((v) => v.problem)?.problem || '' : ''

  const canAddress = hasPermission('entities:addresses')
  const planChanges = async (list: FiledEndorsement[], offer: boolean): Promise<void> => {
    try {
      const p = await planEndorsements(vesselId, list, {
        particulars: hasPermission('vessels:edit'),
        companies: hasPermission('assureds:manage'),
        addresses: canAddress
      })
      setPlan(p)
      // An old endorsement may have been overtaken: only offered
      setChangesOpen(offer && !!p && !p.caution)
    } catch (e) {
      showError(errText(e, 'What the endorsement changes could not be compared with the vessel'))
    }
  }

  /** The record of a policy that is not on the vessel yet */
  const newOf = (v: View): SignedScanNewPolicy =>
    newPolicyOf(
      suggestions[v.slot.key],
      edits[v.slot.key] || NO_EDITS,
      { vesselId, policyTypeId: v.slot.typeId, policyNumber: v.number },
      characteristics,
      localTodayISO()
    )

  const save = async (): Promise<void> => {
    if (!scan || problem) return
    const warnings = views
      .flatMap((v) => [v.vesselWarning && `${v.label}: ${v.vesselWarning}`, v.numberWarning])
      .filter(Boolean)
    for (const v of views)
      if (v.policyParts[0] && !v.tc && !v.tcInside)
        warnings.push(
          `There is no T&C for ${v.target?.typeName} in Policy Settings: the policy will be saved without it.`
        )
    if (leftOut.length)
      warnings.push(
        `Left out: ${leftOut.map((p) => pageRange(p.start + 1, p.end + 1)).join(', ')}.${
          leftOut.some((p) => p.start < scanPages)
            ? ' The scan is removed after saving, so these pages are not kept.'
            : ''
        }`
      )
    for (const v of views) {
      if (v.recordId) continue
      const made = newOf(v)
      if (made.status !== 'active') continue
      const day = (re: RegExp): string =>
        made.values.find((x) => {
          const c = characteristics.find((y) => y.id === x.characteristicId)
          return !!c && c.fieldType === 'date' && re.test(c.name)
        })?.valueDate || ''
      const typeName = policyTypes.find((t) => t.id === v.slot.typeId)?.name || ''
      const twins = await sameDays(vesselId, {
        typeId: v.slot.typeId,
        from: day(/inception|start/i),
        to: day(/end|expir/i)
      }).catch(() => [])
      if (twins.length) warnings.push(sameDaysText(vessel?.name || 'The vessel', typeName, twins))
    }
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
      views.some((v) => v.policyParts[0] && v.tc && !v.tcInside)
        ? 'Adding the T&C and saving. This can take a minute...'
        : 'Saving...'
    )
    try {
      const r = ok(
        await window.api.scanSave({
          scan,
          added,
          chosenFolder,
          leftOut: leftOut.flatMap(pagesOf),
          policies: views.map((v): SignedScanPolicyRequest => ({
            vesselPolicyId: v.recordId,
            create: v.recordId ? undefined : newOf(v),
            when: { start: v.start, years: folderYears },
            parts: v.docs.map((d) => ({
              typeId: d[0].typeId,
              pages: d.flatMap(pagesOf),
              ...(v.suffixOf(d[0]) > 1 && { cardSuffix: v.suffixOf(d[0]) }),
              ...(d[0].type?.kind === 'endorsement' && {
                endorsementNumber: d[0].number.trim(),
                subject: d[0].subject.trim(),
                effectiveDate: d[0].date
              })
            })),
            tcId: v.tc?.id,
            tcInside: v.tcInside,
            fill: v.toFill.flatMap((f): SignedScanFill[] => {
              const x = v.fillValue(f)
              if (!x) return []
              return typeof x === 'number'
                ? [{ characteristicId: f.characteristicId, valueAmount: x }]
                : [{ characteristicId: f.characteristicId, valueDate: x }]
            }),
            annualPremium: v.annual || undefined,
            premiumBeforeDiscount: v.beforeDiscount || undefined,
            instalments: v.values?.instalments || [],
            acceptedQuotationId:
              accepts[v.slot.key]?.id ?? (accepts[v.slot.key] as null | undefined)
          }))
        })
      )
      forgetWork(workKeyOf(scan))
      setSaved(
        r.policies.map((p, i) => ({
          id: p.vesselPolicyId,
          target: views[i].target as SignedScanTarget,
          result: p.result,
          instalments: views[i].values?.instalments || [],
          accepts: accepts[views[i].slot.key]?.reference
        }))
      )
      onSaved?.()
      const endorsements = views.flatMap((v, i) =>
        v.docs
          .filter((d) => d[0].type?.kind === 'endorsement' && readings)
          .map((d): FiledEndorsement => {
            const own = records.find((x) => x.id === v.recordId)
            return {
              policyId: r.policies[i].vesselPolicyId,
              policyNumber: v.number,
              active: !own || own.status === 'active',
              number: d[0].number.trim(),
              subject: d[0].subject.trim(),
              date: d[0].date,
              page: d[0].start,
              reading: endorsementOf(
                d.flatMap(pagesOf).map((n) => (readings as ScanPageReading[])[n])
              )
            }
          })
      )
      if (endorsements.length) {
        setFiled(endorsements)
        await planChanges(endorsements, true)
      }
      for (const p of r.policies)
        if (p.result.fillError)
          showToast(
            `The documents are saved, but the policy record was not completed: ${p.result.fillError}`,
            'warning'
          )
      if (r.scanDeleteError)
        showToast(
          `The documents are saved, but the scan could not be deleted from the scan folder. ${r.scanDeleteError}`,
          'warning'
        )
    } catch (e) {
      showError(errText(e, 'The documents were not saved. The scan is still in its folder.'))
    } finally {
      setBusy('')
    }
  }

  const ownPage = views.find((v) => v.target?.appPolicy && v.policyParts[0])?.target?.appPolicy
  const openOwnPage = (): void => {
    if (!ownPage) return
    window.dispatchEvent(
      new CustomEvent('app-open-record', { detail: { type: 'policy', id: ownPage.id } })
    )
    close()
  }
  const close = (): void => {
    if (busy.startsWith('Adding') || busy.startsWith('Saving')) return
    if (doc && !saved && touched.current)
      showToast('Not saved yet, but kept on this PC: open the scan again to go on with it', 'info')
    onClose()
  }

  /** The T&C behind the policy, and whether the signed pages already count them */
  const tcNote = (v: View): React.JSX.Element | null => {
    if (!v.target) return null
    const n = v.policyPages
    if (v.tcInside)
      return <p className="scan-note">Saved as it is, {plural(n, 'page')}: no T&amp;C is added.</p>
    if (!v.tc)
      return (
        <p className="scan-differs">
          <TriangleAlert size={14} /> No T&amp;C will be added: {v.target.typeName} has none in
          Policy Settings.
        </p>
      )
    if (v.tc.kind === 'html') return null
    const tcPages = tcCounts[v.tc.id]
    if (!tcPages) return <p className="scan-note">The T&amp;C is added. Counting its pages...</p>
    const all = n + tcPages
    if (v.signedTotal && v.signedTotal !== all)
      return (
        <p className="scan-differs">
          <TriangleAlert size={14} /> The signed pages say &quot;of {v.signedTotal}&quot;, but the
          policy with its T&amp;C has {all} pages.
        </p>
      )
    return (
      <p className="scan-note">
        T&amp;C added: pages {n + 1} to {all}.
        {v.signedTotal
          ? ' The signed pages say the same.'
          : ` The signed pages must say "of ${all}".`}
      </p>
    )
  }

  /** Values for the empty fields of a record the vessel already has */
  const recordValues = (v: View): React.JSX.Element | null =>
    v.toFill.length > 0 || v.different.length > 0 || v.annual || v.beforeDiscount ? (
      <section className="scan-values">
        {v.toFill.length > 0 && (
          <>
            <b>Read from the scan, added to the policy when you save</b>
            <div className="scan-values-row">
              {v.toFill.map((f) => {
                const setFill = (x: string | number | null): void =>
                  setFills((m) => ({ ...m, [v.slot.key]: { ...m[v.slot.key], [f.key]: x } }))
                const x = v.fillValue(f)
                return (
                  <Field key={f.key} label={f.name}>
                    {f.key === 'premium' ? (
                      <MoneyInput
                        aria-label={f.name}
                        value={typeof x === 'number' ? x : undefined}
                        onChange={(n) => setFill(n ?? null)}
                      />
                    ) : (
                      <DateInput
                        aria-label={f.name}
                        value={String(x || '')}
                        onChange={(e) => setFill(e.target.value)}
                      />
                    )}
                  </Field>
                )
              })}
            </div>
          </>
        )}
        {v.annual && (
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Pro-rata policy: the annual premium {fieldText(v.annual)} is added too.
          </p>
        )}
        {v.beforeDiscount && (
          <p className="muted" style={{ margin: '6px 0 0' }}>
            The premium before discount, worked out as {fieldText(v.beforeDiscount)}, is added too.
          </p>
        )}
        {v.different.map((f) => (
          <p key={f.key} className="scan-differs">
            <TriangleAlert size={14} /> {f.name}: the scan says{' '}
            {fieldText(v.values?.[f.key] as string | number)}, the policy record says{' '}
            {fieldText(f.current as string | number)}. The record is not changed.
          </p>
        ))}
      </section>
    ) : null

  const partView = (v: View, p: View['own'][number], pdf: PDFDocumentProxy): React.JSX.Element => {
    const i = parts.findIndex((x) => x.start === p.start)
    const count = p.end - p.start + 1
    const open = openParts.includes(p.start)
    const policyPart = v.policyParts[0]
    const from = added.find((a) => p.start >= a.start && p.start < a.start + a.pages)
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
            <PdfPage doc={pdf} page={p.start} width={560} />
          </button>
          <div className="scan-row-info">
            <select
              aria-label={`Type of document ${i + 1}`}
              value={p.typeId}
              onChange={(e) => {
                const typeId = e.target.value
                const end =
                  !p.subject &&
                  readings &&
                  v.types.find((t) => t.id === typeId)?.kind === 'endorsement'
                    ? endorsementOf(pagesOf(p).map((n) => readings[n]))
                    : null
                setPart(p.start, {
                  typeId,
                  ...(end && { subject: end.subject, date: p.date || end.date })
                })
              }}
            >
              <option value="">Choose type...</option>
              {v.types.map((t) => (
                <option key={t.id} value={t.id}>
                  {signedScanTypeLabel(t)}
                </option>
              ))}
              <option value={LEFT_OUT}>Leave out (blank page, copy)</option>
            </select>
            {slots.length > 1 && (
              <select
                aria-label={`Policy of document ${i + 1}`}
                value={p.slot}
                onChange={(e) => setPart(p.start, { slot: e.target.value, typeId: '' })}
              >
                {views.map((x) => (
                  <option key={x.slot.key} value={x.slot.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            )}
            {p.type?.kind === 'endorsement' && (
              <div className="scan-end">
                <input
                  type="text"
                  aria-label="Endorsement number"
                  placeholder="No."
                  value={p.number}
                  onChange={(e) => {
                    const issued = issuedOf(
                      records.find((r) => r.id === v.recordId),
                      e.target.value
                    )
                    setPart(p.start, {
                      number: e.target.value,
                      ...(issued &&
                        !p.subject && { subject: issued.subject, date: p.date || issued.date })
                    })
                  }}
                  style={{ width: 70 }}
                />
                <input
                  type="text"
                  aria-label="Endorsement subject"
                  placeholder="Subject, e.g. Flag"
                  value={p.subject}
                  onChange={(e) => setPart(p.start, { subject: e.target.value })}
                  style={{ flex: 1, minWidth: 140 }}
                />
                <DateInput
                  aria-label="Effective date"
                  title="Effective date"
                  value={p.date}
                  onChange={(e) => setPart(p.start, { date: e.target.value })}
                />
              </div>
            )}
            <div className="scan-row-name">
              {p.type && <span>{v.nameOf(p)}</span>}{' '}
              <span className="muted">
                {pageRange(p.start + 1, p.end + 1)}
                {from && `, from ${from.name}`}
                {(v.docs.find((d) => d.includes(p))?.length || 0) > 1 &&
                  ', joined into one file with the same name'}
              </span>
            </div>
            {p.type?.kind === 'document' && v.docs.some((d) => d.indexOf(p) > 0) && (
              <p className="scan-note">
                The same document as above. If it is a second copy, choose Leave out.
              </p>
            )}
            {p === policyPart && (
              <label className="scan-mail-tick">
                <input
                  type="checkbox"
                  checked={v.tcInside}
                  onChange={(e) => patchSlot(v.slot.key, { tcInside: e.target.checked })}
                />
                The T&amp;C are already in these pages
              </label>
            )}
            {p === policyPart && tcNote(v)}
            {p === policyPart && !v.tcInside && v.target && v.tc && v.target.tcs.length > 1 && (
              <select
                aria-label="T&C added behind the policy"
                value={v.tc.id}
                onChange={(e) => patchSlot(v.slot.key, { tcId: e.target.value })}
              >
                {v.target.tcs.map((t) => (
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
                      onClick={() => cutBefore(page, p.slot)}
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
                    <PdfPage doc={pdf} page={page} width={130} />
                    <span>{page + 1}</span>
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    )
  }

  const title = `Signed scan: ${vesselPolicyId && base ? `${base.policyNumber} - ` : ''}${vessel.name}`

  let body: React.JSX.Element
  if (loadError) body = <p className="field-error">{loadError}</p>
  else if (saved)
    body = (
      <div>
        {saved.map(({ id, target, result, accepts: quotation }) => (
          <div key={id} style={{ marginBottom: 14 }}>
            <p style={{ margin: '0 0 4px' }}>
              <b>
                {target.typeName} Policy {target.policyNumber}
              </b>
              : {plural(result.files.length, 'document')} saved in {result.folder}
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
            {quotation && !result.fillError && (
              <p className="scan-note" style={{ margin: '4px 0 0' }}>
                Quotation {quotation} accepted.
              </p>
            )}
          </div>
        ))}
        {plan && !changesOpen && (
          <p className="scan-note" role="status">
            {plan.caution || 'The endorsement changes details of the vessel.'}{' '}
            <button className="btn-secondary btn-sm" onClick={() => setChangesOpen(true)}>
              See the changes
            </button>
          </p>
        )}
      </div>
    )
  else if (base && !base.folder)
    // Asked once per vessel, before anything else; the scan is read meanwhile
    body = (
      <VesselFolderAsk
        vessel={{ id: vesselId, name: vessel.name }}
        suggested={base.suggestedFolder}
        error={base.folderError}
        onChoose={() => void choosePolicyFolder()}
        onUse={setPolicyFolder}
      />
    )
  else if (doc && base)
    body = (
      <div aria-busy={!!busy}>
        {reading !== null && (
          <div className="scan-reading" role="status">
            <span>
              <Loader2 size={14} className="spin" /> Reading the pages and naming the documents...{' '}
              {reading} of {toRead}
            </span>
            <progress max={toRead} value={reading} />
          </div>
        )}
        {kept && <KeptNote at={kept.at} onAgain={startAgain} />}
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
        {detailsReady && !detailsOpen && (
          <p className="scan-note" role="status">
            Missing on the vessel, and on the scan: {toAdd}.{' '}
            <button className="btn-secondary btn-sm" onClick={() => setDetailsOpen(true)}>
              Add to the vessel
            </button>
          </p>
        )}
        {compared.different.map((d) => (
          <p key={d.label} className="scan-differs">
            <TriangleAlert size={14} /> {d.label}: the scan says {d.scan}, the vessel&apos;s record
            says {d.now}. The record is not changed.
          </p>
        ))}
        {notOnVessel.map((a) => (
          <p key={`${a.name}|${a.role}`} className="scan-differs">
            <TriangleAlert size={14} /> {a.name}
            {a.role && ` (${a.role})`} is an assured on the scan, not on the vessel. Add it on the
            Assured tab if it is right.
          </p>
        ))}
        {views.map((v) => {
          // One known policy: only its documents, as before
          const plain = slots.length === 1 && !!v.slot.recordId
          const existing = records.find((r) => r.id === v.recordId)
          const content = (
            <>
              {v.vesselWarning && (
                <p className="scan-warning" role="alert">
                  <TriangleAlert size={16} /> {v.vesselWarning}
                </p>
              )}
              {v.numberWarning && (
                <p className="scan-warning" role="alert">
                  <TriangleAlert size={16} /> {v.numberWarning}
                </p>
              )}
              {v.recordId
                ? recordValues(v)
                : reading === null && (
                    <ScanPolicyForm
                      types={policyTypes}
                      typeId={v.slot.typeId}
                      number={v.slot.number}
                      unsure={v.slot.unsure}
                      onType={(typeId) => {
                        patchSlot(v.slot.key, { typeId, tcId: undefined })
                        setEdits((m) => ({ ...m, [v.slot.key]: NO_EDITS }))
                      }}
                      onNumber={(number) => patchSlot(v.slot.key, { number, unsure: false })}
                      suggestions={suggestions[v.slot.key] || null}
                      edits={edits[v.slot.key] || NO_EDITS}
                      onEdit={(patch) => {
                        touched.current = true
                        setEdits((m) => ({
                          ...m,
                          [v.slot.key]: { ...(m[v.slot.key] || NO_EDITS), ...patch }
                        }))
                      }}
                      characteristics={characteristics}
                      conditions={conditions}
                      entities={entities}
                      onEntity={onEntity}
                    />
                  )}
              {reading === null &&
                v.policyParts.length > 0 &&
                !v.target?.appPolicy &&
                wordChecks.states
                  .filter((s) => s.number === v.number && s.state !== 'ok')
                  .map((s) => (
                    <WordCheckLine
                      key={s.number}
                      state={s}
                      onCheck={() => setCheckingWord(s.number)}
                    />
                  ))}
              {reading === null && v.target && !v.target.appPolicy && (
                <AcceptQuotation
                  vesselId={vesselId}
                  policyTypeId={existing?.policyTypeId || v.slot.typeId}
                  start={recordedStart(existing) || v.start}
                  policyId={v.recordId}
                  value={accepts[v.slot.key]}
                  onChange={(x) => setAccepts((m) => ({ ...m, [v.slot.key]: x }))}
                />
              )}
              {v.own.map((p) => partView(v, p, doc))}
              {reading === null &&
                readings &&
                v.target &&
                !v.target.appPolicy &&
                !v.policyParts.length &&
                !existing?.signedFolder &&
                v.own.some((p) => p.type?.kind === 'document') && (
                  <p className="scan-differs">
                    <TriangleAlert size={14} /> The policy itself is not in this scan. If you have
                    it as a PDF, add it below.
                  </p>
                )}
            </>
          )
          if (plain) return <div key={v.slot.key}>{content}</div>
          return (
            <section key={v.slot.key} className="scan-policy">
              {reading === null && (
                <div className="scan-policy-head">
                  <h3>{v.label}</h3>
                  <span className="muted">
                    {v.recordId ? 'already on the vessel' : 'will be added to the vessel'}
                  </span>
                  {slots.length > 1 && !v.slot.recordId && (
                    <button
                      className="btn-ghost btn-sm"
                      onClick={() => removeSlot(v.slot.key)}
                      title="Not a policy of its own: its documents go to the first one"
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  )}
                </div>
              )}
              {content}
            </section>
          )
        })}
        {added.map((a) => (
          <div key={a.path} className="scan-folder">
            <span className="muted">Added</span>
            <span style={{ flex: 1, wordBreak: 'break-all' }} title={a.path}>
              {a.name} <span className="muted">({pageRange(a.start + 1, a.start + a.pages)})</span>
            </span>
            <button
              className="btn-ghost btn-sm"
              disabled={!!busy || reading !== null}
              title={
                reading !== null
                  ? 'Wait until the pages are read'
                  : 'Take its pages out again. The file itself stays where it is'
              }
              onClick={() => void removePdf(a)}
            >
              <Trash2 size={14} /> Remove
            </button>
          </div>
        ))}
        <FileDrop
          variant="bar"
          accept=".pdf"
          multiple
          title="Add a PDF to this scan"
          hint={
            reading !== null
              ? 'Possible once the pages are read'
              : 'For a document that was not scanned, such as a policy you got by email'
          }
          busy={busy.startsWith('Adding the PDF')}
          busyText="Adding the PDF..."
          disabled={!!busy || reading !== null}
          style={{ marginBottom: 12 }}
          onFiles={(list) =>
            void addPdfs(list.map((x) => window.api.getFilePath(x)).filter(Boolean))
          }
        />
        {reading === null && (
          <button className="btn-ghost btn-sm" onClick={addSlot} style={{ marginBottom: 12 }}>
            <Plus size={14} /> The scan holds another policy
          </button>
        )}
        <div className="scan-folder">
          <span className="muted">Saved in</span>
          <span style={{ flex: 1, wordBreak: 'break-all' }}>
            {[
              ...new Set(
                views.map((v) =>
                  v.target?.askYears && !folderYears[v.target.startYear]
                    ? 'the year folder you choose'
                    : v.target?.folder || base.folder
                )
              )
            ].join(' and ')}
            {!(views[0].target || base).folderExists && (
              <span className="muted"> (new folder)</span>
            )}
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
        {[...new Map(views.map((v) => [v.target?.startYear, v.target?.askYears]))].map(
          ([start, years]) =>
            start &&
            years && (
              <YearFolderChoice
                key={start}
                name={`scan-year-${start}`}
                startYear={start}
                years={years}
                value={folderYears[start]}
                onChange={(y) => setFolderYears((m) => ({ ...m, [start]: y }))}
              />
            )
        )}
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

  const splitting = !!doc && !saved && !!base?.folder
  return (
    <>
      <Modal
        title={title}
        icon={<ScanLine size={18} />}
        onClose={close}
        width={splitting ? 'min(1100px, 95vw)' : 640}
        footer={
          saved ? (
            <>
              <button
                className="btn-secondary"
                onClick={() =>
                  void window.api
                    .scanOpenFolder(saved[0].id)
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
              {ownPage && reading === null && (
                <button className="btn-secondary" disabled={!!busy} onClick={openOwnPage}>
                  Open the policy
                </button>
              )}
              <button
                className="btn-secondary"
                disabled={!!busy}
                onClick={() => {
                  if (onOtherScan) {
                    onOtherScan()
                    return
                  }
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
                title={problem || undefined}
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
      {emailing && saved && settings && (
        <SignedScanEmail
          vesselPolicyId={saved[0].id}
          target={saved[0].target}
          settings={settings}
          result={saved[0].result}
          instalments={saved[0].instalments}
          together={saved.slice(1).map((p) => p.id)}
          onClose={() => setEmailing(false)}
        />
      )}
      {detailsOpen && detailsReady && vesselRecord && (
        <ScanVesselDetails
          record={vesselRecord}
          fill={hasPermission('vessels:edit') ? compared.fill : {}}
          assureds={
            canAddAssureds && scanned && assuredLists
              ? assuredDraftsOf(
                  scanned.assureds,
                  assuredLists,
                  vesselRecord.lists.flags,
                  canAddress
                )
              : []
          }
          assuredLists={canAddAssureds ? assuredLists : null}
          unclear={canAddAssureds ? scanned?.unclear || [] : []}
          onSeePage={() => setZoomed(vesselPageOf(readings || []))}
          onSaved={() => (savedDetails.current = true)}
          onClose={() => {
            setDetailsOpen(false)
            if (savedDetails.current) reloadVessel()
            savedDetails.current = false
          }}
        />
      )}
      {changesOpen && plan && (
        <EndorsementChanges
          plan={plan}
          onSeePage={() => setZoomed(plan.endorsements[0].page)}
          onSaved={() => {
            onSaved?.()
            reloadVessel()
          }}
          onClose={(done) => {
            setChangesOpen(false)
            if (done) setPlan(null)
            // Part of it may be saved: compared again
            else void planChanges(filed, false)
          }}
        />
      )}
      {checkingWord && (
        <WordPolicyCheck
          vessel={{ id: vesselId, name: vessel.name }}
          number={checkingWord}
          onClose={() => {
            setCheckingWord(null)
            void wordChecks.reload()
          }}
        />
      )}
      {zoomed !== null && doc && (
        <PageViewer doc={doc} page={zoomed} onPage={setZoomed} onClose={() => setZoomed(null)} />
      )}
    </>
  )
}
