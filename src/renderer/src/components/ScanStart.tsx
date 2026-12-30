import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, Loader2, Plus, ScanLine, Ship } from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { plainNumber } from '../../../shared/scanPolicies'
import type { ScanPageReading } from '../../../shared/scanReading'
import { readScannedVessel, type ScannedVessel } from '../../../shared/scanVessel'
import type { ScanFile } from '../../../shared/signedScan'
import type {
  Entity,
  Fleet,
  PolicyType,
  PolicyTypeCharacteristic,
  PolicyTypeCondition,
  SanctionsMatch,
  Vessel,
  VesselDynamicPolicy
} from '../../../shared/types'
import type { VesselParticulars } from '../../../shared/vesselParticulars'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { loadAssuredLists, type AssuredDraft, type AssuredLists } from '../utils/assuredDraft'
import { asArray, ok } from '../utils/ipc'
import { readScan } from '../utils/scanReader'
import {
  assuredDraftsOf,
  loadParticularsLists,
  particularsOf,
  vesselPageOf
} from '../utils/scanVessel'
import AddVesselForm from './AddVesselForm'
import { alertDialog } from './DialogHost'
import { PageViewer } from './PdfPages'
import { ScanPicker } from './ScanPicker'
import ScanUnclear from './ScanUnclear'
// It also sets the PDF reader's worker
import SignedScanModal from './SignedScanModal'
import { Combobox, Field, Modal } from './ui'
import { useScanFolder } from './useScanFolder'

const errText = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback
const plainName = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
const digits = (s: string | null | undefined): string => String(s || '').replace(/\D/g, '')

interface Read {
  file: ScanFile
  pages: ScanPageReading[]
  found: ScannedVessel
}
interface NewVessel {
  data: Partial<VesselParticulars>
  assureds: AssuredDraft[]
  assuredLists: AssuredLists
}
interface PolicyData {
  vessel: Vessel
  records: VesselDynamicPolicy[]
  types: PolicyType[]
  characteristics: PolicyTypeCharacteristic[]
  conditions: PolicyTypeCondition[]
}

/**
 * A signed scan opened outside a vessel page: its pages say which vessel it is. One that is not in
 * the app is added first, its form filled from the pages; then the scan window files the policies.
 */
