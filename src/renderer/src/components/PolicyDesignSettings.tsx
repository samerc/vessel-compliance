import { useEffect, useRef, useState } from 'react'
import { Eye, Loader2, RotateCcw, Save } from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  DESIGN_LIMITS,
  FIRST_DESIGN,
  OFFICE_DESIGN,
  resolvePolicyDesign,
  type PolicyDesign
} from '../../../shared/policyDesign'
import type { PolicyListRow } from '../../../shared/types'
import { asArray, ok } from '../utils/ipc'
import { useUnsavedGuard } from '../utils/useUnsavedGuard'
import { PageViewer } from './PdfPages'
import { Combobox, Field, SegmentedControl, Spinner } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

type NumberKey = keyof typeof DESIGN_LIMITS
type BoolKey = {
  [K in keyof PolicyDesign]: PolicyDesign[K] extends boolean ? K : never
}[keyof PolicyDesign]
type DocKind = 'policy' | 'da' | 'ca'

const TEXT_NUMBERS: [NumberKey, string][] = [
  ['fontSize', 'Text size (pt)'],
  ['openingFontSize', 'Opening paragraph size (pt)'],
  ['marginLeft', 'Left margin (mm)'],
  ['marginRight', 'Right margin (mm)'],
  ['titleWidth', 'Width of the title column (mm)']
]

const SPACE_NUMBERS: [NumberKey, string][] = [
  ['sectionGap', 'Between sections, policy (pt)'],
  ['adviceSectionGap', 'Between sections, advices (pt)'],
  ['paragraphGap', 'Between paragraphs (pt)'],
  ['listGap', 'Between list items (pt)'],
  ['signatureSpace', 'For the signature, bottom of each policy page (mm)']
]

const POLICY_TICKS: [BoolKey, string][] = [
  ['classificationSection', 'Classification as its own section (not on War)'],
  ['listDashes', 'Dash before each clause and deductible'],
  ['raisedOrdinals', 'Raised letters in 1st, 4/4ths'],
  ['italicTerms', 'Name of the Terms and Conditions in italics'],
  ['boldNotice', 'Important Notice in bold'],
  ['warNotice', 'Important Notice on War policies'],
  ['boldSums', 'Agreed value (Hull) and sum insured (War) in bold'],
  ['mergeRoles', 'A company with several roles printed once, with its roles together']
]

const ADVICE_TICKS: [BoolKey, string][] = [
  ['daPerAnnum', 'Pro-rata: show the premium per annum'],
  ['daFullPremiumLoss', 'Print "Full annual premium payable in case of loss"'],
  ['daSingleInstalment', 'Print the "1st Instalment" line for a single payment'],
  ['caSubjectLine', 'Credit Advice: print "Subject to the terms…"']
]

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

const sameDesign = (a: PolicyDesign, b: PolicyDesign): boolean =>
  (Object.keys(OFFICE_DESIGN) as (keyof PolicyDesign)[]).every((k) => a[k] === b[k])

/** A number typed freely; kept within its limits when the field is left */
function NumberInput({
  id,
  value,
  limits,
  step = 0.5,
  onChange
}: {
  id: string
  value: number
  limits: readonly [number, number]
  step?: number
  onChange: (n: number) => void
}): React.JSX.Element {
  const [text, setText] = useState<string | null>(null)
  const [min, max] = limits
  return (
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={text ?? value}
      onChange={(e) => {
        setText(e.target.value)
        const n = parseFloat(e.target.value)
        if (Number.isFinite(n) && n >= min && n <= max) onChange(n)
      }}
      onBlur={() => {
        const n = parseFloat(text ?? '')
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)))
        setText(null)
      }}
    />
  )
}

/** A few choices side by side, under a label */
function Choice<K extends string>({
  label,
  items,
  value,
  onChange
}: {
  label: string
  items: [K, string][]
  value: K
  onChange: (k: K) => void
}): React.JSX.Element {
  return (
    <Field label={label}>
      <div>
        <SegmentedControl
          items={items.map(([key, text]) => ({ key, label: text }))}
          value={value}
          onChange={onChange}
        />
      </div>
    </Field>
  )
}

