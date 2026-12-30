import { Fragment, useState } from 'react'
import { ClipboardPaste } from 'lucide-react'
import type { ClassificationSociety } from '../../../shared/types'
import { imoWarning } from '../../../shared/vesselNumbers'
import { parseVesselText, type ParsedField } from '../utils/parseVesselText'
import {
  filterFlags,
  filterTypes,
  flagByText,
  matchSocieties,
  type ParticularsLists,
  type VesselParticulars
} from '../../../shared/vesselParticulars'
import { Combobox, Field, Modal } from './ui'

const PASTE_FIELDS: [ParsedField, string][] = [
  ['name', 'Name'],
  ['imoNumber', 'IMO number'],
  ['registryNumber', 'Registry No.'],
  ['builtYear', 'Built year'],
  ['rebuiltYear', 'Rebuilt year'],
  ['grossTonnage', 'Gross tonnage'],
  ['callSign', 'Call sign'],
  ['flag', 'Flag'],
  ['vesselType', 'Vessel type'],
  ['classification', 'Classification']
]

/** Paste a broker's / owner's text; what is read from it is shown before the form is filled */
function PasteVesselModal({
  text,
  onTextChange,
  lists,
  onClose,
  onFill
}: {
  text: string
  onTextChange: (t: string) => void
  lists: ParticularsLists
  onClose: () => void
  onFill: (found: Partial<VesselParticulars>) => void
}): React.JSX.Element {
  const { values, inList } = parseVesselText(text, lists)
  const found = PASTE_FIELDS.filter(([f]) => values[f])
  return (
    <Modal
      title="Paste vessel details"
      icon={<ClipboardPaste size={18} />}
      onClose={onClose}
      closeOnOverlay={false}
      width={640}
      footer={
        <>
          <button onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button
            onClick={() => onFill(Object.fromEntries(found.map(([f]) => [f, values[f] || ''])))}
            className="btn-primary"
            disabled={found.length === 0}
            title={found.length === 0 ? 'Nothing was found in the text yet' : undefined}
          >
            Fill{' '}
            {found.length > 0
              ? `${found.length} field${found.length === 1 ? '' : 's'}`
              : 'the form'}
          </button>
        </>
      }
    >
      <textarea
        autoFocus
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        rows={9}
        placeholder={
          'Paste the email text here, e.g.\nVessel: MV OCEAN STAR\nIMO: 9123456\nFlag: Togo\nBuilt: 1998\nGT: 2,345\nClass: BV'
        }
        style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: '0.85rem' }}
      />
      <div style={{ marginTop: '12px', fontSize: '0.85rem' }}>
        <div style={{ fontWeight: 600, marginBottom: '6px' }}>Read from the text</div>
        <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '4px 12px' }}>
          {PASTE_FIELDS.map(([f, label]) => (
            <Fragment key={f}>
              <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
              <span>
                {values[f] ? (
                  <>
                    {values[f]}
                    {inList[f] === false && (
                      <span style={{ color: 'var(--text-secondary)', marginLeft: '6px' }}>
                        (not in the list, kept as written)
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: 'var(--text-secondary)' }}>-</span>
                )}
              </span>
            </Fragment>
          ))}
        </div>
        <div style={{ color: 'var(--text-secondary)', marginTop: '8px', fontSize: '0.8rem' }}>
          Only the fields found are filled; the others keep what you typed.
        </div>
      </div>
    </Modal>
  )
}

/** "Paste from email": reads the particulars out of a broker's / owner's text into the form */
export function PasteVesselButton({
  lists,
  onFill
}: {
  lists: ParticularsLists
  onFill: (found: Partial<VesselParticulars>) => void
}): React.JSX.Element {
  const [text, setText] = useState<string | null>(null)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
      <button
        type="button"
        onClick={() => setText('')}
        className="btn-secondary"
        style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
      >
        <ClipboardPaste size={13} /> Paste from email
      </button>
      <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
        Paste the vessel details a broker or owner sent and the fields below fill in
      </span>
      {text !== null && (
        <PasteVesselModal
          text={text}
          onTextChange={setText}
          lists={lists}
          onClose={() => setText(null)}
          onFill={(found) => {
            setText(null)
            onFill(found)
          }}
        />
      )}
    </div>
  )
}

