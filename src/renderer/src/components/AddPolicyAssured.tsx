import { useEffect, useState } from 'react'
import { Loader2, Plus, UserPlus } from 'lucide-react'
import type { PolicyDocAddress, PolicyDocument, VesselAssured } from '../../../shared/types'
import { addressForRole, sameRole } from '../../../shared/assuredAddress'
import { useAuth } from '../contexts/AuthContext'
import { forgetWork, keepWork, keptKey, readKept } from '../utils/keptWork'
import KeptNote from './KeptNote'
import { useToast } from '../contexts/ToastContext'
import {
  assuredProblem,
  loadAssuredLists,
  newAssuredDraft,
  saveAssured,
  type AssuredDraft,
  type AssuredLists,
  draftStarted,
  reopenDraft
} from '../utils/assuredDraft'
import { asArray, ok } from '../utils/ipc'
import { isCareOfRole } from '../utils/policyAssureds'
import AssuredFields from './AssuredFields'
import { askVesselFolder } from '../utils/vesselFolder'
import { Modal, Spinner } from './ui'

const messageOf = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

/** Adds an assured to an unsigned policy: one of the vessel, or a new one that also goes on the
 *  vessel and in the Directory (with its sanctions check) */
export default function AddPolicyAssured({
  policy,
  addresses,
  onAdded,
  onClose
}: {
  policy: PolicyDocument
  addresses: PolicyDocAddress[]
  onAdded: (name: string) => void
  onClose: () => void
}): React.JSX.Element {
  const { hasPermission, user } = useAuth()
  const { showError, showToast } = useToast()
  const [lists, setLists] = useState<AssuredLists | null>(null)
  const [vesselAssureds, setVesselAssureds] = useState<VesselAssured[]>([])
  const [draft, setDraft] = useState<AssuredDraft>(newAssuredDraft)
  const [onVessel, setOnVessel] = useState(true)
  const [busy, setBusy] = useState(false)
  // Closed before it was saved: it comes back
  const workKey = keptKey('policy-assured', user?.id, policy.id)
  const [keptAt, setKeptAt] = useState<number | null>(null)
  useEffect(() => {
    if (draftStarted(draft)) keepWork(workKey, draft)
  }, [draft, workKey])

  useEffect(() => {
    let alive = true
    Promise.all([loadAssuredLists(), window.api.getVesselAssureds(policy.vesselId)])
      .then(([l, va]) => {
        if (!alive) return
        setLists(l)
        const kept = readKept<AssuredDraft>(workKey)
        if (kept) {
          setDraft(reopenDraft(kept.value, l))
          setKeptAt(kept.at)
        }
        setVesselAssureds(asArray(va))
      })
      .catch((e) => {
        if (!alive) return
        showError(messageOf(e, 'The companies could not be loaded'))
        onClose()
      })
    return () => {
      alive = false
    }
    // Loaded once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policy.vesselId])

  const onPolicy = (entityId: string | undefined, role: string): boolean =>
    addresses.some((a) => a.entityId === entityId && sameRole(a.role, role))
  const missing = vesselAssureds.filter(
    (v) => !isCareOfRole(v.role) && !onPolicy(v.entityId, v.role)
  )
  const nameOf = (v: VesselAssured): string =>
    v.entityName || lists?.entities.find((e) => e.id === v.entityId)?.name || ''

  /** The policy first; its record on the vessel page after */
  const addToPolicy = async (
    entityId: string,
    entityName: string,
    role: string,
    addressId?: string
  ): Promise<void> => {
    const [links, all, now] = await Promise.all([
      window.api.getVesselAssureds(policy.vesselId),
      window.api.getEntityAddresses(entityId),
      window.api.policyGetAddresses(policy.id)
    ])
    const own = asArray(all)
    const address =
      own.find((a) => a.id === addressId) || addressForRole(entityId, role, asArray(links), own)
    const kept = ok(now)
    if (!Array.isArray(kept)) throw new Error('The insured of the policy could not be read')
    ok(
      await window.api.policySetAddresses(policy.id, [
        ...kept.map((a) => ({
          entityId: a.entityId || '',
          entityName: a.entityName || '',
          role: a.role || '',
          addressText: a.addressText || ''
        })),
        { entityId, entityName, role, addressText: address?.addressLine1 || '' }
      ])
    )
    if (!isCareOfRole(role)) {
      const records = asArray(await window.api.getVesselDynamicPolicies(policy.vesselId))
      const record = records.find((r) => r.policyDocumentId === policy.id)
      if (
        record &&
        !(record.assureds || []).some((a) => a.entityId === entityId && sameRole(a.role, role))
      )
        await window.api
          .addVesselAssuredToPolicies([record.id], {
            entityId,
            role,
            fromDate: (policy.inceptionDate || '').slice(0, 10)
          })
          .catch(() =>
            showToast('Added to the policy, but not to its record on the vessel page', 'warning')
          )
    }
  }

  const addExisting = async (v: VesselAssured): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await addToPolicy(v.entityId, nameOf(v), v.role, v.addressId || undefined)
      onAdded(nameOf(v))
    } catch (e) {
      showError(messageOf(e, 'The assured was not added'))
      setBusy(false)
    }
  }

  const already = vesselAssureds.some(
    (v) => v.entityId === draft.entityId && sameRole(v.role, draft.role)
  )
  const save = async (): Promise<void> => {
    if (!lists || busy) return
    const issue = assuredProblem(
      draft,
      lists,
      [],
      addresses.map((a) => ({ entityId: a.entityId || '', role: a.role || '' })),
      {
        createCompany: hasPermission('entities:create'),
        addRole: hasPermission('admin:settings')
      }
    )
    if (issue) {
      showError(issue.replace('on the vessel', 'on the policy'))
      return
    }
    setBusy(true)
    try {
      const papers = draft.papers.some((p) => !p.error)
      const [vessel] = papers ? asArray(await window.api.getVessels([policy.vesselId])) : []
      const folder = vessel ? await askVesselFolder(vessel) : null
      if (papers && !folder) return
      const saved = await saveAssured(
        draft,
        policy.vesselId,
        folder,
        lists,
        undefined,
        (w) => showToast(w, 'warning'),
        undefined,
        onVessel && !already
      )
      setDraft(saved)
      const { entityId, addressId } = saved.saved
      // A paper that was not filed does not keep the assured off the policy
      if (!entityId || (saved.error && onVessel && !already && !saved.saved.linkId)) {
        showError(saved.error || 'The assured was not added')
        return
      }
      if (!onPolicy(entityId, saved.role))
        await addToPolicy(entityId, saved.name.trim(), saved.role.trim(), addressId)
      forgetWork(workKey)
      if (saved.error) showToast(saved.error, 'warning')
      onAdded(saved.name.trim())
    } catch (e) {
      showError(messageOf(e, 'The assured was not added'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Add an assured"
      icon={<UserPlus size={18} />}
      onClose={onClose}
      width={720}
      closeOnOverlay={false}
      guard={false}
      footer={
        <>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={busy || !lists}
            title={!lists ? 'Still loading, wait a moment' : undefined}
            onClick={() => void save()}
          >
            {busy && <Loader2 size={14} className="spin" />} Add to the policy
          </button>
        </>
      }
    >
      {!lists ? (
        <Spinner />
      ) : (
        <>
          {missing.length > 0 && (
            <div className="form-section">
              <h4 className="form-section-title">On the vessel, not on this policy</h4>
              {missing.map((v) => (
                <div
                  key={v.id}
                  style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '4px 0' }}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {nameOf(v)} <span className="muted">{v.role}</span>
                  </span>
                  <button
                    className="btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void addExisting(v)}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="form-section">
            {missing.length > 0 && <h4 className="form-section-title">Another company</h4>}
            {keptAt && (
              <KeptNote
                at={keptAt}
                onAgain={() => {
                  forgetWork(workKey)
                  setKeptAt(null)
                  setDraft(newAssuredDraft())
                }}
              />
            )}
            <AssuredFields
              draft={draft}
              all={[draft]}
              lists={lists}
              disabled={busy}
              onChange={(update) => setDraft((d) => update(d))}
            />
            {already ? (
              <p className="field-hint">This company is on the vessel already.</p>
            ) : (
              <label className="check-row" style={{ display: 'flex', gap: '8px', marginTop: 12 }}>
                <input
                  type="checkbox"
                  checked={onVessel}
                  disabled={busy || !hasPermission('assureds:manage')}
                  onChange={(e) => setOnVessel(e.target.checked)}
                />
                Also add it to the vessel
              </label>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
