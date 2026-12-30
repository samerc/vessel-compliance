import { useEffect, useState } from 'react'
import { Loader2, Plus, Ship, X } from 'lucide-react'
import type { Fleet, SanctionsMatch, Vessel } from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { ok } from '../utils/ipc'
import {
  EMPTY_VESSEL_PARTICULARS,
  filterFlags,
  filterTypes,
  matchSocieties,
  resolveParticulars,
  newVesselProblem,
  fleetByName,
  type ParticularsLists,
  type VesselParticulars
} from '../../../shared/vesselParticulars'
import { PasteVesselButton, VesselParticularsFields } from './VesselParticulars'
import { Combobox, Field } from './ui'
import AssuredCards from './AssuredCards'
import { loadParticularsLists } from '../utils/scanVessel'
import { useAuth } from '../contexts/AuthContext'
import { forgetWork, keepWork, keptKey, readKept } from '../utils/keptWork'
import KeptNote from './KeptNote'
import { askVesselFolder } from '../utils/vesselFolder'
import {
  assuredsProblem,
  loadAssuredLists,
  newAssuredDraft,
  saveAssureds,
  type AssuredDraft,
  type AssuredLists,
  draftStarted,
  reopenDraft
} from '../utils/assuredDraft'

interface KeptVessel {
  data: VesselParticulars
  fleetText: string
  assureds: AssuredDraft[]
}

