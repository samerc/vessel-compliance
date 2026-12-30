import { useState } from 'react'
import { Eye, Loader2, Ship, TriangleAlert } from 'lucide-react'
import type { VesselAssured, VesselDynamicPolicy } from '../../../shared/types'
import { sameAssured } from '../../../shared/scanEndorsement'
import {
  EMPTY_VESSEL_PARTICULARS,
  newVesselProblem,
  resolveParticulars,
  type VesselParticulars
} from '../../../shared/vesselParticulars'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { assuredsProblem, saveAssureds } from '../utils/assuredDraft'
import { formatDate } from '../utils/dateUtils'
import {
  choiceFor,
  endDateProblem,
  policyAssuredsAfter,
  type CompanyRow,
  type EndorsementPlan
} from '../utils/endorsementChanges'
import { ok } from '../utils/ipc'
import { recheckUpdate } from '../utils/sanctionsDecision'
import { askVesselFolder } from '../utils/vesselFolder'
import AssuredCards from './AssuredCards'
import ScanUnclear from './ScanUnclear'
import { VesselParticularsFields } from './VesselParticulars'
import { DateInput, Field, Modal } from './ui'

/**
 * What signed endorsements just filed change of their vessel: flag, name, class... and its
 * companies, each to check and correct before it is written.
 */