/** Policy Settings > General > Document design: the look of the policy, Debit and Credit Advice */
export default function PolicyDesignSettings({
  saveSettings,
  showSuccess,
  showError
}: {
  /** Merges keys into the policyExportSettings setting */
  saveSettings: (patch: Record<string, unknown>) => Promise<void>
  showSuccess: (msg: string) => void
  showError: (msg: string) => void
}): React.JSX.Element {
  const [design, setDesign] = useState<PolicyDesign | null>(null)
  const [saved, setSaved] = useState<PolicyDesign>(OFFICE_DESIGN)
  const [cardSize, setCardSize] = useState(9)
  const [savedCardSize, setSavedCardSize] = useState(9)
  const [policies, setPolicies] = useState<PolicyListRow[]>([])
  const [policy, setPolicy] = useState<PolicyListRow | null>(null)
  const [search, setSearch] = useState<string | null>(null)
  const [kind, setKind] = useState<DocKind>('policy')
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState<'save' | 'preview' | null>(null)
  const [shown, setShown] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    void (async () => {
      try {
        const [raw, size, list] = await Promise.all([
          window.api.getSetting('policyExportSettings'),
          window.api.getSetting('policy_font_size'),
          window.api.getPoliciesList().catch(() => [])
        ])
        if (!alive.current) return
        const text = ok(raw)
        const d = resolvePolicyDesign(text ? JSON.parse(text).design : null)
        setSaved(d)
        setDesign(d)
        const pt = parseInt(ok(size) || '', 10) || 9
        setCardSize(pt)
        setSavedCardSize(pt)
        const rows = asArray<PolicyListRow>(list)
        setPolicies(rows)
        setPolicy(rows[0] ?? null)
      } catch (e) {
        if (alive.current) setLoadError(messageOf(e, 'The design could not be read'))
      }
    })()
    return () => {
      alive.current = false
    }
  }, [])

  // The shown PDF is freed when it is closed
  useEffect(() => () => void shown?.loadingTask.destroy(), [shown])

  const dirty = !!design && (!sameDesign(design, saved) || cardSize !== savedCardSize)
  useUnsavedGuard(dirty)

  if (loadError) return <p style={{ color: 'var(--danger)' }}>{loadError}</p>
  if (!design) return <Spinner />

  const format = sameDesign(design, OFFICE_DESIGN)
    ? 'office'
    : sameDesign(design, FIRST_DESIGN)
      ? 'first'
      : 'own'

  const put = <K extends keyof PolicyDesign>(key: K, value: PolicyDesign[K]): void =>
    setDesign((d) => (d ? { ...d, [key]: value } : d))

  const save = async (): Promise<void> => {
    setBusy('save')
    try {
      await saveSettings({ design })
      setSaved(design)
      if (cardSize !== savedCardSize) {
        ok(await window.api.setSetting('policy_font_size', String(cardSize)))
        setSavedCardSize(cardSize)
      }
      showSuccess('Document design saved')
    } catch (e) {
      showError(messageOf(e, 'The design was not saved'))
    } finally {
      setBusy(null)
    }
  }

  const preview = async (): Promise<void> => {
    if (!policy) return
    setBusy('preview')
    try {
      const { previewPolicyDesign } = await import('../services/PolicyExportService')
      const data = await previewPolicyDesign(policy.id, design, kind)
      const doc = await pdfjs.getDocument({ data }).promise
      if (!alive.current) {
        void doc.loadingTask.destroy()
        return
      }
      setPage(0)
      setShown(doc)
    } catch (e) {
      showError(messageOf(e, 'The preview could not be made'))
    } finally {
      if (alive.current) setBusy(null)
    }
  }

  const numbers = (list: [NumberKey, string][]): React.JSX.Element[] =>
    list.map(([key, label]) => (
      <Field key={key} label={label} htmlFor={`pd-${key}`}>
        <NumberInput
          id={`pd-${key}`}
          value={design[key]}
          limits={DESIGN_LIMITS[key]}
          onChange={(n) => put(key, n)}
        />
      </Field>
    ))

  const ticks = (list: [BoolKey, string][]): React.JSX.Element => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
      {list.map(([key, label]) => (
        <label
          key={key}
          style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}
        >
          <input
            type="checkbox"
            checked={design[key]}
            onChange={(e) => put(key, e.target.checked)}
            style={{ width: 'auto', margin: 0 }}
          />
          {label}
        </label>
      ))}
    </div>
  )

  return (
    <div>
      <div className="form-section">
        <h4 className="form-section-title">Document design</h4>
        <p className="field-hint" style={{ margin: '0 0 14px' }}>
          How policies, Debit Advices, Credit Advices and endorsements look. Signed documents keep
          the design they were signed with. The section order and the wordings have their own tabs.
        </p>
        <SegmentedControl
          items={[
            { key: 'office', label: 'Office format' },
            { key: 'first', label: 'First app format' },
            { key: 'own', label: 'Own format', hidden: format !== 'own' }
          ]}
          value={format}
          onChange={(id) => {
            if (id !== 'own') setDesign({ ...(id === 'office' ? OFFICE_DESIGN : FIRST_DESIGN) })
          }}
        />
      </div>

      <div className="form-section">
        <h4 className="form-section-title">Text and page</h4>
        <div className="form-grid">
          {numbers(TEXT_NUMBERS)}
          <Choice
            label="Letterhead and footer colour"
            items={[
              ['black', 'Black'],
              ['grey', 'Grey']
            ]}
            value={design.ink}
            onChange={(k) => put('ink', k)}
          />
          <Choice
            label="Footer"
            items={[
              ['centred', 'Centred'],
              ['left', 'Left']
            ]}
            value={design.footerStyle}
            onChange={(k) => put('footerStyle', k)}
          />
          <Choice
            label="US dollar amounts"
            items={[
              ['US$', 'US$50,000'],
              ['USD', 'USD 50,000']
            ]}
            value={design.usdSign}
            onChange={(k) => put('usdSign', k)}
          />
        </div>
      </div>

      <div className="form-section">
        <h4 className="form-section-title">Spaces</h4>
        <div className="form-grid">
          {numbers(SPACE_NUMBERS.filter(([k]) => k !== 'paragraphGap' || !design.blankLines))}
        </div>
        {ticks([['blankLines', 'Leave a whole empty line between paragraphs']])}
      </div>

      <div className="form-section">
        <h4 className="form-section-title">Policy</h4>
        <div className="form-grid">
          <Choice
            label="Insured vessel"
            items={[
              ['sentence', 'One sentence'],
              ['list', 'List of details']
            ]}
            value={design.vesselStyle}
            onChange={(k) => put('vesselStyle', k)}
          />
          <Choice
            label="Numbers of the trading warranty"
            items={[
              ['brackets', '(1)  a.'],
              ['plain', '1)  a)']
            ]}
            value={design.numbering}
            onChange={(k) => put('numbering', k)}
          />
          {design.classificationSection && (
            <Field
              label="Classification wording"
              htmlFor="pd-class"
              span="all"
              hint="{class} is the vessel's class"
            >
              <textarea
                id="pd-class"
                rows={2}
                value={design.classificationText}
                onChange={(e) => put('classificationText', e.target.value)}
              />
            </Field>
          )}
          <Field
            label="Note under the subjectivities"
            htmlFor="pd-subj"
            span="all"
            hint="Empty: the note of the quotation"
          >
            <textarea
              id="pd-subj"
              rows={2}
              value={design.subjectivitiesNote}
              onChange={(e) => put('subjectivitiesNote', e.target.value)}
            />
          </Field>
        </div>
        {ticks(POLICY_TICKS)}
      </div>

      <div className="form-section">
        <h4 className="form-section-title">Debit and Credit Advice</h4>
        <div className="form-grid">
          <Choice
            label="Bank details"
            items={[
              ['bottom', 'Page bottom'],
              ['table', 'In the table']
            ]}
            value={design.bankPosition}
            onChange={(k) => put('bankPosition', k)}
          />
          <Field
            label="Company under the date"
            htmlFor="pd-company"
            span={2}
            hint="Empty: the company name of the report settings"
          >
            <input
              id="pd-company"
              value={design.adviceCompany}
              onChange={(e) => put('adviceCompany', e.target.value)}
            />
          </Field>
          {design.bankPosition === 'bottom' && (
            <Field
              label="Line above the bank details"
              htmlFor="pd-bank"
              span="all"
              hint="{currency} is the currency of the premium"
            >
              <input
                id="pd-bank"
                value={design.bankHeading}
                onChange={(e) => put('bankHeading', e.target.value)}
              />
            </Field>
          )}
        </div>
        {ticks(ADVICE_TICKS)}
      </div>

      <div className="form-section">
        <h4 className="form-section-title">Blue cards</h4>
        <div className="form-grid">
          <Field
            label="Text size (pt)"
            htmlFor="pd-card"
            hint="The rest of the design does not change them"
          >
            <NumberInput
              id="pd-card"
              value={cardSize}
              limits={[8, 16]}
              step={1}
              onChange={(n) => setCardSize(Math.round(n))}
            />
          </Field>
        </div>
      </div>

      <div className="form-section">
        <h4 className="form-section-title">Preview</h4>
        {policies.length === 0 ? (
          <p className="field-hint">Create a policy in the app first to see a preview.</p>
        ) : (
          <div className="form-grid">
            <Field label="Policy" htmlFor="pd-policy">
              <Combobox
                id="pd-policy"
                options={policies}
                getKey={(p) => p.id}
                getLabel={(p) => p.policyNumber}
                getDetail={(p) => p.vesselName}
                value={
                  search ?? (policy ? `${policy.policyNumber} · ${policy.vesselName || ''}` : '')
                }
                onInputChange={setSearch}
                onSelect={(p) => {
                  setPolicy(p)
                  setSearch(null)
                }}
                onBlur={() => setSearch(null)}
              />
            </Field>
            <Choice
              label="Document"
              items={[
                ['policy', 'Policy'],
                ['da', 'Debit Advice'],
                ['ca', 'Credit Advice']
              ]}
              value={kind}
              onChange={setKind}
            />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
        <button
          type="button"
          className="btn-primary"
          disabled={!dirty || !!busy}
          title={!dirty ? 'Nothing changed since the last save' : undefined}
          onClick={() => void save()}
        >
          <Save size={14} /> Save
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={!policy || !!busy}
          title={!policy ? 'Choose a policy to see it with first' : undefined}
          onClick={() => void preview()}
        >
          {busy === 'preview' ? <Loader2 size={14} className="spin" /> : <Eye size={14} />}{' '}
          {busy === 'preview' ? 'Preparing…' : 'Preview'}
        </button>
        {dirty && (
          <button
            type="button"
            className="btn-secondary"
            disabled={!!busy}
            onClick={() => {
              setDesign(saved)
              setCardSize(savedCardSize)
            }}
          >
            <RotateCcw size={14} /> Undo changes
          </button>
        )}
      </div>

      {shown && (
        <PageViewer
          title={policy?.policyNumber}
          doc={shown}
          page={page}
          onPage={setPage}
          onClose={() => setShown(null)}
        />
      )}
    </div>
  )
}