// Classification society picker: finds a society by its name or abbreviation ("BV", "RINA");
// an abbreviation typed in full becomes the society's name when the field is left
function ClassSocietyInput({
  value,
  onChange,
  societies,
  listOnly
}: {
  value: string
  onChange: (v: string) => void
  societies: ClassificationSociety[]
  listOnly?: boolean
}): React.JSX.Element {
  return (
    <Combobox
      aria-label="Classification society"
      value={value}
      onInputChange={onChange}
      options={societies}
      filter={(list, typed) => matchSocieties(typed, list)}
      maxResults={10}
      getKey={(c) => c.id}
      getLabel={(c) => c.name}
      renderOption={(c) => (
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
          <span>{c.name}</span>
          {c.abbreviation && (
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              {c.abbreviation}
            </span>
          )}
        </span>
      )}
      onSelect={(c) => onChange(c.name)}
      // A typed abbreviation (e.g. BV) becomes the society's name
      onBlur={(text) => {
        const t = text.trim().toLowerCase()
        const exact = societies.find((c) => c.abbreviation && c.abbreviation.toLowerCase() === t)
        if (exact) onChange(exact.name)
      }}
      emptyText={`No society matches${listOnly ? '' : ': the text is kept as typed'}`}
      placeholder="Name or abbreviation (e.g. BV)"
    />
  )
}

const TEXT_FIELDS: [keyof VesselParticulars, string, 'text' | 'number', boolean][] = [
  ['name', 'Name', 'text', true],
  ['imoNumber', 'IMO number', 'text', false],
  ['registryNumber', 'Registry No.', 'text', true],
  ['builtYear', 'Built year', 'number', false],
  ['rebuiltYear', 'Rebuilt year', 'number', false],
  ['grossTonnage', 'Gross tonnage', 'number', false],
  ['callSign', 'Call sign', 'text', true]
]

/**
 * The particulars of a vessel, inside a .form-grid: the same fields on a quotation (typed vessel)
 * and on the Vessels page (new record). `hints` replaces the hint under a field.
 */
export function VesselParticularsFields({
  value,
  onChange,
  lists,
  hints = {},
  listOnly,
  only
}: {
  value: VesselParticulars
  onChange: (patch: Partial<VesselParticulars>) => void
  lists: ParticularsLists
  hints?: Partial<Record<keyof VesselParticulars, string>>
  /** Type and class have to be in the lists (a vessel record); else a typed text is kept */
  listOnly?: boolean
  /** Only these fields */
  only?: (keyof VesselParticulars)[]
}): React.JSX.Element {
  const shown = (f: keyof VesselParticulars): boolean => !only || only.includes(f)
  return (
    <>
      {TEXT_FIELDS.filter(([field]) => shown(field)).map(([field, label, type, upper]) => (
        <Field
          key={field}
          label={label}
          required={field === 'name'}
          hint={hints[field] || (field === 'imoNumber' && imoWarning(value.imoNumber)) || undefined}
        >
          <input
            type={type}
            step={field === 'grossTonnage' ? 'any' : undefined}
            aria-label={label}
            value={value[field]}
            onChange={(e) =>
              onChange({ [field]: upper ? e.target.value.toUpperCase() : e.target.value })
            }
            style={upper ? { textTransform: 'uppercase' } : undefined}
          />
        </Field>
      ))}
      {shown('flag') && (
        <Field label="Flag" hint={hints.flag}>
          <Combobox
            aria-label="Flag"
            value={value.flag}
            onInputChange={(t) => onChange({ flag: t })}
            options={lists.flags}
            filter={filterFlags}
            getKey={(f) => f.id}
            getLabel={(f) => f.name}
            getDetail={(f) => (f.iso3Code ? `(${f.iso3Code})` : null)}
            onSelect={(f) => onChange({ flag: f.name })}
            // A typed name or code that is a flag becomes that flag's name
            onBlur={(text) => {
              const hit = flagByText(lists.flags, text)
              if (hit && hit.name !== text) onChange({ flag: hit.name })
            }}
            placeholder="Search flag states..."
            emptyText="No flag matches. Check the spelling or type the 3-letter code."
          />
        </Field>
      )}
      {shown('vesselType') && (
        <Field label="Vessel type" hint={hints.vesselType}>
          <Combobox
            aria-label="Vessel type"
            value={value.vesselType}
            onInputChange={(t) => onChange({ vesselType: t })}
            options={lists.types}
            filter={filterTypes}
            getDetail={(t) => t.description || null}
            maxResults={10}
            getKey={(t) => t.id}
            getLabel={(t) => t.name || ''}
            onSelect={(t) => onChange({ vesselType: t.name })}
            autoHighlight={false}
            emptyText={`No type matches${listOnly ? '' : ': the text is kept as typed'}`}
            placeholder="Search vessel types..."
          />
        </Field>
      )}
      {shown('classification') && (
        <Field label="Classification" hint={hints.classification}>
          <ClassSocietyInput
            value={value.classification}
            onChange={(v) => onChange({ classification: v })}
            societies={lists.societies}
            listOnly={listOnly}
          />
        </Field>
      )}
    </>
  )
}