/** New vessel in one step: its particulars (typed or pasted from an email), fleet and assureds */
export default function AddVesselForm({
  fleets,
  onFleetCreated,
  onClose,
  onAdded,
  initial
}: {
  fleets: Fleet[]
  onFleetCreated: (f: Fleet) => void
  onClose: () => void
  /** The saved vessel, with the possible sanctions matches of its name */
  onAdded: (vessel: Vessel, matches: SanctionsMatch[]) => void
  /** Read from a scan: the form is filled with it and stands in a window of its own */
  initial?: {
    data: Partial<VesselParticulars>
    assureds: AssuredDraft[]
    assuredLists: AssuredLists
  }
}): React.JSX.Element {
  const { showError, showSuccess, showToast } = useToast()
  const { hasPermission, user } = useAuth()
  // Closed before it was saved: it comes back (one read from a scan is read again)
  const workKey = keptKey('vessel', user?.id, 'new')
  const [kept, setKept] = useState(() => (initial ? null : readKept<KeptVessel>(workKey)))
  const [assureds, setAssureds] = useState<AssuredDraft[]>(initial?.assureds || [])
  const [assuredLists, setAssuredLists] = useState<AssuredLists | null>(
    initial?.assuredLists || null
  )
  // The vessel is saved, but not all its assureds: only those are saved again
  const [added, setAdded] = useState<{
    vessel: Vessel
    matches: SanctionsMatch[]
    folder: string | null
  } | null>(null)
  const [data, setData] = useState({
    ...EMPTY_VESSEL_PARTICULARS,
    ...(initial?.data || kept?.value.data)
  })
  const [fleetText, setFleetText] = useState(kept?.value.fleetText || '')
  const [saving, setSaving] = useState(false)
  const [lists, setLists] = useState<ParticularsLists>({ flags: [], types: [], societies: [] })

  useEffect(() => {
    let alive = true
    void loadParticularsLists().then((l) => {
      if (alive) setLists(l)
    })
    return () => {
      alive = false
    }
  }, [])

  // Its assureds need the lists of companies first
  const toReopen = kept?.value.assureds
  const [reopened, setReopened] = useState(!toReopen?.length)
  useEffect(() => {
    if (reopened || !toReopen) return
    let alive = true
    void loadAssuredLists()
      .then((l) => {
        if (!alive) return
        setAssuredLists(l)
        setAssureds((list) => [...toReopen.map((d) => reopenDraft(d, l)), ...list])
        setReopened(true)
      })
      .catch(() => alive && showError('The assureds you entered could not be loaded: try again'))
    return () => {
      alive = false
    }
  }, [reopened, toReopen, showError])
  useEffect(() => {
    if (initial || added || !reopened) return
    if (fleetText.trim() || assureds.some(draftStarted) || Object.values(data).some(Boolean))
      keepWork<KeptVessel>(workKey, { data, fleetText, assureds })
  }, [initial, added, reopened, data, fleetText, assureds, workKey])
  const startAgain = (): void => {
    forgetWork(workKey)
    setKept(null)
    setReopened(true)
    setData({ ...EMPTY_VESSEL_PARTICULARS })
    setFleetText('')
    setAssureds([])
  }

  const fleetOf = (text: string): Fleet | undefined => fleetByName(fleets, text)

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

  // The assureds of a saved vessel; the form stays open on those that failed
  const saveRest = async (done: NonNullable<typeof added>): Promise<void> => {
    setSaving(true)
    setAdded(done)
    try {
      if (assuredLists && assureds.length > 0) {
        const papers = assureds.some((d) => d.papers.some((p) => !p.error))
        const folder = done.folder || (papers ? await askVesselFolder(done.vessel) : null)
        if (papers && !folder) return
        setAdded({ ...done, folder })
        const saved = await saveAssureds(assureds, done.vessel.id, folder, assuredLists, (w) =>
          showToast(w, 'warning')
        )
        const failed = saved.filter((d) => d.error)
        if (failed.length > 0) {
          // Saved ones stay in the list: another one may take its company from them
          setAssureds(saved)
          showError(failed[0].error as string)
          return
        }
        showSuccess(`${saved.length} assured${saved.length === 1 ? '' : 's'} added`)
      }
      onAdded(done.vessel, done.matches)
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The assureds were not added')
    } finally {
      setSaving(false)
    }
  }

  const addAssured = async (): Promise<void> => {
    try {
      if (!assuredLists) setAssuredLists(await loadAssuredLists())
      setAssureds((list) => [...list, newAssuredDraft()])
    } catch (err) {
      showError((err instanceof Error && err.message) || 'The companies could not be loaded')
    }
  }

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (saving) return
    const rights = {
      createCompany: hasPermission('entities:create'),
      addRole: hasPermission('admin:settings')
    }
    const assuredIssue = assuredsProblem(assureds, assuredLists, rights)
    if (added) {
      if (assuredIssue) showError(assuredIssue)
      else await saveRest(added)
      return
    }
    const resolved = resolveParticulars(data, lists)
    const links = {
      flagStateId: resolved.flagStateId,
      vesselTypeId: resolved.vesselTypeId,
      classificationSocietyIds: resolved.classificationSocietyIds
    }
    const fleet = fleetOf(fleetText)
    const problem = newVesselProblem(data, lists, fleetText, fleets)?.message
    if (problem || assuredIssue) {
      showError(problem || assuredIssue || '')
      return
    }

    setSaving(true)
    try {
      const name = data.name.trim()
      let folder: string | null = null
      if (assureds.some((d) => d.papers.some((p) => !p.error))) {
        folder = await askVesselFolder({
          name,
          entityIds: assureds.flatMap((d) => (d.entityId ? [d.entityId] : [])),
          fleetId: fleet?.id
        })
        if (!folder) return
      }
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
      if (!initial) forgetWork(workKey)
      setKept(null)
      showSuccess(`Vessel "${result.data.name}" added`)
      await saveRest({
        vessel: result.data,
        matches: scan.result?.matchFound ? scan.result.matches : [],
        folder
      })
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to add the vessel')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className={initial ? undefined : 'glass-card fade-in'}
      style={
        initial
          ? undefined
          : { padding: '24px', marginBottom: '32px', border: '1px solid var(--accent-border)' }
      }
    >
      {!initial && (
        <>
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
        </>
      )}
      {kept && <KeptNote at={kept.at} onAgain={startAgain} />}
      <form onSubmit={save} noValidate>
        <fieldset disabled={!!added || saving} className="plain-fieldset">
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
        </fieldset>
        {assuredLists && (
          <AssuredCards
            assureds={assureds}
            lists={assuredLists}
            saving={saving}
            hideSaved={!!added}
            onChange={setAssureds}
          />
        )}
        {hasPermission('assureds:manage') && !added && (
          <button
            type="button"
            className="btn-secondary"
            style={{ marginTop: '16px' }}
            disabled={saving}
            onClick={() => void addAssured()}
          >
            <Plus size={14} /> {assureds.length > 0 ? 'Add another assured' : 'Add an assured'}
          </button>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => (added ? onAdded(added.vessel, added.matches) : onClose())}
          >
            <X size={16} />{' '}
            {added ? (initial ? 'Go on without them' : 'Go to the vessel') : 'Cancel'}
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving && <Loader2 size={16} className="spinner" />}
            {saving ? 'Adding...' : added ? 'Save the assureds again' : 'Add vessel'}
          </button>
        </div>
      </form>
    </section>
  )
}
