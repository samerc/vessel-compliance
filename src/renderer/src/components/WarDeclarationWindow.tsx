import { useEffect, useState } from 'react'
import { FileCheck } from 'lucide-react'
import {
  DECLARATION_LABELS,
  declarationChanges,
  declarationProblem,
  declarationsOverlap,
  earlierReferences,
  listedAreasDiffer,
  type DeclarationContent,
  type DeclarationSettings,
  type WarDeclaration
} from '../../../shared/warDeclaration'
import type { VesselQuotationRow } from '../../../shared/types'
import { hasRealPolicyNumber } from '../../../shared/signedScan'
import { useToast } from '../contexts/ToastContext'
import { loadTimezones } from '../utils/coverPeriod'
import { formatDate } from '../utils/dateUtils'
import { asArray, ok } from '../utils/ipc'
import { confirmDialog } from './DialogHost'
import { Combobox, DateInput, Field, Modal, Spinner } from './ui'
import { usePolicyFolder } from './usePolicyFolder'

type Key = keyof DeclarationContent

const REFERENCES: Key[] = ['umr', 'amlinRef']
const VESSEL: Key[] = ['vesselName', 'imo', 'built', 'gt', 'type', 'classification']
const TEXTS: [Key, number][] = [
  ['wording', 10],
  ['warranties', 3],
  ['trading', 2],
  ['riskCode', 2],
  ['reinsured', 1]
]

interface Loaded {
  /** As the quotation or the vessel gives it today */
  fresh: DeclarationContent
  months: number
  settings: DeclarationSettings
}

