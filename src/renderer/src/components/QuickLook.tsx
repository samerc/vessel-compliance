import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FileText, X } from 'lucide-react'
import type {
  DocumentType,
  PolicyDocument,
  Quotation,
  QuotationOutcomeInfo,
  QuotationVessel,
  Vessel,
  VesselCustomDocType,
  VesselDocument,
  VesselDynamicPolicy
} from '../../../shared/types'
import { recordStart, shownPolicyStatus } from '../../../shared/policyStatus'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { effectiveDocExpiry, getDocStatus, type DocStatus } from '../utils/docStatus'
import { asArray, ok } from '../utils/ipc'
import { resolveEffectivePolicyExpiry } from '../utils/policyUtils'
import { useVesselTabStatus } from '../utils/useVesselTabStatus'
import { CopyButton, Spinner } from './ui'
import type { QuickLookTarget } from './ui/QuickLookButton'
import VesselSummary from './VesselSummary'

type Row = [label: string, value: React.ReactNode]

type Loaded =
  | {
      kind: 'vessel'
      vessel: Vessel
      policies: VesselDynamicPolicy[]
      docs: VesselDocument[]
      types: DocumentType[]
      customTypes: VesselCustomDocType[]
    }
  | {
      kind: 'quotation'
      q: Quotation
      vessels: QuotationVessel[]
      info: QuotationOutcomeInfo | null
    }
  | { kind: 'policy'; p: PolicyDocument }
  | { kind: 'vesselPolicy'; p: VesselDynamicPolicy; vessel: Vessel | undefined }

const money = (n: unknown, currency?: string | null): string =>
  Number(n) ? `${currency || ''} ${Number(n).toLocaleString('en-US')}`.trim() : ''

const clean = (n?: string | null): string => (n || '').replace(' (RENEWED - PLEASE VERIFY)', '')

async function load(t: QuickLookTarget): Promise<Loaded> {
  const gone = new Error('It is not there any more')
  if (t.type === 'vessel') {
    const [vessels, policies, docs, types, customTypes] = await Promise.all([
      window.api.getVessels([t.id]).then(ok),
      window.api.getVesselDynamicPolicies(t.id),
      window.api.getVesselDocuments(t.id),
      window.api.getDocumentTypes(),
      window.api.getVesselCustomDocTypes(t.id)
    ])
    const vessel = vessels.find((v) => v.id === t.id)
    if (!vessel) throw gone
    return {
      kind: 'vessel',
      vessel,
      policies: asArray(policies),
      docs: asArray(docs),
      types: asArray(types),
      customTypes: asArray(customTypes)
    }
  }
  if (t.type === 'quotation') {
    const [q, vessels, info] = await Promise.all([
      window.api.getQuotation(t.id).then(ok),
      window.api.getQuotationVessels(t.id),
      window.api.quotationGetOutcome(t.id).then(ok)
    ])
    if (!q) throw gone
    return { kind: 'quotation', q, vessels: asArray(vessels), info }
  }
  if (t.type === 'policy') {
    const p = ok(await window.api.policyGetById(t.id))
    if (!p) throw gone
    return { kind: 'policy', p }
  }
  const vesselId = t.vesselId || ''
  const [policies, vessels] = await Promise.all([
    window.api.getVesselDynamicPolicies(vesselId).then(ok),
    window.api.getVessels([vesselId]).then(ok)
  ])
  const p = policies.find((x) => x.id === t.id)
  if (!p) throw gone
  return { kind: 'vesselPolicy', p, vessel: vessels.find((v) => v.id === vesselId) }
}

const openRecord = (type: string, id: string, section?: string, recordId?: string): void => {
  window.dispatchEvent(
    new CustomEvent('app-open-record', { detail: { type, id, section, recordId } })
  )
}

function Facts({ rows }: { rows: Row[] }): React.JSX.Element {
  return (
    <dl className="quick-look-facts">
      {rows
        .filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false)
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  )
}

const TONE: Partial<Record<DocStatus, string>> = {
  expired: 'var(--danger)',
  expiring: 'var(--warning)'
}

