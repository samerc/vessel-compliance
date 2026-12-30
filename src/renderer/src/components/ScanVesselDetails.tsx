import { useState } from 'react'
import { Eye, Loader2, Ship } from 'lucide-react'
import {
  EMPTY_VESSEL_PARTICULARS,
  newVesselProblem,
  resolveParticulars,
  type VesselParticulars
} from '../../../shared/vesselParticulars'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import {
  assuredsProblem,
  saveAssureds,
  type AssuredDraft,
  type AssuredLists
} from '../utils/assuredDraft'
import { ok } from '../utils/ipc'
import type { VesselRecord } from '../utils/scanVessel'
import { askVesselFolder } from '../utils/vesselFolder'
import AssuredCards from './AssuredCards'
import { VesselParticularsFields } from './VesselParticulars'
import ScanUnclear from './ScanUnclear'
import { Modal } from './ui'

/**
 * Details a vessel's record lacks and the open scan holds: to check, correct and add. The assureds
 * come before the policies, which take a copy of them.
 */
export default function ScanVesselDetails({
  record,
  fill,
  assureds: found,
  assuredLists,
  unclear,
  onSeePage,
  onSaved,
  onClose
}: {
  record: VesselRecord
  fill: Partial<VesselParticulars>
  assureds: AssuredDraft[]
  assuredLists: AssuredLists | null
  /** Of the assureds: printed, but not read clearly */
  unclear: string[]
  onSeePage: () => void
  /** Something was saved (also when an assured is still to do) */
  onSaved: () => void
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess, showToast } = useToast()
  const { hasPermission } = useAuth()
  const { vessel, lists } = record
  const only = Object.keys(fill) as (keyof VesselParticulars)[]
  const [data, setData] = useState<VesselParticulars>({ ...EMPTY_VESSEL_PARTICULARS, ...fill })
  const [assureds, setAssureds] = useState(found)
  /** The particulars are saved, an assured is not */
  const [added, setAdded] = useState(false)
  const [saving, setSaving] = useState(false)

  const save = async (): Promise<void> => {
    const problem =
      // Only the fields shown count: the vessel has its name, and perhaps no number
      newVesselProblem({ ...data, name: 'x', registryNumber: 'x' }, lists, '', [])?.message ||
      assuredsProblem(assureds, assuredLists, {
        createCompany: hasPermission('entities:create'),
        addRole: hasPermission('admin:settings')
      })
    if (problem) {
      showError(problem)
      return
    }
    setSaving(true)
    try {
      if (!added) {
        const links = resolveParticulars(data, lists)
        const societies = lists.societies
          .filter((s) => links.classificationSocietyIds.includes(s.id))
          .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
        const updates = Object.fromEntries(
          Object.entries({
            imoNumber: data.imoNumber.trim(),
            registryNumber: data.registryNumber.trim(),
            builtYear: Number(data.builtYear),
            rebuiltYear: Number(data.rebuiltYear),
            grossTonnage: Number(data.grossTonnage),
            callSign: data.callSign.trim(),
            flagStateId: links.flagStateId,
            vesselTypeId: links.vesselTypeId,
            classificationSociety: societies.map((s) => s.abbreviation || s.name).join(' / ')
          }).filter(([, v]) => v)
        )
        if (Object.keys(updates).length) {
          ok(await window.api.updateVessel(vessel.id, updates))
          // Shown only when the vessel has no class: nothing is replaced
          if (societies.length)
            await window.api.setVesselClassifications(
              vessel.id,
              societies.map((s) => s.id)
            )
          setAdded(true)
          onSaved()
        }
      }
      if (assuredLists && assureds.length) {
        const papers = assureds.some((d) => d.papers.some((p) => !p.error))
        const folder = papers ? await askVesselFolder(vessel) : null
        if (papers && !folder) return
        const saved = await saveAssureds(assureds, vessel.id, folder, assuredLists, (w) =>
          showToast(w, 'warning')
        )
        setAssureds(saved)
        setAdded(true)
        onSaved()
        const failed = saved.find((d) => d.error)
        if (failed) {
          showError(failed.error as string)
          return
        }
      }
      showSuccess(`${vessel.name} updated`)
      onClose()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The details were not saved')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`Details missing on ${vessel.name}`}
      icon={<Ship size={18} />}
      onClose={() => !saving && onClose()}
      closeOnOverlay={false}
      width={820}
      footer={
        <>
          <button
            className="btn-ghost"
            style={{ marginRight: 'auto' }}
            onClick={onSeePage}
            disabled={saving}
          >
            <Eye size={16} /> See the page
          </button>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>
            {added ? 'Go on without them' : 'Not now'}
          </button>
          <button
            className="btn-primary"
            onClick={() => void save()}
            disabled={saving || (!only.length && !assureds.length)}
            title={
              !only.length && !assureds.length
                ? 'Tick at least one detail or company first'
                : undefined
            }
          >
            {saving && <Loader2 size={16} className="spin" />}{' '}
            {added ? 'Save the assureds again' : 'Add to the vessel'}
          </button>
        </>
      }
    >
      <p className="muted" style={{ margin: '0 0 14px' }}>
        The vessel has none of these in the app, and the scan shows them. Check them before you add
        them.
      </p>
      <ScanUnclear notes={unclear} />
      {!added && only.length > 0 && (
        <fieldset disabled={saving} className="plain-fieldset">
          <div className="form-grid">
            <VesselParticularsFields
              value={data}
              onChange={(patch) => setData((p) => ({ ...p, ...patch }))}
              lists={lists}
              only={only}
              listOnly
            />
          </div>
        </fieldset>
      )}
      {assuredLists && (
        <AssuredCards
          assureds={assureds}
          lists={assuredLists}
          saving={saving}
          hideSaved={added}
          onChange={setAssureds}
        />
      )}
    </Modal>
  )
}
