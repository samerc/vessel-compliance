import { useEffect, useState } from 'react'
import { Loader2, Plus, Ship, X } from 'lucide-react'
import type { Fleet, SanctionsMatch, Vessel } from '../../../shared/types'
import { particularsProblem } from '../../../shared/vesselNumbers'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { asArray, ok } from '../utils/ipc'
import {
  EMPTY_VESSEL_PARTICULARS,
  filterFlags,
  filterTypes,
  matchSocieties,
  resolveParticulars,
  type ParticularsLists
} from '../utils/vesselParticulars'
import { PasteVesselButton, VesselParticularsFields } from './VesselParticulars'
import { Combobox, Field } from './ui'

/** New vessel in one step: all its particulars (typed or pasted from an email) and its fleet */
export default function AddVesselForm({
  fleets,
  onFleetCreated,
  onClose,
  onAdded
}: {
  fleets: Fleet[]
  onFleetCreated: (f: Fleet) => void
  onClose: () => void
  /** The saved vessel, with the possible sanctions matches of its name */
  onAdded: (vessel: Vessel, matches: SanctionsMatch[]) => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [data, setData] = useState(EMPTY_VESSEL_PARTICULARS)
  const [fleetText, setFleetText] = useState('')
  const [saving, setSaving] = useState(false)
  const [lists, setLists] = useState<ParticularsLists>({ flags: [], types: [], societies: [] })

  useEffect(() => {
    let alive = true
    void Promise.all([
      window.api.getFlagStates(),
      window.api.getVesselTypes(),
      window.api.getClassificationSocieties()
    ]).then(([flags, types, societies]) => {
      if (alive)
        setLists({ flags: asArray(flags), types: asArray(types), societies: asArray(societies) })
    })
    return () => {
      alive = false
    }
  }, [])

  const fleetOf = (text: string): Fleet | undefined =>
    fleets.find((f) => f.name.trim().toLowerCase() === text.trim().toLowerCase())

  const createFleet = async (name: string): Promise<void> => {
    try {
      const f = ok(await window.api.addFleet({ name: name.trim() }))
      onFleetCreated(f)
      setFleetText(f.name)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to create the fleet')
    }
  }

  // A text (mostly a pasted one) that nothing in the list matches
  const notInList = 'Not in the list: pick another one or clear it'
  const hints = {
    registryNumber:
      !data.imoNumber.trim() && !data.registryNumber.trim()
        ? 'Fill in the IMO number or, for a vessel without one, its registry number'
        : undefined,
    flag:
      lists.flags.length > 0 && data.flag.trim() && filterFlags(lists.flags, data.flag).length === 0
        ? notInList
        : undefined,
    vesselType:
      lists.types.length > 0 &&
      data.vesselType.trim() &&
      filterTypes(lists.types, data.vesselType).length === 0
        ? notInList
        : undefined,
    classification:
      lists.societies.length > 0 &&
      data.classification.trim() &&
      matchSocieties(data.classification, lists.societies).length === 0 &&
      resolveParticulars(data, lists).unmatched.classification
        ? notInList
        : undefined
  }

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (saving) return
    const { unmatched, ...links } = resolveParticulars(data, lists)
    const fleet = fleetOf(fleetText)
    const problem = !data.name.trim()
      ? 'Enter the vessel name'
      : !data.imoNumber.trim() && !data.registryNumber.trim()
        ? 'Enter the IMO number or, for a vessel without one, its registry number'
        : particularsProblem({
            built: data.builtYear,
            rebuilt: data.rebuiltYear,
            grossTonnage: data.grossTonnage
          }) ||
          (unmatched.flag && `The flag "${unmatched.flag}" is not in the list`) ||
          (unmatched.vesselType &&
            `The vessel type "${unmatched.vesselType}" is not in the list`) ||
          (unmatched.classification &&
            `The class "${unmatched.classification}" is not in the list`) ||
          (fleetText.trim() && !fleet && `The fleet "${fleetText.trim()}" is not in the list`)
    if (problem) {
      showError(problem)
      return
    }

    setSaving(true)
    try {
      const name = data.name.trim()
      const scan = await OfacService.checkNewRecord(name)
      if (scan.warning) showError(scan.warning)
      const result = await window.api.addVessel({
        name,
        imoNumber: data.imoNumber.trim(),
        registryNumber: data.registryNumber.trim() || undefined,
        fleetId: fleet?.id,
        builtYear: data.builtYear ? parseInt(data.builtYear) : undefined,
        rebuiltYear: data.rebuiltYear ? parseInt(data.rebuiltYear) : undefined,
        grossTonnage: data.grossTonnage ? parseFloat(data.grossTonnage) : undefined,
        callSign: data.callSign.trim() || undefined,
        ...links,
        ...scan.fields,
        isActive: true
      })
      if (!result.success || !result.data) {
        showError(result.message || 'Failed to add the vessel')
        return
      }
      showSuccess(`Vessel "${result.data.name}" added`)
      onAdded(result.data, scan.result?.matchFound ? scan.result.matches : [])
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add the vessel')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className="glass-card fade-in"
      style={{ padding: '24px', marginBottom: '32px', border: '1px solid var(--accent-border)' }}
    >
      <h3 style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Ship size={20} /> New vessel
      </h3>
      <PasteVesselButton
        lists={lists}
        onFill={(found) => {
          setData((p) => ({ ...p, ...found }))
          const n = Object.keys(found).length
          showSuccess(`${n} field${n === 1 ? '' : 's'} filled: check them, then Add vessel`)
        }}
      />
      <form onSubmit={save} noValidate>
        <div className="form-grid">
          <VesselParticularsFields
            value={data}
            onChange={(patch) => setData((p) => ({ ...p, ...patch }))}
            lists={lists}
            hints={hints}
            listOnly
          />
          <Field label="Fleet">
            <Combobox
              aria-label="Fleet"
              value={fleetText}
              onInputChange={setFleetText}
              options={fleets}
              getKey={(f) => f.id}
              getLabel={(f) => f.name}
              onSelect={(f) => setFleetText(f.name)}
              placeholder="Standalone"
              emptyText="No fleet matches"
              footer={(query, close) =>
                query.trim() && !fleetOf(query) ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ width: '100%', fontSize: '0.8rem' }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      close()
                      void createFleet(query)
                    }}
                  >
                    <Plus size={12} /> Create fleet &quot;{query.trim()}&quot;
                  </button>
                ) : null
              }
            />
          </Field>
        </div>
        <div className="form-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            <X size={16} /> Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving && <Loader2 size={16} className="spinner" />}
            {saving ? 'Adding...' : 'Add vessel'}
          </button>
        </div>
      </form>
    </section>
  )
}
