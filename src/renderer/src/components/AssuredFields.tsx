import { useState } from 'react'
import { Check, Eye, X } from 'lucide-react'
import type { Entity } from '../../../shared/types'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import {
  addressChoices,
  matchRoles,
  papersOf,
  sameNameEntities,
  sourceOf,
  typesFor,
  withCompany,
  type AssuredDraft,
  type AssuredLists
} from '../utils/assuredDraft'
import { sameRole } from '../../../shared/assuredAddress'
import { sameCompany } from '../../../shared/scanPolicies'
import { filePaths } from '../utils/filePaths'
import { sameTypeUndecided } from '../utils/sameType'
import AskButton from './AskButton'
import SameTypeFiles from './SameTypeFiles'
import { useFilePreview } from './useFilePreview'
import { Badge, Combobox, Field, FileDrop } from './ui'

interface CompanyOption {
  id: string
  name: string
  detail: string
  entity?: Entity
}

/**
 * The fields of one assured: company (existing or new), role, address and papers. Only fields: the
 * page around it has the form and its buttons (Assured tab, Add vessel).
 */
export default function AssuredFields({
  draft: d,
  all,
  lists,
  disabled,
  onChange
}: {
  draft: AssuredDraft
  /** Every assured of the form, this one included */
  all: AssuredDraft[]
  lists: AssuredLists
  /** While saving */
  disabled?: boolean
  onChange: (update: (d: AssuredDraft) => AssuredDraft) => void
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  const { showError } = useToast()
  const { showFile, preview } = useFilePreview()
  const [more, setMore] = useState(false)
  const set = (patch: Partial<AssuredDraft>): void => onChange((x) => ({ ...x, ...patch }))

  const canPapers = hasPermission('documents:upload') && hasPermission('entities:edit')
  const canAddress = hasPermission('entities:addresses')
  const others = all.filter((x) => x.key !== d.key)
  const source = sourceOf(d, all)
  const isNew = !d.entityId && !source
  const locked = !!d.saved.entityId
  const twins = isNew ? sameNameEntities(lists.entities, d.name) : []
  // The same but for the dots or the legal form: offered, never taken by itself
  const alike =
    isNew && !locked && !d.separate && twins.length === 0 && d.name.trim().length > 3
      ? lists.entities.filter((e) => sameCompany(e.name, d.name)).slice(0, 3)
      : []

  const options: CompanyOption[] = [
    ...others
      .filter((o) => !o.entityId && !o.fromKey && o.name.trim())
      .map((o) => ({ id: o.key, name: o.name, detail: 'entered in this form' })),
    ...lists.entities.map((e) => ({
      id: e.id,
      name: e.name,
      detail: e.identifier || '',
      entity: e
    }))
  ]
  const pickName = (text: string, picked?: { entityId?: string; fromKey?: string }): void =>
    onChange((x) => withCompany(x, text, lists, others, picked))

  const { own, fromSource: sourceAddress, typing: typed } = addressChoices(d, source, lists)
  const choices = own.length > 0 || !!sourceAddress
  const typing = canAddress && typed

  const types = typesFor(lists, d.type)
  const onFile = d.entityId ? lists.docs.filter((x) => x.entityId === d.entityId && x.filePath) : []
  const { same } = papersOf(d, lists)
  const fileName = (p: string): string => p.replace(/^.*[\\/]/, '')

  const addPapers = async (files: File[]): Promise<void> => {
    set({ reading: true })
    try {
      const found = await window.api.analyzeEntityDocuments(d.type, await filePaths(files))
      onChange((x) => ({
        ...x,
        papers: [...x.papers, ...found.filter((f) => !x.papers.some((p) => p.path === f.path))]
      }))
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The files could not be read')
    } finally {
      set({ reading: false })
    }
  }

  const newRole =
    !!d.role.trim() && !d.saved.linkId && !lists.roles.some((r) => sameRole(r.name, d.role))

  return (
    <fieldset className="plain-fieldset assured-fields" disabled={disabled}>
      {d.error && <p className="field-error">{d.error}</p>}
      <div className="form-grid cols-2">
        <Field
          label="Company or person"
          required
          hint={
            d.entityId ? (
              <span style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap' }}>
                <span style={{ color: 'var(--success)' }}>
                  <Check size={13} /> Already in the Directory
                </span>
                {!locked && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      set({ entityId: '', separate: true, address: '' })
                      setMore(true)
                    }}
                  >
                    It is another company with this name
                  </button>
                )}
              </span>
            ) : source ? (
              `Same company as the ${source.role || 'other assured'} above`
            ) : twins.length > 1 && !d.separate ? (
              <>
                {twins.length} companies have this name: pick one from the list, or{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    set({ separate: true })
                    setMore(true)
                  }}
                >
                  it is another one
                </button>
              </>
            ) : alike.length > 0 ? (
              <>
                New. In the Directory already:{' '}
                {alike.map((e, i) => (
                  <span key={e.id}>
                    {i > 0 && ', '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => pickName(e.name, { entityId: e.id })}
                    >
                      use {e.name}
                    </button>
                  </span>
                ))}
              </>
            ) : d.name.trim() && !locked && !hasPermission('entities:create') ? (
              <>
                Not in the Directory: pick one from the list, or{' '}
                <AskButton
                  key={d.name}
                  what={`add ${d.name.trim()} to the Directory`}
                  permission="entities:create"
                >
                  ask for it to be added
                </AskButton>
              </>
            ) : d.name.trim() && !locked ? (
              'New: it is added to the Directory after a sanctions check'
            ) : undefined
          }
        >
          <Combobox
            aria-label="Company or person"
            value={d.name}
            onInputChange={(t) => pickName(t)}
            options={options}
            getKey={(o) => o.id}
            getLabel={(o) => o.name}
            getDetail={(o) => o.detail}
            onSelect={(o) => pickName(o.name, o.entity ? { entityId: o.id } : { fromKey: o.id })}
            autoHighlight={false}
            minChars={1}
            hideWhenEmpty
            disabled={locked}
            placeholder="Type a name to find it or add it..."
          />
        </Field>
        <Field
          label="Role on the vessel"
          required
          hint={
            newRole && !hasPermission('admin:settings') ? (
              <>
                Not in the list of roles: pick one, or{' '}
                <AskButton
                  key={d.role}
                  what={`add the role "${d.role.trim()}" to the list of roles`}
                  permission="admin:settings"
                >
                  ask for it to be added
                </AskButton>
              </>
            ) : undefined
          }
        >
          <Combobox
            aria-label="Role on the vessel"
            value={d.role}
            onInputChange={(role) => set({ role })}
            options={lists.roles}
            filter={matchRoles}
            getKey={(r) => r.id}
            getLabel={(r) => r.name}
            onSelect={(r) => set({ role: r.name })}
            autoHighlight={false}
            disabled={!!d.saved.linkId}
            emptyText={
              hasPermission('admin:settings')
                ? 'A new role: it is added to the list'
                : 'Not in the list of roles'
            }
            placeholder="Select or type a role..."
          />
        </Field>

        {isNew && !locked && (
          <Field label="Type">
            <select
              aria-label="Type"
              value={d.type}
              onChange={(e) => set({ type: e.target.value as 'company' | 'person' })}
            >
              <option value="company">Company</option>
              <option value="person">Person</option>
            </select>
          </Field>
        )}
        {isNew && !locked && !more && (
          <div style={{ alignSelf: 'end' }}>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setMore(true)}>
              Add email, phone, identifier
            </button>
          </div>
        )}
        {isNew && !locked && more && (
          <>
            <Field
              label="Identifier"
              required={d.separate}
              hint="Tells companies with the same name apart, e.g. Greek branch"
            >
              <input
                aria-label="Identifier"
                value={d.identifier}
                onChange={(e) => set({ identifier: e.target.value })}
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                aria-label="Email"
                value={d.email}
                onChange={(e) => set({ email: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <input
                aria-label="Phone"
                value={d.phone}
                onChange={(e) => set({ phone: e.target.value })}
              />
            </Field>
          </>
        )}

        {!d.saved.linkId && choices && (
          <Field
            label="Address for this role"
            span="all"
            hint={
              !d.address && own.length > 0
                ? `Nothing chosen: documents use the first one, ${own[0].label}`
                : undefined
            }
          >
            <select
              aria-label="Address for this role"
              value={d.address}
              onChange={(e) => set({ address: e.target.value })}
            >
              <option value="">Choose the address...</option>
              {sourceAddress && (
                <option value="same">
                  {source?.addressLabel || 'Main address'}: {sourceAddress.replace(/\s+/g, ' ')}
                </option>
              )}
              {own.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}: {a.addressLine1.replace(/\s+/g, ' ')}
                </option>
              ))}
              {canAddress && <option value="new">+ Another address</option>}
            </select>
          </Field>
        )}
        {!d.saved.linkId && typing && (
          <>
            <Field label={choices ? 'New address' : 'Address'}>
              <textarea
                aria-label="Address"
                rows={3}
                value={d.addressText}
                onChange={(e) => set({ addressText: e.target.value })}
                placeholder="Paste or type the full address"
              />
            </Field>
            <Field label="Name of this address" hint="Optional, e.g. Registered office">
              <input
                aria-label="Name of this address"
                value={d.addressLabel}
                onChange={(e) => set({ addressLabel: e.target.value })}
                placeholder="Main address"
              />
            </Field>
          </>
        )}
      </div>

      {canPapers && !source && (
        <div style={{ marginTop: '14px' }}>
          <div className="field-label" style={{ marginBottom: '6px' }}>
            Papers
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {types.map((t) => {
              const has = onFile.some((x) => x.documentTypeId === t.id)
              const added = d.papers.some((p) => !p.error && p.typeId === t.id)
              return (
                <Badge
                  key={t.id}
                  tone={has || added ? 'success' : t.isRequired ? 'warning' : 'neutral'}
                >
                  {t.name}
                  {added ? ' added' : has ? ' on file' : t.isRequired ? ' missing' : ''}
                </Badge>
              )
            })}
          </div>
          <FileDrop
            variant="bar"
            multiple
            busy={!!d.reading}
            disabled={disabled}
            busyText="Reading the files..."
            onFiles={(f) => void addPapers(f)}
            title="Drop all the papers here"
            hint="The app suggests each type, you check. They are moved to the vessel folder and renamed."
          />
          {same.map((s) => (
            <div key={s.key} style={{ marginTop: '10px' }}>
              <SameTypeFiles
                same={s}
                undecided={sameTypeUndecided(s)}
                noDates
                onChange={(patch) =>
                  onChange((x) => ({
                    ...x,
                    paperChoice: {
                      ...x.paperChoice,
                      [s.key]: { ...x.paperChoice[s.key], ...patch }
                    }
                  }))
                }
                onPreview={showFile}
              />
            </div>
          ))}
          {d.papers.map((p) => {
            const old = onFile.find((x) => x.documentTypeId === p.typeId)
            return (
              <div key={p.path} className="assured-paper">
                <span style={{ flex: 1, wordBreak: 'break-all' }}>
                  {p.name}
                  {p.error && (
                    <>
                      {' '}
                      <Badge tone="danger">{p.error}</Badge>
                    </>
                  )}
                  {old?.filePath && (
                    <span className="field-hint" style={{ display: 'block' }}>
                      Replaces {fileName(old.filePath)} on every vessel of this company (kept in
                      History)
                    </span>
                  )}
                </span>
                {!p.error && (
                  <>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      title="Preview"
                      aria-label={`Preview ${p.name}`}
                      onClick={() => showFile(p)}
                    >
                      <Eye size={15} />
                    </button>
                    <select
                      aria-label={`Type of ${p.name}`}
                      value={types.some((t) => t.id === p.typeId) ? p.typeId || '' : ''}
                      onChange={(e) =>
                        onChange((x) => ({
                          ...x,
                          papers: x.papers.map((y) =>
                            y.path === p.path ? { ...y, typeId: e.target.value || null } : y
                          )
                        }))
                      }
                      style={{ width: '230px' }}
                    >
                      <option value="">Choose the type...</option>
                      {types.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  title="Leave this file out"
                  aria-label={`Leave out ${p.name}`}
                  onClick={() =>
                    onChange((x) => ({ ...x, papers: x.papers.filter((y) => y.path !== p.path) }))
                  }
                >
                  <X size={15} />
                </button>
              </div>
            )
          })}
        </div>
      )}
      {preview}
    </fieldset>
  )
}
