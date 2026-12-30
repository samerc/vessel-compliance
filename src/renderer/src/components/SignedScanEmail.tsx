import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Mail } from 'lucide-react'
import {
  buildSignedMailHtml,
  instalmentDates,
  isCreditAdvice,
  isDebitAdvice,
  joinAnd,
  joinInstalments,
  joinWarranties,
  mailFileLine,
  mailHasSurvey,
  signedMailSubject
} from '../../../shared/signedMail'
import type { SignedMailFile } from '../../../shared/signedMail'
import type {
  SignedScanResult,
  SignedScanSaved,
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
import { formatDate } from '../utils/dateUtils'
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

/** One policy of the email (Hull and P&I of a vessel can go out together) */
interface MailPolicy {
  id: string
  target: SignedScanTarget
  files: Attached[]
  premiumOn: boolean
  first: string
  dates: string[]
}

const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
/** A policy ticked later in the email has no text yet */
const ownOf = (
  m: Record<string, { on: boolean; text: string }>,
  id: string
): { on: boolean; text: string } => m[id] || { on: true, text: '' }
/** The lines of several texts, each once */
const uniqueLines = (texts: string[]): string => [...new Set(texts.flatMap(linesOf))].join('\n')

const policyLabel = (t: SignedScanTarget): string => `${t.typeName} Policy ${t.policyNumber}`
// An endorsement sent later goes out with the list only
const hasPolicyFile = (p: MailPolicy): boolean => p.files.some((f) => f.on && f.kind === 'policy')
const wantsSurvey = (p: MailPolicy): boolean => hasPolicyFile(p) && mailHasSurvey(p.target.typeCode)

function inceptionOf(record: VesselDynamicPolicy | undefined): string {
  const d = record?.values?.find(
    (v) => v.fieldType === 'date' && /inception|start/i.test(v.characteristicName || '')
  )?.valueDate
  return d ? String(d).slice(0, 10) : ''
}

function toMailPolicy(
  id: string,
  {
    target,
    result,
    instalments
  }: Omit<SignedScanSaved, 'instalments'> & { instalments?: string[] },
  settings: SignedScanSettings,
  inception = ''
): MailPolicy {
  const files = result.files.map((f) => {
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
      line: mailFileLine(file, target.typeCode, target.typeName, target.policyNumber)
    }
  })
  // The policy leads its list, also when its PDF was added behind the scan
  files.sort((a, b) => Number(b.kind === 'policy') - Number(a.kind === 'policy'))
  return {
    id,
    target,
    files,
    premiumOn: files.some((f) => f.on && f.kind === 'policy'),
    first: instalments?.[0] || inception,
    dates: instalments || []
  }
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

/** Survey warranties: picked from the templates or typed, one per line */
function WarrantyBox({
  label,
  value,
  templates,
  onChange
}: {
  /** The policy they are for, when each has its own */
  label?: string
  value: string
  templates: SurveyWarrantyTemplate[]
  onChange: (text: string) => void
}): React.JSX.Element {
  const of = label ? ` of the ${label}` : ''
  return (
    <>
      <select
        aria-label={`Add a survey warranty${of}`}
        value=""
        onChange={(e) => {
          const t = templates.find((x) => x.id === e.target.value)
          if (t) onChange(value.trim() ? `${value.trim()}\n${t.text}` : t.text)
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
        aria-label={`Survey warranties${of}, one per line`}
        placeholder="One warranty per line"
        rows={label ? 4 : 5}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: '100%' }}
      />
    </>
  )
}

export default function SignedScanEmail({
  vesselPolicyId,
  target,
  settings,
  result,
  instalments,
  together,
  onClose
}: {
  vesselPolicyId: string
  target: SignedScanTarget
  settings: SignedScanSettings
  result: SignedScanResult
  /** Due dates of the premium read from the scan */
  instalments?: string[]
  /** Other policy records of the same scan: ticked from the start */
  together?: string[]
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { vesselId } = target
  const [policies, setPolicies] = useState<MailPolicy[]>(() => [
    toMailPolicy(vesselPolicyId, { target, result, instalments }, settings)
  ])
  /** The vessel's other policies with signed files: they can go out in the same email */
  const [others, setOthers] = useState<VesselDynamicPolicy[]>([])
  const [adding, setAdding] = useState('')
  // null = the app's own subject, which follows the policies of the email
  const [ownSubject, setOwnSubject] = useState<string | null>(null)
  const subject =
    ownSubject ??
    signedMailSubject(settings.mail, {
      vesselName: target.vesselName,
      policies: policies.map((p) => p.target),
      year: new Date().getFullYear()
    })
  const [surveyOn, setSurveyOn] = useState(() => wantsSurvey(policies[0]))
  /** Pending survey warranties entered on the vessel, by policy record */
  const [pending, setPending] = useState<{ policyId: string; text: string }[]>([])
  const [warranty, setWarranty] = useState('')
  /** Each policy has its own warranties, by policy record; null = one text for all of them */
  const [ownWarranties, setOwnWarranties] = useState<Record<
    string,
    { on: boolean; text: string }
  > | null>(null)
  const [templates, setTemplates] = useState<SurveyWarrantyTemplate[]>([])
  const [docsOn, setDocsOn] = useState(() => wantsSurvey(policies[0]))
  const [subjectivities, setSubjectivities] = useState<PISubjectivity[]>([])
  const [ticked, setTicked] = useState<string[]>([])
  const [otherDocs, setOtherDocs] = useState('')
  const [noticesOn, setNoticesOn] = useState(() => hasPolicyFile(policies[0]))
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const [records, warranties, tpls, subjs, dts] = await Promise.all([
          window.api.getVesselDynamicPolicies(vesselId),
          window.api.surveyWarrantyGetByVessel(vesselId),
          window.api.surveyWarrantyTemplateGetAll(),
          masterData('getPISubjectivities'),
          masterData('getDocumentTypes')
        ])
        if (!alive) return
        const all = asArray<VesselDynamicPolicy>(records)
        const inception = inceptionOf(all.find((p) => p.id === vesselPolicyId))
        if (inception)
          setPolicies((l) =>
            l.map((p) => (p.id === vesselPolicyId && !p.first ? { ...p, first: inception } : p))
          )
        setOthers(
          all.filter(
            (p) =>
              p.id !== vesselPolicyId &&
              p.signedFolder &&
              p.status === 'active' &&
              !(p.policyDocumentId && p.linkedPolicyStatus)
          )
        )
        setTemplates(asArray<SurveyWarrantyTemplate>(tpls))
        // Survey warranties already entered for this policy on the vessel. Most records have only a
        // short title ("New Condition Survey"): that is not the warranty and stays out
        const entered = asArray(warranties)
          .filter((w) => w.policyId && w.status === 'pending')
          .flatMap((w) => {
            const text = [w.description, w.notes].find((x) => /\bwarranted\b/i.test(x || ''))
            return text ? [{ policyId: String(w.policyId), text }] : []
          })
        setPending(entered)
        const own = entered.filter((w) => w.policyId === vesselPolicyId)
        if (own.length) setWarranty(own.map((w) => w.text).join('\n'))
        const list = asArray<PISubjectivity>(subjs)
        setSubjectivities(list)
        const missing = await findMissingDocTypes(
          [vesselId],
          async () => asArray(await window.api.getVesselAssureds(vesselId)).map((a) => a.entityId),
          asArray<DocumentType>(dts),
          { notRequiredToo: true }
        )
        if (!alive) return
        setTicked(
          list
            .filter(
              (s) =>
                !s.manualOnly && (!s.docTypeIds?.length || s.docTypeIds.some((d) => missing.has(d)))
            )
            .map((s) => s.id)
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
  }, [vesselId, vesselPolicyId, showError])

  const patchPolicy = (id: string, p: Partial<MailPolicy>): void =>
    setPolicies((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const patchFile = (p: MailPolicy, i: number, f: Partial<Attached>): void =>
    patchPolicy(p.id, { files: p.files.map((x, k) => (k === i ? { ...x, ...f } : x)) })
  // The debit advice is named on its own policy's line when both go out
  const debitWithPolicy = (p: MailPolicy): boolean =>
    hasPolicyFile(p) && p.files.some((f) => f.on && isDebitAdvice(f))

  const togglePolicy = async (record: VesselDynamicPolicy, on: boolean): Promise<void> => {
    const own = pending.filter((w) => w.policyId === record.id).map((w) => w.text)
    if (!on) {
      const before = surveyRef.current
      const left = policies.filter((p) => p.id !== record.id)
      setPolicies(left)
      // Its warranties go with it, unless another policy of the email has the same one
      const drop = own.filter(
        (t) => !pending.some((w) => w.text === t && left.some((p) => p.id === w.policyId))
      )
      const gone = new Set(drop.flatMap((t) => t.split('\n')).map((x) => x.trim()))
      if (gone.size)
        setWarranty((w) =>
          w
            .split('\n')
            .filter((x) => !gone.has(x.trim()))
            .join('\n')
        )
      // One policy left: its text goes back to the one box
      const one = left.filter(wantsSurvey)
      if (before.own && one.length < 2) {
        const o = one[0] && ownOf(before.own, one[0].id)
        setWarranty(o?.on ? o.text : '')
        setOwnWarranties(null)
      }
      if (!left.some(wantsSurvey)) {
        setSurveyOn(false)
        setDocsOn(false)
      }
      if (!left.some(hasPolicyFile)) setNoticesOn(false)
      return
    }
    setAdding(record.id)
    try {
      const saved = ok(await window.api.scanSaved(record.id))
      const added = toMailPolicy(record.id, saved, settings, inceptionOf(record))
      setPolicies((l) => (l.some((p) => p.id === added.id) ? l : [...l, added]))
      const before = surveyRef.current
      const mine = uniqueLines(own)
      const others = before.policies.filter((p) => p.id !== added.id && wantsSurvey(p))
      if (before.own) {
        if (wantsSurvey(added))
          setOwnWarranties((m) => m && { ...m, [added.id]: { on: true, text: mine } })
      } else if (
        wantsSurvey(added) &&
        mine &&
        others.length &&
        before.warranty.trim() &&
        mine !== uniqueLines([before.warranty])
      )
        // The vessel's records say other warranties for this policy: each keeps its own
        setOwnWarranties({
          ...Object.fromEntries(others.map((p) => [p.id, { on: true, text: before.warranty }])),
          [added.id]: { on: true, text: mine }
        })
      else setWarranty((w) => uniqueLines([w, mine]))
      // Parts the first policy had no use for (War, then P&I); one unticked by the user stays so
      if (wantsSurvey(added) && !policies.some(wantsSurvey)) {
        setSurveyOn(true)
        setDocsOn(true)
      }
      if (hasPolicyFile(added) && !policies.some(hasPolicyFile)) setNoticesOn(true)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Could not read the signed files')
    } finally {
      setAdding('')
    }
  }

  // Policies are added one after the other: each sees what the one before left
  const surveyRef = useRef({ policies, warranty, own: ownWarranties })
  useEffect(() => {
    surveyRef.current = { policies, warranty, own: ownWarranties }
  }, [policies, warranty, ownWarranties])

  // Policies signed together go out together
  const joined = useRef(false)
  useEffect(() => {
    if (loading || joined.current) return
    joined.current = true
    void (async () => {
      for (const id of together || []) {
        const o = others.find((x) => x.id === id)
        if (o) await togglePolicy(o, true)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the vessel's data is in
  }, [loading])

  const offered = subjectivities.filter((s) =>
    policies.some((p) => inTypeScope(s.typeScope, p.target.typeCode))
  )
  const offeredIds = new Set(offered.map((s) => s.id))
  const premiums = policies.filter((p) => p.premiumOn)
  const surveyed = policies.filter(wantsSurvey)
  /** Each policy's own warranties; null = one text for all */
  const own =
    ownWarranties && surveyed.length > 1
      ? surveyed.map((p) => ({ p, ...ownOf(ownWarranties, p.id) }))
      : null
  const ownOn = own?.filter((o) => o.on) || []
  const noWarranty = ownOn.find((o) => !linesOf(o.text).length)
  const openField = ownOn.find((o) => /\{\w+\}/.test(o.text))
  const warrantyProblem = !surveyOn
    ? ''
    : own
      ? !ownOn.length
        ? 'Tick a policy of the survey warranties, or untick that part.'
        : noWarranty
          ? `Choose or type the survey warranty of the ${policyLabel(noWarranty.p.target)}, or untick it.`
          : openField
            ? `Fill in the {...} of the survey warranty of the ${policyLabel(openField.p.target)}.`
            : ''
      : !linesOf(warranty).length
        ? 'Choose or type the survey warranty, or untick that part.'
        : /\{\w+\}/.test(warranty)
          ? 'Fill in the {...} of the survey warranty.'
          : ''
  /** One text for all, or one per policy: what is typed goes along */
  const splitWarranties = (split: boolean): void => {
    if (split) {
      setOwnWarranties(
        Object.fromEntries(surveyed.map((p) => [p.id, { on: true, text: warranty }]))
      )
      return
    }
    setWarranty(uniqueLines(ownOn.map((o) => o.text)))
    setOwnWarranties(null)
  }
  // Hull and P&I may each have the same document in their list: named once
  const docLines = [
    ...offered.filter((s) => ticked.includes(s.id)).map((s) => s.text),
    ...otherDocs
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
  ].filter((x, i, l) => l.indexOf(x) === i)

  const noDates = premiums.find((p) => !p.dates.length || p.dates.some((d) => !d))
  const problem = !subject.trim()
    ? 'Enter the subject.'
    : warrantyProblem
      ? warrantyProblem
      : noDates
        ? policies.length > 1
          ? `Enter the instalments of the ${policyLabel(noDates.target)}, or untick its premium part.`
          : 'Enter the instalments, or untick the premium part.'
        : docsOn && !docLines.length && !loading
          ? 'Tick the documents to be provided, or untick that part.'
          : ''

  const html = useMemo(
    () =>
      buildSignedMailHtml(settings.mail, {
        attached: policies.flatMap((p) => {
          const withDebit = debitWithPolicy(p)
          return p.files
            .filter((f) => f.on && !(withDebit && isDebitAdvice(f)))
            .map((f) => ({ line: f.line, withDebit: withDebit && f.kind === 'policy' }))
        }),
        warranties: !surveyOn
          ? null
          : own
            ? joinWarranties(
                ownOn.map((o) => ({ label: policyLabel(o.p.target), lines: linesOf(o.text) })),
                surveyed.length
              )
            : [{ lines: linesOf(warranty) }],
        instalments: premiums.length
          ? joinInstalments(
              premiums.map((p) => ({
                label: policyLabel(p.target),
                dates: p.dates.filter(Boolean)
              })),
              policies.length
            )
          : null,
        documents: docsOn ? docLines : null,
        notices: noticesOn
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the derived lists follow these
    [
      settings,
      policies,
      surveyOn,
      warranty,
      ownWarranties,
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
        await window.api.scanCreateEmail({
          subject: subject.trim(),
          html,
          policies: policies.map((p) => ({
            id: p.id,
            files: p.files.filter((f) => f.on).map((f) => f.name)
          }))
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
      title={`Email: ${joinAnd(policies.map((p) => p.target.policyNumber))} - ${target.vesselName}`}
      icon={<Mail size={18} />}
      onClose={onClose}
      width={1240}
      guard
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
            disabled={!!problem || opening || loading || !!adding}
            title={problem || (adding ? 'Wait until the file is added' : undefined)}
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
              onChange={(e) => setOwnSubject(e.target.value)}
            />
          </Field>
          {others.length > 0 && (
            <section className="scan-part" style={{ marginTop: 12 }}>
              <b>Also in this email</b>
              {others.map((o) => (
                <label key={o.id} className="scan-mail-tick" style={{ marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={policies.some((p) => p.id === o.id)}
                    disabled={loading || !!adding}
                    onChange={(e) => void togglePolicy(o, e.target.checked)}
                  />
                  {o.policyTypeName} Policy {o.policyNumber}
                  {inceptionOf(o) && (
                    <span className="muted">from {formatDate(inceptionOf(o))}</span>
                  )}
                  {adding === o.id && <Loader2 size={14} className="spin" />}
                </label>
              ))}
            </section>
          )}
          <section className="scan-part" style={{ marginTop: 12 }}>
            <b>Attached documents</b>
            {policies.map((p) => (
              <div key={p.id}>
                {policies.length > 1 && (
                  <div className="muted" style={{ marginTop: 10, fontSize: '0.82rem' }}>
                    {policyLabel(p.target)}
                  </div>
                )}
                {p.files.map((f, i) => (
                  <div key={f.name} className="scan-mail-file">
                    <input
                      type="checkbox"
                      aria-label={`Attach ${f.name}`}
                      title={f.name}
                      checked={f.on}
                      onChange={(e) => patchFile(p, i, { on: e.target.checked })}
                    />
                    <input
                      type="text"
                      aria-label={`Text for ${f.name}`}
                      title={f.name}
                      value={f.line}
                      disabled={!f.on || (debitWithPolicy(p) && isDebitAdvice(f))}
                      onChange={(e) => patchFile(p, i, { line: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            ))}
          </section>
          <Part title="Condition survey warranties" on={surveyOn} onToggle={setSurveyOn}>
            {surveyed.length > 1 && (
              <label className="scan-mail-tick" style={{ marginBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={!!own}
                  onChange={(e) => splitWarranties(e.target.checked)}
                />
                Different for each policy
              </label>
            )}
            {own ? (
              own.map((o) => {
                const label = policyLabel(o.p.target)
                const patch = (x: Partial<{ on: boolean; text: string }>): void =>
                  setOwnWarranties((m) => m && { ...m, [o.p.id]: { ...ownOf(m, o.p.id), ...x } })
                return (
                  <div key={o.p.id} style={{ marginBottom: 12 }}>
                    <label className="scan-mail-tick" style={{ marginBottom: 6 }}>
                      <input
                        type="checkbox"
                        aria-label={`Survey warranties of the ${label}`}
                        checked={o.on}
                        onChange={(e) => patch({ on: e.target.checked })}
                      />
                      <b>{label}</b>
                    </label>
                    {o.on && (
                      <WarrantyBox
                        label={label}
                        value={o.text}
                        templates={templates}
                        onChange={(text) => patch({ text })}
                      />
                    )}
                  </div>
                )
              })
            ) : (
              <WarrantyBox value={warranty} templates={templates} onChange={setWarranty} />
            )}
          </Part>
          {policies.map((p) => (
            <Part
              key={p.id}
              title={
                policies.length > 1
                  ? `Premium payment: ${policyLabel(p.target)}`
                  : 'Premium payment'
              }
              on={p.premiumOn}
              onToggle={(on) => patchPolicy(p.id, { premiumOn: on })}
            >
              <div className="form-grid">
                <Field label="First instalment due" htmlFor={`scan-mail-first-${p.id}`}>
                  <DateInput
                    id={`scan-mail-first-${p.id}`}
                    value={p.first}
                    onChange={(e) =>
                      patchPolicy(p.id, {
                        first: e.target.value,
                        dates: instalmentDates(e.target.value, p.dates.length)
                      })
                    }
                  />
                </Field>
                <Field
                  label="Instalments"
                  htmlFor={`scan-mail-count-${p.id}`}
                  hint="Spread over 12 months"
                >
                  <select
                    id={`scan-mail-count-${p.id}`}
                    value={p.dates.length || ''}
                    disabled={!p.first}
                    onChange={(e) =>
                      patchPolicy(p.id, { dates: instalmentDates(p.first, Number(e.target.value)) })
                    }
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
              {p.dates.length > 1 && (
                <div className="scan-mail-dates">
                  {p.dates.map((d, i) => (
                    <label key={i}>
                      <span className="muted">{i + 1}</span>
                      <DateInput
                        aria-label={`Instalment ${i + 1} due`}
                        value={d}
                        onChange={(e) =>
                          patchPolicy(p.id, {
                            dates: p.dates.map((x, k) => (k === i ? e.target.value : x))
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </Part>
          ))}
          <Part title="Documents within 7 days" on={docsOn} onToggle={setDocsOn}>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: '0.8rem' }}>
              {loading
                ? 'Checking what the vessel is missing...'
                : 'From the subjectivities. Those with no document linked in the app are ticked.'}
            </p>
            <CheckList
              options={offered}
              getKey={(s) => s.id}
              getLabel={(s) => s.text}
              selected={ticked.filter((id) => offeredIds.has(id))}
              onChange={(ids) =>
                setTicked((l) => [...l.filter((id) => !offeredIds.has(id)), ...ids])
              }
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
