import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  DEFAULT_SIGNED_SCAN_SETTINGS,
  SIGNED_SCAN_SETTINGS_KEY,
  parseSignedScanSettings,
  signedScanFileName
} from '../../../shared/signedScan'
import { DEFAULT_SIGNED_MAIL_TEXTS, SIGNED_MAIL_LABELS } from '../../../shared/signedMail'
import type { SignedMailTexts } from '../../../shared/signedMail'
import type { SignedScanKind, SignedScanSettings, SignedScanType } from '../../../shared/signedScan'
import type { PolicyType } from '../../../shared/types'
import { asArray, ok } from '../utils/ipc'
import { DragHandle, Field, MultiSelect, moveInArray, useDragSort } from './ui'

const EXAMPLE = { policyNumber: 'H26210099', vesselName: 'VESSEL NAME', typeName: 'Hull' }

/** Policy Settings, Signed Scans: the document types of a signed scan and how the files are named */
export default function SignedScanSettingsTab({
  showSuccess,
  showError
}: {
  showSuccess: (m: string) => void
  showError: (m: string) => void
}): React.JSX.Element {
  const [settings, setSettings] = useState<SignedScanSettings | null>(null)
  const [saved, setSaved] = useState('')
  const [covers, setCovers] = useState<{ code: string; name: string }[]>([])

  useEffect(() => {
    void (async () => {
      const [raw, types] = await Promise.all([
        window.api.getSetting(SIGNED_SCAN_SETTINGS_KEY).catch(() => null),
        window.api.getPolicyTypes().catch(() => [])
      ])
      const s = parseSignedScanSettings(typeof raw === 'string' ? raw : null)
      setSettings(s)
      setSaved(JSON.stringify(s))
      const byCode = new Map<string, string>()
      for (const t of asArray<PolicyType>(types))
        if (t.code && !byCode.has(t.code)) byCode.set(t.code, t.name)
      setCovers([...byCode].map(([code, name]) => ({ code, name })))
    })()
  }, [])

  const types = settings?.types || []
  const setTypes = (next: SignedScanType[]): void =>
    setSettings((s) => (s ? { ...s, types: next } : s))
  const patch = (id: string, p: Partial<SignedScanType>): void =>
    setTypes(types.map((t) => (t.id === id ? { ...t, ...p } : t)))
  const sort = useDragSort(types.length, (from, to) => setTypes(moveInArray(types, from, to)))

  if (!settings) return <p className="muted">Loading...</p>

  const problem = !settings.pattern.includes('{type}')
    ? 'The file name needs {type}, otherwise every document gets the same name.'
    : !settings.pattern.includes('{policy_number}')
      ? 'The file name needs {policy_number}.'
      : types.some((t) => !t.name.trim())
        ? 'Every document type needs a name.'
        : types.length === 0
          ? 'Add at least one document type.'
          : ''

  const save = async (): Promise<void> => {
    try {
      const raw = JSON.stringify(settings)
      ok(await window.api.setSetting(SIGNED_SCAN_SETTINGS_KEY, raw))
      setSaved(raw)
      showSuccess('Signed scan settings saved')
    } catch (e) {
      showError((e instanceof Error && e.message) || 'Failed to save')
    }
  }

  return (
    <div>
      <h4 className="form-section-title">Signed Scans</h4>
      <p className="muted" style={{ fontSize: '0.82rem', marginBottom: 12 }}>
        The documents a signed scan is split into (vessel page, Policies tab, Signed scan) and the
        names their files get. The T&amp;C added behind the policy is the default of each cover in
        T&amp;C Templates.
      </p>
      <div className="form-grid">
        <Field
          label="File name"
          span="all"
          htmlFor="scan-pattern"
          hint="Fields: {policy_number}, {vessel}, {cover}, {type}. Keep {policy_number} first: the app recognises the folder of a policy by it."
        >
          <input
            id="scan-pattern"
            type="text"
            value={settings.pattern}
            onChange={(e) => setSettings({ ...settings, pattern: e.target.value })}
          />
        </Field>
      </div>
      <h4 className="form-section-title" style={{ marginTop: 18 }}>
        Document types
      </h4>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 36 }} />
              <th>Name in the file</th>
              <th style={{ width: 190 }}>Kind</th>
              <th style={{ width: 200 }}>Covers</th>
              <th style={{ width: 44 }} />
            </tr>
          </thead>
          <tbody>
            {types.map((t, i) => (
              <tr key={t.id} {...sort.rowProps(i)}>
                <td>
                  <DragHandle {...sort.handleProps(i, `Move ${t.name || 'type'}`)} />
                </td>
                <td>
                  <input
                    type="text"
                    aria-label="Document type name"
                    value={t.name}
                    onChange={(e) => patch(t.id, { name: e.target.value })}
                    style={{ width: '100%' }}
                  />
                  <span className="field-hint">
                    {signedScanFileName(settings, t, EXAMPLE, {
                      endorsementNumber: '1',
                      subject: 'Change of flag'
                    })}
                  </span>
                </td>
                <td>
                  <select
                    aria-label="Kind of document"
                    value={t.kind}
                    onChange={(e) => patch(t.id, { kind: e.target.value as SignedScanKind })}
                  >
                    <option value="document">Document</option>
                    <option value="policy">Policy (adds the T&amp;C)</option>
                    <option value="endorsement">Endorsement</option>
                  </select>
                  {t.kind === 'endorsement' && (
                    <span className="field-hint">Name fields: {'{number}, {subject}'}</span>
                  )}
                </td>
                <td>
                  <MultiSelect
                    options={covers}
                    getKey={(c) => c.code}
                    getLabel={(c) => c.name}
                    selected={t.covers}
                    onChange={(codes) => patch(t.id, { covers: codes })}
                    placeholder="Every cover"
                  />
                </td>
                <td>
                  <button
                    className="btn-ghost btn-icon btn-sm"
                    style={{ color: 'var(--danger)' }}
                    title="Remove"
                    aria-label={`Remove ${t.name}`}
                    onClick={() => setTypes(types.filter((x) => x.id !== t.id))}
                  >
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <button
          className="btn-secondary"
          onClick={() =>
            setTypes([
              ...types,
              { id: crypto.randomUUID(), name: '', kind: 'document', covers: [] }
            ])
          }
        >
          <Plus size={15} /> Add type
        </button>
      </div>
      <h4 className="form-section-title" style={{ marginTop: 18 }}>
        Email
      </h4>
      <p className="muted" style={{ fontSize: '0.82rem', marginBottom: 12 }}>
        The texts of the email prepared after a signed scan is saved. Text between [[ and ]] is
        written only when the survey warranties are in the email. An empty text goes back to the
        default.
      </p>
      <div className="form-grid">
        {(Object.keys(SIGNED_MAIL_LABELS) as (keyof SignedMailTexts)[]).map((k) => {
          const set = (v: string): void =>
            setSettings({ ...settings, mail: { ...settings.mail, [k]: v } })
          return (
            <Field
              key={k}
              label={SIGNED_MAIL_LABELS[k]}
              span="all"
              htmlFor={`scan-mail-${k}`}
              hint={
                k === 'subject' ? 'Fields: {vessel}, {cover}, {policy_number}, {year}' : undefined
              }
            >
              {k === 'subject' ? (
                <input
                  id={`scan-mail-${k}`}
                  type="text"
                  value={settings.mail[k]}
                  placeholder={DEFAULT_SIGNED_MAIL_TEXTS[k]}
                  onChange={(e) => set(e.target.value)}
                />
              ) : (
                <textarea
                  id={`scan-mail-${k}`}
                  rows={3}
                  value={settings.mail[k]}
                  placeholder={DEFAULT_SIGNED_MAIL_TEXTS[k]}
                  onChange={(e) => set(e.target.value)}
                />
              )}
            </Field>
          )
        })}
      </div>
      <div className="form-actions" style={{ marginTop: 14, alignItems: 'center' }}>
        <button className="btn-ghost" onClick={() => setSettings(DEFAULT_SIGNED_SCAN_SETTINGS)}>
          Reset to default
        </button>
        <span className="field-error" style={{ flex: 1 }}>
          {problem}
        </span>
        <button
          className="btn-primary"
          disabled={!!problem || JSON.stringify(settings) === saved}
          title={
            problem ||
            (JSON.stringify(settings) === saved ? 'Nothing changed since the last save' : undefined)
          }
          onClick={() => void save()}
        >
          Save
        </button>
      </div>
    </div>
  )
}
