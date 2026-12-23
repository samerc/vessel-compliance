import { useEffect, useMemo, useState } from 'react'
import { Loader2, Mail } from 'lucide-react'
import {
  buildSignedMailHtml,
  instalmentDates,
  isCreditAdvice,
  isDebitAdvice,
  mailFileLine,
  mailHasSurvey,
  signedMailSubject
} from '../../../shared/signedMail'
import type { SignedMailFile } from '../../../shared/signedMail'
import type {
  SignedScanResult,
  SignedScanSettings,
  SignedScanTarget
} from '../../../shared/signedScan'
import { inTypeScope } from '../../../shared/quotationTypes'
import type {
  DocumentType,
  PISubjectivity,
  SurveyWarrantyTemplate,
  VesselDynamicPolicy
} from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { asArray, ok } from '../utils/ipc'
import { sanitizeHtml } from '../utils/sanitize'
import { findMissingDocTypes } from './quotation-tabs/subjectivityDefaults'
import { masterData } from './quotation-tabs/masterDataCache'
import { CheckList, Field, Modal, DateInput } from './ui'

// The email that goes out with the signed documents: the parts are ticked, the preview shows the
// message, and the button opens it in Outlook. The user adds the recipients and sends it there.

interface Attached extends SignedMailFile {
  on: boolean
  line: string
}

function Part({
  title,
  on,
  onToggle,
  children
}: {
  title: string
  on: boolean
  onToggle: (on: boolean) => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="scan-part">
      <label className="scan-mail-tick">
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
        <b>{title}</b>
      </label>
      {on && children && <div style={{ marginTop: 10 }}>{children}</div>}
    </section>
  )
}