export default function ScanStart({
  onSaved,
  onClose
}: {
  /** The page behind shows what was filed: it is told, and no vessel opens */
  onSaved?: () => void
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const canAdd = hasPermission('vessels:create')
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [fileName, setFileName] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [busy, setBusy] = useState('')
  const [read, setRead] = useState<Read | null>(null)
  const [vessels, setVessels] = useState<Vessel[]>([])
  const [fleets, setFleets] = useState<Fleet[]>([])
  const [typed, setTyped] = useState('')
  const [adding, setAdding] = useState<NewVessel | null>(null)
  const [data, setData] = useState<PolicyData | null>(null)
  const [entities, setEntities] = useState<Entity[]>([])
  const [zoomed, setZoomed] = useState<number | null>(null)
  /** Added in this window: shown when it closes, whatever happens to the scan */
  const [addedId, setAddedId] = useState<string | null>(null)
  const savedId = useRef<string | null>(null)
  /** Counts the scans opened: an earlier one still being read stops */
  const run = useRef(0)

  useEffect(
    () => () => {
      void doc?.loadingTask.destroy()
    },
    [doc]
  )
  useEffect(
    () => () => {
      run.current++
    },
    []
  )

  const finish = (): void => {
    const id = savedId.current || addedId
    onClose()
    if (onSaved && !addedId) {
      if (savedId.current) onSaved()
    } else if (id)
      window.dispatchEvent(
        new CustomEvent('app-open-record', { detail: { type: 'vessel', id, section: 'policies' } })
      )
  }

  /** The scan window, with everything of the vessel loaded before it opens */
  const openVessel = useCallback(
    async (vessel: Vessel): Promise<void> => {
      setBusy(`Opening ${vessel.name}...`)
      try {
        const [records, types, characteristics, conditions, companies] = await Promise.all([
          window.api.getVesselDynamicPolicies(vessel.id).then(ok),
          window.api.getPolicyTypes().then(ok),
          window.api.getPolicyTypeCharacteristics().then(ok),
          window.api.getPolicyTypeConditions().then(ok),
          window.api.getEntities().then(ok)
        ])
        setEntities(companies)
        setData({ vessel, records, types, characteristics, conditions })
        setAdding(null)
        // The scan window opens the file itself
        setDoc(null)
      } catch (e) {
        showError(errText(e, 'The policies of the vessel could not be loaded'))
      } finally {
        setBusy('')
      }
    },
    [showError]
  )

  const openForm = useCallback(
    async (found: ScannedVessel): Promise<void> => {
      setBusy('Filling the vessel...')
      try {
        const [lists, assuredLists, allFleets] = await Promise.all([
          loadParticularsLists(),
          loadAssuredLists(),
          window.api.getFleets()
        ])
        setFleets(asArray(allFleets))
        setAdding({
          data: particularsOf(found, lists),
          assureds: hasPermission('assureds:manage')
            ? assuredDraftsOf(
                found.assureds,
                assuredLists,
                lists.flags,
                hasPermission('entities:addresses')
              )
            : [],
          assuredLists
        })
      } catch (e) {
        showError(errText(e, 'The lists could not be loaded'))
      } finally {
        setBusy('')
      }
    },
    [showError, hasPermission]
  )

  const openScan = useCallback(
    async (file: ScanFile): Promise<void> => {
      const mine = ++run.current
      const live = (): boolean => run.current === mine
      setBusy('Opening the scan...')
      setFileName(file.name)
      try {
        const bytes = ok(await window.api.scanRead(file))
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise
        if (!live()) {
          void pdf.loadingTask.destroy()
          return
        }
        setDoc(pdf)
        setBusy('')
        setProgress(0)
        const [r, all] = await Promise.all([
          readScan(pdf, [], true, live, setProgress),
          window.api.getVessels().then(ok)
        ])
        if (!live() || !r) return
        const found = readScannedVessel(r.pages)
        setVessels(all)
        setTyped('')
        setRead({ file, pages: r.pages, found })
        const byImo = found.imo ? all.filter((v) => digits(v.imoNumber) === found.imo) : []
        const alike = all.some((v) => plainName(v.name) === plainName(found.name))
        // An endorsement or an advice alone has no IMO number: the vessel of its policy
        const numbers = r.pages.flatMap((p) => (p.policyNumber ? [p.policyNumber] : []))
        const ofPolicy =
          !found.imo && numbers.length
            ? new Set(
                ok(await window.api.getAllVesselDynamicPolicies())
                  .filter((p) => numbers.includes(plainNumber(p.policyNumber)))
                  .map((p) => p.vesselId)
              )
            : new Set<string>()
        const known =
          byImo.length === 1
            ? byImo[0]
            : ofPolicy.size === 1
              ? all.find((v) => ofPolicy.has(v.id))
              : undefined
        if (!live()) return
        if (known) await openVessel(known)
        // Nothing in the app looks like it: its form opens at once
        else if (found.imo && found.name && !alike && canAdd) await openForm(found)
      } catch (e) {
        if (!live()) return
        setDoc(null)
        showError(
          /password|invalid pdf/i.test(errText(e, ''))
            ? `${file.name} could not be read: it is protected, damaged or still being written by the scanner.`
            : errText(e, 'Could not open the scan')
        )
      } finally {
        if (live()) {
          setBusy('')
          setProgress(null)
        }
      }
    },
    [showError, openVessel, openForm, canAdd]
  )

  const { folder, files, error, looking, load, choose } = useScanFolder(openScan)
  const loadFirst = useRef(load)
  useEffect(() => {
    void loadFirst.current(true)
  }, [])

  const anotherScan = (): void => {
    run.current++
    setRead(null)
    setData(null)
    setAdding(null)
    setDoc(null)
    setProgress(null)
    setBusy('')
    void load(false)
  }

  const onAdded = async (vessel: Vessel, matches: SanctionsMatch[]): Promise<void> => {
    setAddedId(vessel.id)
    // Said, but the scan goes on: the policy is signed already and only gets filed
    if (matches.length)
      await alertDialog(
        `${vessel.name} is added, but its name may be on a sanctions list (${matches[0].names[0]}). Its policies are filed next. Review the match on the vessel page afterwards.`,
        { title: 'Possible sanctions match' }
      )
    await openVessel(vessel)
  }

  const createCustomer = async (name: string): Promise<string | null> => {
    try {
      const check = await OfacService.checkNewRecord(name)
      if (check.warning) showError(check.warning)
      const created = ok(await window.api.addEntity({ name, type: 'company', ...check.fields }))
      setEntities((l) => [...l, created].sort((a, b) => a.name.localeCompare(b.name)))
      if (check.result?.matchFound)
        showError(
          `${name} was added to the Directory, but the sanctions check found possible matches: review it in the Directory`
        )
      else showSuccess(`${name} added to the Directory`)
      return created.id
    } catch (e) {
      showError(errText(e, 'Failed to create the customer'))
      return null
    }
  }

  if (data && read)
    return (
      <SignedScanModal
        key={`${data.vessel.id}|${read.file.name}`}
        vessel={{ id: data.vessel.id, name: data.vessel.name, imo: data.vessel.imoNumber || null }}
        records={data.records}
        policyTypes={data.types}
        characteristics={data.characteristics}
        conditions={data.conditions}
        entities={entities}
        onCreateCustomer={createCustomer}
        opened={read}
        // The form of a new vessel has just shown them
        detailsAsked={addedId === data.vessel.id}
        onOtherScan={anotherScan}
        onClose={() => finish()}
        onSaved={() => (savedId.current = data.vessel.id)}
      />
    )

  const seePage = read && doc && (
    <button className="btn-ghost btn-sm" onClick={() => setZoomed(vesselPageOf(read.pages))}>
      <Eye size={14} /> See the page
    </button>
  )
  const viewer = zoomed !== null && doc && (
    <PageViewer doc={doc} page={zoomed} onPage={setZoomed} onClose={() => setZoomed(null)} />
  )

  if (adding && read)
    return (
      <>
        <Modal
          title="New vessel from the scan"
          icon={<Ship size={18} />}
          onClose={() => (addedId ? finish() : setAdding(null))}
          closeOnOverlay={false}
          width={900}
        >
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 14 }}>
            <span className="muted" style={{ flex: 1 }}>
              This vessel is not in the app yet. Check what was read from {read.file.name}, then add
              it: its policies come next.
            </span>
            {seePage}
          </div>
          {hasPermission('assureds:manage') && <ScanUnclear notes={read.found.unclear} />}
          <AddVesselForm
            fleets={fleets}
            onFleetCreated={(f) => setFleets((l) => [...l, f])}
            onClose={() => setAdding(null)}
            onAdded={(v, m) => void onAdded(v, m)}
            initial={adding}
          />
        </Modal>
        {viewer}
      </>
    )

  const found = read?.found
  const alike = found
    ? vessels.filter(
        (v) =>
          (found.imo && digits(v.imoNumber) === found.imo) ||
          (found.name && plainName(v.name) === plainName(found.name)) ||
          (found.registryNumber &&
            plainName(v.registryNumber || '') === plainName(found.registryNumber))
      )
    : []
  const detail = (v: Vessel): string =>
    [
      v.imoNumber ? `IMO ${v.imoNumber}` : v.registryNumber || 'no IMO number',
      v.isActive === false && 'inactive'
    ]
      .filter(Boolean)
      .join(', ')

  return (
    <>
      <Modal
        title="Signed scan"
        icon={<ScanLine size={18} />}
        guard={false}
        onClose={() => finish()}
        closeOnOverlay={false}
        width={640}
        footer={
          read && !busy ? (
            <>
              <button
                className="btn-secondary"
                style={{ marginRight: 'auto' }}
                onClick={anotherScan}
              >
                Other scan
              </button>
              {canAdd && (
                <button className="btn-primary" onClick={() => void openForm(read.found)}>
                  <Plus size={16} /> Add it as a new vessel
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {progress !== null && doc ? (
          <div className="scan-reading" role="status">
            <span>
              <Loader2 size={14} className="spin" /> Reading {fileName} to find its vessel...{' '}
              {progress} of {doc.numPages}
            </span>
            <progress max={doc.numPages} value={progress} />
          </div>
        ) : busy ? (
          <p className="muted" role="status">
            <Loader2 size={16} className="spin" /> {busy}
          </p>
        ) : read && found ? (
          <>
            <p style={{ marginTop: 0 }}>
              {found.name || found.imo ? (
                <>
                  The scan shows <b>{found.name || 'a vessel'}</b>
                  {found.imo && `, IMO ${found.imo}`}.{' '}
                  {alike.length
                    ? 'Is it this one?'
                    : 'No vessel of the app has this name or number.'}
                </>
              ) : (
                'The vessel could not be read from the pages. Choose it here.'
              )}{' '}
              {seePage}
            </p>
            {alike.map((v) => (
              <button
                key={v.id}
                className="btn-secondary"
                style={{ display: 'flex', width: '100%', marginBottom: 8, gap: 8 }}
                onClick={() => void openVessel(v)}
              >
                <Ship size={16} /> {v.name}
                <span className="muted">{detail(v)}</span>
              </button>
            ))}
            <Field label={alike.length ? 'Or another vessel' : 'Vessel'}>
              <Combobox
                aria-label="Vessel"
                value={typed}
                onInputChange={setTyped}
                options={vessels}
                getKey={(v) => v.id}
                getLabel={(v) => v.name}
                getDetail={detail}
                onSelect={(v) => void openVessel(v)}
                placeholder="Type the name of the vessel..."
                emptyText="No vessel matches"
              />
            </Field>
          </>
        ) : (
          <ScanPicker
            folder={folder}
            files={files}
            error={error}
            loading={looking}
            onRefresh={() => void load(false)}
            onChooseFolder={() => void choose()}
            onOpen={(f) => void openScan(f)}
          />
        )}
      </Modal>
      {viewer}
    </>
  )
}