export default function EndorsementChanges({
  plan,
  onSeePage,
  onSaved,
  onClose
}: {
  plan: EndorsementPlan
  /** Its page in the scan */
  onSeePage?: () => void
  /** Something was saved (also when a company is still to do) */
  onSaved: () => void
  /** `done` = everything is saved */
  onClose: (done: boolean) => void
}): React.JSX.Element {
  const { showError, showSuccess, showToast } = useToast()
  const { hasPermission } = useAuth()
  const { record, lists } = plan
  const { vessel, now } = record
  const only = Object.keys(plan.fill) as (keyof VesselParticulars)[]
  const [data, setData] = useState<VesselParticulars>({ ...EMPTY_VESSEL_PARTICULARS, ...plan.fill })
  const [ends, setEnds] = useState<CompanyRow[]>(plan.ends)
  const [toPolicies, setToPolicies] = useState<CompanyRow[]>(plan.toPolicies)
  const [drafts, setDrafts] = useState(plan.drafts)
  const [date, setDate] = useState(plan.date)
  /** The particulars are saved, the companies not all */
  const [particularsDone, setParticularsDone] = useState(false)
  const [companiesBegun, setCompaniesBegun] = useState(false)
  const [saving, setSaving] = useState(false)

  const renamed = !!data.name.trim() && only.includes('name')
  const companiesChange = ends.length > 0 || drafts.length > 0 || toPolicies.length > 0
  const nothing = !only.some((k) => data[k].trim()) && !companiesChange

  const saveParticulars = async (): Promise<void> => {
    const links = resolveParticulars(data, record.lists)
    const societies = record.lists.societies
      .filter((s) => links.classificationSocietyIds.includes(s.id))
      .sort((a, b) => (b.isIacs ? 1 : 0) - (a.isIacs ? 1 : 0))
    const name = data.name.trim().toUpperCase()
    const updates = Object.fromEntries(
      Object.entries({
        name,
        builtYear: Number(data.builtYear),
        grossTonnage: Number(data.grossTonnage),
        callSign: data.callSign.trim(),
        flagStateId: links.flagStateId,
        classificationSociety: societies.map((s) => s.abbreviation || s.name).join(' / ')
      }).filter(([, v]) => v)
    )
    if (!Object.keys(updates).length) return
    ok(
      await window.api.updateVessel(vessel.id, updates, name ? { kind: 'rename', date } : undefined)
    )
    if (societies.length)
      await window.api.setVesselClassifications(
        vessel.id,
        societies.map((s) => s.id)
      )
    if (name) {
      // The new name has not been checked against the sanctions lists yet
      const check = await OfacService.checkNewRecord(name)
      if (check.warning) showToast(check.warning, 'warning')
      if (check.result) {
        await window.api.updateVessel(vessel.id, recheckUpdate(vessel.ofacStatus, check.result))
        if (check.result.matchFound)
          showToast(`Possible sanctions match for ${name}: check the vessel`, 'warning')
      }
    }
  }

  /** The old ones end on the vessel, the new ones start, then the endorsed policies follow */
  const saveCompanies = async (policies: VesselDynamicPolicy[]): Promise<string> => {
    if (!lists) return ''
    const papers = drafts.some((d) => d.papers.some((p) => !p.error))
    const folder = papers ? await askVesselFolder(vessel) : null
    if (papers && !folder) return 'Choose the folder for the papers, or take them out'
    const links = ok(await window.api.getVesselAssureds(vessel.id)) as VesselAssured[]
    for (const a of links)
      if (ends.some((e) => sameAssured(e, { name: a.entityName || '', role: a.role })))
        await window.api.removeVesselAssuredWithHistory(a.id, {
          endDate: date,
          replacementEntityId: null,
          policyIds: []
        })
    setCompaniesBegun(true)
    const saved = await saveAssureds(
      drafts,
      vessel.id,
      folder,
      lists,
      (w) => showToast(w, 'warning'),
      date
    )
    setDrafts(saved)
    const starts = [
      ...toPolicies.map((row) => ({ row, printed: row })),
      ...saved
        .filter((d) => d.saved.linkId)
        .map((d) => ({
          row: {
            entityId: d.saved.entityId || null,
            name: d.name.trim(),
            role: d.role.trim()
          },
          printed: plan.starts[plan.drafts.findIndex((x) => x.key === d.key)]
        }))
    ]
    for (const p of policies) {
      const own = choiceFor(plan, p.id, ends, starts)
      const rows = policyAssuredsAfter(p, date, own.ends, own.starts)
      if (rows) await window.api.setVesselPolicyAssureds(p.id, rows)
    }
    return saved.find((d) => d.error)?.error || ''
  }

  const save = async (): Promise<void> => {
    const problem =
      (!particularsDone &&
        // Only the fields shown count: the vessel has its name, and perhaps no number
        newVesselProblem({ ...data, name: 'x', registryNumber: 'x' }, record.lists, '', [])
          ?.message) ||
      assuredsProblem(drafts, lists, {
        createCompany: hasPermission('entities:create'),
        addRole: hasPermission('admin:settings')
      }) ||
      ((renamed || companiesChange) && !date ? 'Enter the effective date' : '')
    if (problem) {
      showError(problem)
      return
    }
    setSaving(true)
    try {
      const policies = (
        ok(await window.api.getVesselDynamicPolicies(vessel.id)) as VesselDynamicPolicy[]
      ).filter((p) => plan.byPolicy[p.id])
      const early = companiesChange
        ? endDateProblem(
            date,
            policies.map((policy) => ({
              policy,
              ends: choiceFor(plan, policy.id, ends, []).ends
            }))
          )
        : ''
      if (early) {
        showError(early)
        return
      }
      if (!particularsDone) {
        await saveParticulars()
        setParticularsDone(true)
        onSaved()
      }
      if (companiesChange) {
        const failed = await saveCompanies(policies)
        onSaved()
        if (failed) {
          showError(failed)
          return
        }
      }
      showSuccess(`${renamed ? data.name.trim() : vessel.name} updated`)
      onClose(true)
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The changes were not saved')
    } finally {
      setSaving(false)
    }
  }

  const tick = (
    list: CompanyRow[],
    set: (l: CompanyRow[]) => void,
    row: CompanyRow,
    label: React.ReactNode
  ): React.JSX.Element => (
    <label key={`${row.name}|${row.role}`}>
      <input
        type="checkbox"
        checked={list.includes(row)}
        disabled={saving || companiesBegun}
        onChange={(e) => set(e.target.checked ? [...list, row] : list.filter((x) => x !== row))}
      />
      <span>{label}</span>
    </label>
  )
  const numbers = plan.policyNumbers.join(', ')

  return (
    <Modal
      title={`Changes for ${vessel.name}`}
      icon={<Ship size={18} />}
      onClose={() => !saving && onClose(false)}
      closeOnOverlay={false}
      width={820}
      footer={
        <>
          {onSeePage && (
            <button
              className="btn-ghost"
              style={{ marginRight: 'auto' }}
              onClick={onSeePage}
              disabled={saving}
            >
              <Eye size={16} /> See the page
            </button>
          )}
          <button className="btn-secondary" onClick={() => onClose(false)} disabled={saving}>
            {particularsDone ? 'Close' : 'Not now'}
          </button>
          <button
            className="btn-primary"
            onClick={() => void save()}
            disabled={saving || (nothing && !particularsDone)}
            title={nothing && !particularsDone ? 'Tick at least one change first' : undefined}
          >
            {saving && <Loader2 size={16} className="spin" />}{' '}
            {particularsDone ? 'Save the companies again' : 'Update the vessel'}
          </button>
        </>
      }
    >
      <p className="muted" style={{ margin: '0 0 14px' }}>
        {plan.endorsements
          .map((e) => `Endorsement No. ${e.number} ${e.subject} of ${e.policyNumber}`)
          .join(', ')}
        . Check what it changes before you save
        {only.length > 0 && '; empty a field to leave it as it is'}.
      </p>
      {plan.caution && (
        <p className="scan-warning" role="alert" style={{ marginBottom: 14 }}>
          <TriangleAlert size={16} /> {plan.caution}
        </p>
      )}
      <ScanUnclear notes={plan.unclear} />
      <fieldset disabled={saving} className="plain-fieldset">
        {!particularsDone && only.length > 0 && (
          <div className="form-grid">
            <VesselParticularsFields
              value={data}
              onChange={(patch) => setData((p) => ({ ...p, ...patch }))}
              lists={record.lists}
              hints={Object.fromEntries(only.map((k) => [k, `Now: ${now[k] || 'empty'}`]))}
              only={only}
              listOnly
            />
          </div>
        )}
        {(renamed || plan.companies) && (
          <div className="form-grid">
            <Field label="Effective date" required>
              <DateInput
                aria-label="Effective date"
                value={date}
                disabled={saving || companiesBegun}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
          </div>
        )}
        {plan.companies && (
          <>
            {plan.current.length > 0 && (
              <div className="end-companies">
                <b>Tick the companies that end</b>
                {plan.current.map((r) =>
                  tick(
                    ends,
                    setEnds,
                    r,
                    <>
                      {r.name} <span className="muted">({r.role})</span>
                    </>
                  )
                )}
              </div>
            )}
            {plan.toPolicies.length > 0 && (
              <div className="end-companies">
                <b>On the vessel already, added to {numbers}</b>
                {plan.toPolicies.map((r) =>
                  tick(
                    toPolicies,
                    setToPolicies,
                    r,
                    <>
                      {r.name} <span className="muted">({r.role})</span>
                    </>
                  )
                )}
              </div>
            )}
            {drafts.length > 0 && <b>New on the vessel</b>}
            {lists && (
              <AssuredCards
                assureds={drafts}
                lists={lists}
                saving={saving}
                hideSaved={companiesBegun}
                onChange={setDrafts}
              />
            )}
            <p className="muted" style={{ margin: '10px 0 0' }}>
              {numbers
                ? `The assureds of ${numbers} change with the vessel${date && `, from ${formatDate(date)}`}. Its other policies are not changed.`
                : 'The endorsed policy has no assureds recorded: only the vessel changes.'}
            </p>
          </>
        )}
      </fieldset>
    </Modal>
  )
}