export default function SignedScanEmail({
  vesselPolicyId,
  target,
  settings,
  result,
  instalments,
  onClose
}: {
  vesselPolicyId: string
  target: SignedScanTarget
  settings: SignedScanSettings
  result: SignedScanResult
  /** Due dates of the premium read from the scan */
  instalments?: string[]
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { vesselId, typeCode, typeName, policyNumber } = target
  const [files, setFiles] = useState<Attached[]>(() =>
    result.files.map((f) => {
      const t = settings.types.find((x) => x.id === f.typeId)
      const file: SignedMailFile = {
        name: f.name,
        typeId: f.typeId,
        typeName: t?.name || '',
        kind: t?.kind || 'document',
        endorsementNumber: f.endorsementNumber
      }
      return {
        ...file,
        on: !isCreditAdvice(file) && !f.earlier,
        line: mailFileLine(file, typeCode, typeName, policyNumber)
      }
    })
  )
  // An endorsement sent later goes out with the list only
  const [withPolicy] = useState(() => files.some((f) => f.on && f.kind === 'policy'))
  const [subject, setSubject] = useState(() =>
    signedMailSubject(settings.mail, { ...target, year: new Date().getFullYear() })
  )
  const [surveyOn, setSurveyOn] = useState(withPolicy && mailHasSurvey(typeCode))
  const [warranty, setWarranty] = useState('')
  const [templates, setTemplates] = useState<SurveyWarrantyTemplate[]>([])
  const [premiumOn, setPremiumOn] = useState(withPolicy)
  const [first, setFirst] = useState(instalments?.[0] || '')
  const [dates, setDates] = useState<string[]>(instalments || [])
  const [docsOn, setDocsOn] = useState(withPolicy && mailHasSurvey(typeCode))
  const [subjectivities, setSubjectivities] = useState<PISubjectivity[]>([])
  const [ticked, setTicked] = useState<string[]>([])
  const [otherDocs, setOtherDocs] = useState('')
  const [noticesOn, setNoticesOn] = useState(withPolicy)
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const [policies, warranties, tpls, subjs, dts] = await Promise.all([
          window.api.getVesselDynamicPolicies(vesselId),
          window.api.surveyWarrantyGetByVessel(vesselId),
          window.api.surveyWarrantyTemplateGetAll(),
          masterData('getPISubjectivities'),
          masterData('getDocumentTypes')
        ])
        if (!alive) return
        const record = asArray<VesselDynamicPolicy>(policies).find((p) => p.id === vesselPolicyId)
        const inception = record?.values?.find(
          (v) => v.fieldType === 'date' && /inception|start/i.test(v.characteristicName || '')
        )?.valueDate
        if (inception) setFirst((f) => f || String(inception).slice(0, 10))
        setTemplates(asArray<SurveyWarrantyTemplate>(tpls))
        // Survey warranties already entered for this policy on the vessel
        const own = asArray(warranties).filter(
          (w) => w.policyId === vesselPolicyId && w.status === 'pending'
        )
        if (own.length) setWarranty(own.map((w) => w.description).join('\n'))
        const list = asArray<PISubjectivity>(subjs).filter((s) =>
          inTypeScope(s.typeScope, typeCode)
        )
        setSubjectivities(list)
        const missing = await findMissingDocTypes(
          [vesselId],
          async () => asArray(await window.api.getVesselAssureds(vesselId)).map((a) => a.entityId),
          asArray<DocumentType>(dts)
        )
        if (!alive) return
        setTicked(
          list.filter((s) => (s.docTypeIds || []).some((d) => missing.has(d))).map((s) => s.id)
        )
      } catch (e) {
        if (alive)
          showError(
            (e instanceof Error && e.message) || 'Could not load what the vessel is missing'
          )
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [vesselId, vesselPolicyId, typeCode, showError])

  const patchFile = (i: number, p: Partial<Attached>): void =>
    setFiles((l) => l.map((f, k) => (k === i ? { ...f, ...p } : f)))
  const attached = files.filter((f) => f.on)
  // The debit advice is named on the policy's line when both go out
  const debitWithPolicy =
    attached.some((f) => f.kind === 'policy') && attached.some((f) => isDebitAdvice(f))
  const warrantyLines = warranty
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const docLines = [
    ...subjectivities.filter((s) => ticked.includes(s.id)).map((s) => s.text),
    ...otherDocs
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
  ]

  const problem = !subject.trim()
    ? 'Enter the subject.'
    : surveyOn && !warrantyLines.length
      ? 'Choose or type the survey warranty, or untick that part.'
      : surveyOn && /\{\w+\}/.test(warranty)
        ? 'Fill in the {...} of the survey warranty.'
        : premiumOn && (!dates.length || dates.some((d) => !d))
          ? 'Enter the instalments, or untick the premium part.'
          : docsOn && !docLines.length && !loading
            ? 'Tick the documents to be provided, or untick that part.'
            : ''

  const html = useMemo(
    () =>
      buildSignedMailHtml(settings.mail, {
        attached: attached
          .filter((f) => !(debitWithPolicy && isDebitAdvice(f)))
          .map((f) => ({ line: f.line, withDebit: debitWithPolicy && f.kind === 'policy' })),
        warranties: surveyOn ? warrantyLines : null,
        instalments: premiumOn ? dates.filter(Boolean) : null,
        documents: docsOn ? docLines : null,
        notices: noticesOn
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the derived lists follow these
    [
      settings,
      files,
      surveyOn,
      warranty,
      premiumOn,
      dates,
      docsOn,
      ticked,
      otherDocs,
      noticesOn,
      subjectivities
    ]
  )

  const open = async (): Promise<void> => {
    setOpening(true)
    try {
      ok(
        await window.api.scanCreateEmail(vesselPolicyId, {
          subject: subject.trim(),
          html,
          files: attached.map((f) => f.name)
        })
      )
      showSuccess('The email is open in Outlook: add the recipients and send it')
      onClose()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The email could not be opened in Outlook')
    } finally {
      setOpening(false)
    }
  }

  return (
    <Modal
      title={`Email: ${policyNumber} - ${target.vesselName}`}
      icon={<Mail size={18} />}
      onClose={onClose}
      width={1240}
      closeOnOverlay={false}
      footer={
        <>
          <span className="muted" style={{ flex: 1, fontSize: '0.82rem' }} role="status">
            {opening ? 'Opening Outlook...' : problem}
          </span>
          <button className="btn-secondary" onClick={onClose} disabled={opening}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!!problem || opening || loading}
            onClick={() => void open()}
          >
            {opening ? <Loader2 size={16} className="spin" /> : <Mail size={16} />} Open in Outlook
          </button>
        </>
      }
    >
      <div className="scan-mail">
        <div>
          <Field label="Subject" htmlFor="scan-mail-subject">
            <input
              id="scan-mail-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </Field>
          <section className="scan-part" style={{ marginTop: 12 }}>
            <b>Attached documents</b>
            {files.map((f, i) => (
              <div key={f.name} className="scan-mail-file">
                <input
                  type="checkbox"
                  aria-label={`Attach ${f.name}`}
                  title={f.name}
                  checked={f.on}
                  onChange={(e) => patchFile(i, { on: e.target.checked })}
                />
                <input
                  type="text"
                  aria-label={`Text for ${f.name}`}
                  title={f.name}
                  value={f.line}
                  disabled={!f.on || (debitWithPolicy && isDebitAdvice(f))}
                  onChange={(e) => patchFile(i, { line: e.target.value })}
                />
              </div>
            ))}
          </section>
          <Part title="Condition survey warranties" on={surveyOn} onToggle={setSurveyOn}>
            <select
              aria-label="Add a survey warranty"
              value=""
              onChange={(e) => {
                const t = templates.find((x) => x.id === e.target.value)
                if (t) setWarranty((w) => (w.trim() ? `${w.trim()}\n${t.text}` : t.text))
              }}
              style={{ width: '100%', marginBottom: 8 }}
            >
              <option value="">Add from the warranties...</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title || t.text.slice(0, 90)}
                </option>
              ))}
            </select>
            <textarea
              aria-label="Survey warranties, one per line"
              placeholder="One warranty per line"
              rows={5}
              value={warranty}
              onChange={(e) => setWarranty(e.target.value)}
              style={{ width: '100%' }}
            />
          </Part>
          <Part title="Premium payment" on={premiumOn} onToggle={setPremiumOn}>
            <div className="form-grid">
              <Field label="First instalment due" htmlFor="scan-mail-first">
                <DateInput
                  id="scan-mail-first"
                  value={first}
                  onChange={(e) => {
                    setFirst(e.target.value)
                    if (dates.length) setDates(instalmentDates(e.target.value, dates.length))
                  }}
                />
              </Field>
              <Field label="Instalments" htmlFor="scan-mail-count" hint="Spread over 12 months">
                <select
                  id="scan-mail-count"
                  value={dates.length || ''}
                  disabled={!first}
                  onChange={(e) => setDates(instalmentDates(first, Number(e.target.value)))}
                >
                  <option value="">Choose...</option>
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {dates.length > 1 && (
              <div className="scan-mail-dates">
                {dates.map((d, i) => (
                  <label key={i}>
                    <span className="muted">{i + 1}</span>
                    <DateInput
                      aria-label={`Instalment ${i + 1} due`}
                      value={d}
                      onChange={(e) =>
                        setDates((l) => l.map((x, k) => (k === i ? e.target.value : x)))
                      }
                    />
                  </label>
                ))}
              </div>
            )}
          </Part>
          <Part title="Documents within 7 days" on={docsOn} onToggle={setDocsOn}>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: '0.8rem' }}>
              {loading
                ? 'Checking what the vessel is missing...'
                : 'From the subjectivities. The ones the vessel or its assureds are missing are ticked.'}
            </p>
            <CheckList
              options={subjectivities}
              getKey={(s) => s.id}
              getLabel={(s) => s.text}
              selected={ticked}
              onChange={setTicked}
              allNone
              aria-label="Documents to be provided"
            />
            <textarea
              aria-label="Other documents, one per line"
              placeholder="Other documents, one per line"
              rows={2}
              value={otherDocs}
              onChange={(e) => setOtherDocs(e.target.value)}
              style={{ width: '100%', marginTop: 8 }}
            />
          </Part>
          <Part title="Compliance notices" on={noticesOn} onToggle={setNoticesOn} />
        </div>
        <div className="scan-mail-preview">
          <div className="muted" style={{ fontSize: '0.78rem', marginBottom: 6 }}>
            Preview (your Outlook signature is added below)
          </div>
          {/* The message as it will look: black on white in both themes */}
          <div
            className="scan-mail-page"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
          />
        </div>
      </div>
    </Modal>
  )
}