function VesselLook({ d }: { d: Extract<Loaded, { kind: 'vessel' }> }): React.JSX.Element {
  const { showError } = useToast()
  const end = resolveEffectivePolicyExpiry(d.policies) || d.vessel.policyExpiryDate
  // As counted on the vessel page, without looking on the disk whether the files are still there
  const docs = [
    ...d.types.map((t) => ({ t, custom: false })),
    ...d.customTypes.map((t) => ({ t, custom: true }))
  ].map(({ t, custom }) => {
    const doc = d.docs.find((x) => x.documentTypeId === t.id)
    const annual = !custom && (t as DocumentType).annualRenewal
    const expiry = custom ? doc?.expiryDate : effectiveDocExpiry(annual, doc?.expiryDate, end)
    return {
      id: t.id,
      name: t.name,
      path: doc?.filePath,
      expiry: doc?.filePath ? expiry : undefined,
      status: getDocStatus({
        hasFile: !!doc?.filePath,
        expiryDate: expiry,
        required: custom || (doc ? doc.required : (t as DocumentType).required || false),
        annualRenewal: annual,
        receivedDate: custom ? undefined : doc?.receivedDate
      })
    }
  })
  const count = (s: DocStatus): number => docs.filter((x) => x.status === s).length
  const counts = {
    missing: count('missing'),
    expired: count('expired'),
    expiring: count('expiring')
  }
  const { surveys } = useVesselTabStatus(d.vessel.id, counts, d.policies)
  const missing = docs.filter((x) => x.status === 'missing').map((x) => x.name)
  const files = docs.filter((x) => x.path)
  const openFile = async (path: string): Promise<void> => {
    const res: unknown = await window.api.fsOpen(path).catch((e) => String(e?.message || e))
    if (res) showError(`The file could not be opened: ${path}`)
  }
  return (
    <>
      <Facts
        rows={[
          ['Type', d.vessel.vesselType],
          [
            'Built',
            d.vessel.builtYear &&
              `${d.vessel.builtYear}${d.vessel.rebuiltYear ? ` / Rebuilt ${d.vessel.rebuiltYear}` : ''}`
          ],
          ['GT', d.vessel.grossTonnage?.toLocaleString('en-US')],
          ['Class', d.vessel.classificationSociety]
        ]}
      />
      {surveys && (
        <VesselSummary
          policies={d.policies}
          docs={counts}
          {...surveys}
          onOpen={(section) => openRecord('vessel', d.vessel.id, section)}
        />
      )}
      {missing.length > 0 && (
        <p className="quick-look-missing">
          <b>Missing:</b> {missing.join(', ')}
        </p>
      )}
      {files.length > 0 && (
        <div className="quick-look-files">
          <span className="field-label">Files</span>
          {files.map((f) => (
            <button key={f.id} title="Open the file" onClick={() => void openFile(f.path!)}>
              <FileText size={14} />
              <span>{f.name}</span>
              {f.expiry && (
                <span className="muted" style={{ color: TONE[f.status] }}>
                  {f.status === 'expired' ? 'expired' : 'until'} {formatDate(f.expiry)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

const VesselLink = ({ id, name }: { id?: string | null; name: string }): React.JSX.Element =>
  id ? <button onClick={() => openRecord('vessel', id)}>{name}</button> : <>{name}</>

function quotationRows({ q, vessels, info }: Extract<Loaded, { kind: 'quotation' }>): Row[] {
  const outcome = info?.outcome
  return [
    [
      vessels.length > 1 ? 'Vessels' : 'Vessel',
      vessels.map((v) => (
        <div key={v.id}>
          <VesselLink id={v.vesselId} name={v.name || v.vesselLabel} />
        </div>
      ))
    ],
    ['Cover', q.quotationTypeName],
    ['Customer', q.customerName || q.coName],
    ['Date', formatDate(q.quotationDate)],
    ['Period', q.periodText],
    ['Premium', money(q.premiumAmount, q.premiumCurrency)],
    ['IV premium', q.ivEnabled && money(q.ivPremiumAmount, q.ivCurrency || q.premiumCurrency)],
    ['Step', q.workflowStepName || q.status],
    [
      'Outcome',
      outcome === 'lost'
        ? `Lost${info?.lostAt ? ` ${formatDate(info.lostAt)}` : ''}`
        : outcome === 'accepted'
          ? 'Accepted'
          : ''
    ],
    ['Why lost', outcome === 'lost' && info?.lostNotes]
  ]
}

function policyRows(p: PolicyDocument): Row[] {
  return [
    ['Vessel', <VesselLink key="v" id={p.vesselId} name={p.vesselName || '-'} />],
    ['Cover', p.quotationTypeName],
    ['Customer', p.customerName],
    [
      'Period',
      p.inceptionDate && `${formatDate(p.inceptionDate)} to ${formatDate(p.expiryDate) || '?'}`
    ],
    ['Premium', money(p.premiumAmount, p.premiumCurrency)],
    ['Status', shownPolicyStatus(p.status, p.inceptionDate)],
    ['Signed', p.signedAt ? formatDate(p.signedAt) : 'Not signed'],
    ['Quotation', p.quotationReference]
  ]
}

function recordRows(p: VesselDynamicPolicy, vessel?: Vessel): Row[] {
  return [
    ['Vessel', <VesselLink key="v" id={vessel?.id} name={vessel?.name || '-'} />],
    ['Status', shownPolicyStatus(p.status, recordStart(p))],
    ['Customer', p.customerName || p.brokerName],
    ['Condition', p.conditionName],
    ...(p.values || []).map((v): Row => [
      v.characteristicName || '',
      v.fieldType === 'amount'
        ? money(v.valueAmount, p.currency)
        : v.fieldType === 'date'
          ? formatDate(v.valueDate)
          : v.fieldType === 'boolean'
            ? v.valueBoolean && 'Yes'
            : v.valueText
    ]),
    ['Assured', p.assureds?.map((a) => a.entityName).join(', ')],
    ['Notes', p.notes]
  ]
}

/**
 * The panel of the "Quick look" buttons in the lists: a record's key facts on the right, the list
 * stays as it is. Reading only: it does not open the quotation editor, so nothing is locked.
 */
export default function QuickLook(): React.JSX.Element | null {
  const [target, setTarget] = useState<QuickLookTarget | null>(null)
  const [state, setState] = useState<{ of: QuickLookTarget; data?: Loaded; error?: string }>()
  const panel = useRef<HTMLElement>(null)

  useEffect(() => {
    const onLook = (e: Event): void => {
      const next = (e as CustomEvent<QuickLookTarget>).detail
      // The same button again closes it
      setTarget((now) => (now?.id === next.id && now.type === next.type ? null : next))
    }
    window.addEventListener('app-quick-look', onLook)
    return () => window.removeEventListener('app-quick-look', onLook)
  }, [])

  useEffect(() => {
    if (!target) return
    let live = true
    load(target)
      .then((data) => live && setState({ of: target, data }))
      .catch(
        (e) =>
          live &&
          setState({ of: target, error: (e instanceof Error && e.message) || 'Could not be read' })
      )
    const close = (): void => setTarget(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) close()
    }
    // A click on the page behind goes on with the page
    const onClick = (e: MouseEvent): void => {
      const el = e.target as Element
      if (!panel.current?.contains(el) && !el.closest('[data-quick-look], .toast-enter')) close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('app-open-record', close)
    document.addEventListener('click', onClick, true)
    return () => {
      live = false
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('app-open-record', close)
      document.removeEventListener('click', onClick, true)
    }
  }, [target])

  if (!target) return null
  const shown = state?.of === target ? state : null
  const d = shown?.data
  const title = !d
    ? ''
    : d.kind === 'vessel'
      ? d.vessel.name
      : d.kind === 'quotation'
        ? d.q.referenceNumber
        : d.kind === 'policy'
          ? `${d.p.policyNumber || 'Policy'}${d.p.revisionNumber > 0 ? `-R${d.p.revisionNumber}` : ''}`
          : `${d.p.policyTypeName || 'Policy'} ${clean(d.p.policyNumber)}`.trim()
  const number =
    d?.kind === 'vessel'
      ? d.vessel.imoNumber || d.vessel.registryNumber || ''
      : d?.kind === 'vesselPolicy'
        ? clean(d.p.policyNumber)
        : title
  const open = (): void => {
    if (target.type === 'vesselPolicy')
      openRecord('vessel', target.vesselId || '', 'policies', target.id)
    else openRecord(target.type, target.id)
  }

  return (
    <aside ref={panel} className="quick-look" role="complementary" aria-label="Quick look">
      <header>
        <div>
          <h2>{title}</h2>
          {number && (
            <span className="muted">
              {d?.kind === 'vessel' && (
                <>
                  {d.vessel.imoNumber ? 'IMO' : 'Reg. No.'}{' '}
                  <span className="mono">{number}</span>{' '}
                </>
              )}
              <CopyButton
                text={number}
                what={d?.kind === 'vessel' ? 'vessel number' : 'number'}
                label="Copy"
              />
            </span>
          )}
        </div>
        <button className="btn-ghost btn-icon" onClick={() => setTarget(null)} aria-label="Close">
          <X size={18} />
        </button>
      </header>
      <div className="quick-look-body">
        {!shown && <Spinner label="Loading..." />}
        {shown?.error && <p role="alert">{shown.error}</p>}
        {d?.kind === 'vessel' && <VesselLook key={d.vessel.id} d={d} />}
        {d?.kind === 'quotation' && <Facts rows={quotationRows(d)} />}
        {d?.kind === 'policy' && <Facts rows={policyRows(d.p)} />}
        {d?.kind === 'vesselPolicy' && <Facts rows={recordRows(d.p, d.vessel)} />}
      </div>
      <footer>
        <button className="btn-primary" onClick={open}>
          <ExternalLink size={15} /> Open
        </button>
      </footer>
    </aside>
  )
}