/** Makes the war declaration of one vessel, or issues it again in place of an earlier one */
export default function WarDeclarationWindow({
  vessel,
  quotationId,
  policyId,
  replaces,
  onClose,
  onDone
}: {
  vessel: { id: string; name: string }
  /** undefined = the user picks it (opened from the vessel) */
  quotationId?: string | null
  policyId?: string
  replaces?: WarDeclaration
  onClose: () => void
  onDone: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [quotations, setQuotations] = useState<VesselQuotationRow[]>([])
  const [picked, setPicked] = useState<string | null | undefined>(
    quotationId ?? replaces?.quotationId ?? (policyId || replaces ? null : undefined)
  )
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [content, setContent] = useState<DeclarationContent | null>(replaces?.content || null)
  const [number, setNumber] = useState('')
  const [zones, setZones] = useState<string[]>([])
  const [others, setOthers] = useState<WarDeclaration[]>([])
  const [kept, setKept] = useState<string[]>([])
  const [failed, setFailed] = useState('')
  const [saving, setSaving] = useState(false)
  const place = usePolicyFolder('', vessel, content?.fromDate)

  const vesselId = vessel.id
  useEffect(() => {
    let live = true
    void loadTimezones().then((z) => live && setZones(z))
    window.api
      .warDeclarations([vesselId])
      .then((l) => live && setOthers(ok(l).filter((d) => d.status === 'active')))
      .catch((e) => live && setFailed((e as Error).message))
    // The vessel's war quotations, the last one first; a new declaration starts from it
    if (picked === undefined)
      window.api
        .vesselGetQuotations(vesselId)
        .then((r) => {
          if (!live) return
          const war = asArray<VesselQuotationRow>(r).filter(
            (q) => q.quotationTypeCode === 'W' && q.status !== 'draft'
          )
          setQuotations(war)
          setPicked(war[0]?.id || null)
        })
        .catch(() => live && setPicked(null))
    return () => {
      live = false
    }
    // Once, when the window opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vesselId])

  useEffect(() => {
    if (picked === undefined) return
    let live = true
    import('../services/WarDeclarationService')
      .then(async ({ loadDeclaration, loadDeclarationSettings }) => {
        const [read, settings] = await Promise.all([
          loadDeclaration({ vesselId, quotationId: picked, policyId }),
          loadDeclarationSettings()
        ])
        if (!live) return
        setLoaded({ fresh: read.content, months: read.months, settings })
        setNumber(hasRealPolicyNumber(read.policyNumber) ? read.policyNumber : '')
        // Issued again: what was sent, to be corrected
        if (!replaces) setContent(read.content)
        setFailed('')
      })
      .catch(
        (e) => live && setFailed((e as Error).message || 'The declaration could not be loaded')
      )
    return () => {
      live = false
    }
  }, [vesselId, picked, policyId, replaces])

  const set = (patch: Partial<DeclarationContent>): void =>
    setContent((c) => (c ? { ...c, ...patch } : c))
  const setStart = async (patch: { fromDate?: string; fromTime?: string }): Promise<void> => {
    if (!content) return
    const { withStart } = await import('../services/WarDeclarationService')
    const start = { fromDate: content.fromDate, fromTime: content.fromTime, ...patch }
    setContent((c) => (c ? withStart(c, start, loaded?.settings || {}, loaded?.months) : c))
  }

  const changes = replaces && content && loaded ? declarationChanges(content, loaded.fresh) : []
  const overlapping =
    content?.fromDate && content.toDate
      ? others.filter((d) => d.id !== replaces?.id && declarationsOverlap(d.content, content))
      : []
  const noReference = content
    ? REFERENCES.filter((k) => !content[k].trim()).map((k) => DECLARATION_LABELS[k])
    : []
  // The new year has none yet: those of the last one are proposed, never taken by themselves
  const earlier =
    noReference.length > 0 && content && loaded
      ? earlierReferences(loaded.settings, content.yearOfAccount)
      : null
  const lists = content ? listedAreasDiffer(content) : ''
  // Something to fill in there: the closed section opens by itself
  const hiddenEmpty =
    !!content &&
    (!content.wording.trim() || !content.vesselName.trim() || !content.reinsured.trim())
  const [openMore, setOpenMore] = useState(false)
  const problem = !content ? 'Loading' : declarationProblem(content) || place.problem

  const save = async (): Promise<void> => {
    if (!content || problem || saving) return
    if (
      noReference.length &&
      !(await confirmDialog(
        `${noReference.join(' and ')} of ${content.yearOfAccount}: empty. Make the declaration without it?`,
        { title: 'Reference missing', confirmLabel: 'Make it anyway', isDangerous: false }
      ))
    )
      return
    setSaving(true)
    try {
      const { declarationFile } = await import('../services/WarDeclarationService')
      const { path } = await window.api.warDeclarationIssue(
        {
          vesselId,
          quotationId: picked || null,
          content,
          replaces: [
            ...(replaces ? [replaces.id] : []),
            ...overlapping.filter((d) => !kept.includes(d.id)).map((d) => d.id)
          ],
          policyNumber: number.trim()
        },
        await declarationFile(content),
        place.chosen,
        place.when
      )
      showSuccess(`Saved: ${path}`)
      onDone()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The declaration was not made')
      setSaving(false)
    }
  }

  const input = (key: Key): React.JSX.Element => (
    <Field key={key} label={DECLARATION_LABELS[key]}>
      <input
        value={content![key]}
        placeholder={
          REFERENCES.includes(key) && content!.yearOfAccount
            ? `None saved for ${content!.yearOfAccount}`
            : undefined
        }
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  )
  const area = (key: Key, rows: number, error?: string): React.JSX.Element => (
    <Field key={key} label={DECLARATION_LABELS[key]} span="all" error={error}>
      <textarea
        rows={rows}
        value={content![key]}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  )

  return (
    <Modal
      title={`${replaces ? 'Reissue the war declaration' : 'War declaration'}: ${vessel.name}`}
      icon={<FileCheck size={18} />}
      onClose={onClose}
      width={760}
      guard
      footer={
        <>
          {content && problem && (
            <span className="muted" style={{ marginRight: 'auto', fontSize: '0.84rem' }}>
              {problem}
            </span>
          )}
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!!problem || saving}
            title={problem || undefined}
            onClick={() => void save()}
          >
            {saving ? 'Saving...' : replaces ? 'Reissue' : 'Make the declaration'}
          </button>
        </>
      }
    >
      {quotations.length > 0 && (
        <Field label="From">
          <select value={picked || ''} onChange={(e) => setPicked(e.target.value || null)}>
            {quotations.map((q) => (
              <option key={q.id} value={q.id}>
                {q.referenceNumber}
                {q.quotationDate ? ` (${formatDate(q.quotationDate)})` : ''}
              </option>
            ))}
            <option value="">The vessel, without a quotation</option>
          </select>
        </Field>
      )}
      {failed && (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          {failed}
        </p>
      )}
      {!content || !(loaded || failed) ? (
        !failed && <Spinner />
      ) : (
        <>
          {changes.length > 0 && (
            <div
              className="outcome-bar"
              style={{ '--tone': 'var(--warning)' } as React.CSSProperties}
            >
              <div className="outcome-text">
                Different now: {changes.map((k) => DECLARATION_LABELS[k]).join(', ')}
              </div>
              <button
                className="btn-secondary btn-sm"
                onClick={() => set(Object.fromEntries(changes.map((k) => [k, loaded!.fresh[k]])))}
              >
                Take the new values
              </button>
            </div>
          )}
          <div className="form-section">
            <div className="form-grid cols-3">
              <Field label="Starts on" required>
                <DateInput
                  aria-label="Starts on"
                  value={content.fromDate}
                  onChange={(e) => void setStart({ fromDate: e.target.value })}
                />
              </Field>
              <Field label="Time" required>
                <input
                  type="time"
                  aria-label="Start time"
                  value={content.fromTime}
                  onChange={(e) => void setStart({ fromTime: e.target.value })}
                />
              </Field>
              <Field label="Time zone" required>
                <Combobox
                  aria-label="Time zone"
                  value={content.timezone}
                  options={zones}
                  getKey={(z) => z}
                  getLabel={(z) => z}
                  onInputChange={(timezone) => set({ timezone })}
                  onSelect={(timezone) => set({ timezone })}
                  autoHighlight={false}
                  hideWhenEmpty
                />
              </Field>
              <Field label="Ends on" required>
                <DateInput
                  aria-label="Ends on"
                  value={content.toDate}
                  onChange={(e) => set({ toDate: e.target.value })}
                />
              </Field>
              <Field label="Time" required>
                <input
                  type="time"
                  aria-label="End time"
                  value={content.toTime}
                  onChange={(e) => set({ toTime: e.target.value })}
                />
              </Field>
              {input('yearOfAccount')}
              {input('umr')}
              {input('amlinRef')}
              <Field label="Policy number" hint="Only names the file">
                <input
                  value={number}
                  placeholder="None yet"
                  onChange={(e) => setNumber(e.target.value)}
                />
              </Field>
            </div>
            {earlier && (
              <div
                className="outcome-bar"
                style={{ '--tone': 'var(--warning)', marginTop: 12 } as React.CSSProperties}
              >
                <div className="outcome-text">
                  <b>
                    No {noReference.join(' and ')} for {content.yearOfAccount} yet
                  </b>
                  <span>
                    In {earlier.year}:{' '}
                    {[
                      earlier.umr && `UMR ${earlier.umr}`,
                      earlier.amlinRef && `Amlin ref ${earlier.amlinRef}`
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() =>
                    set({
                      umr: content.umr.trim() || earlier.umr,
                      amlinRef: content.amlinRef.trim() || earlier.amlinRef
                    })
                  }
                >
                  Use those of {earlier.year}
                </button>
              </div>
            )}
          </div>
          <div className="form-section">
            <div className="form-grid cols-2">
              {area('insuredValue', Math.max(1, content.insuredValue.split('\n').length))}
              {content.annualRate.includes('\n') ? area('annualRate', 2) : input('annualRate')}
              {input('orderCeded')}
              {area('assured', Math.max(2, content.assured.split('\n').length))}
              {lists && area('trading', 2, lists)}
            </div>
          </div>
          <details
            className="form-section"
            open={openMore || hiddenEmpty}
            onToggle={(e) => setOpenMore(e.currentTarget.open)}
          >
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Vessel and wording</summary>
            <div className="form-grid cols-2" style={{ marginTop: 12 }}>
              {VESSEL.map(input)}
              {TEXTS.filter(([k]) => !(lists && k === 'trading')).map(([k, rows]) =>
                area(
                  k,
                  rows,
                  k === 'wording' && !content.wording.trim()
                    ? picked && !loaded?.fresh.wording.trim()
                      ? 'The quotation has no conditions. Choose them there, or type them here.'
                      : 'Type the conditions of the cover'
                    : undefined
                )
              )}
            </div>
          </details>
          <div className="form-section">
            {overlapping.map((d) => (
              <label key={d.id} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={!kept.includes(d.id)}
                  onChange={(e) =>
                    setKept((k) => (e.target.checked ? k.filter((x) => x !== d.id) : [...k, d.id]))
                  }
                />
                Replaces the declaration of {formatDate(d.content.fromDate)} to{' '}
                {formatDate(d.content.toDate)}
              </label>
            ))}
            {content.fromDate ? (
              place.block
            ) : (
              <span className="muted">The folder follows the start date.</span>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
