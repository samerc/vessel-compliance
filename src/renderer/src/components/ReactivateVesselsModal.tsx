import { useEffect, useState } from 'react'
import { ToggleRight } from 'lucide-react'
import type { InactiveVesselPolicy } from '../../../shared/types'
import { localTodayISO } from '../../../shared/renewal'
import { CheckList, Modal } from './ui'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'

/**
 * Setting vessels active again: which of their inactive policies come back with them. Policies
 * still in force are ticked; one whose end date has passed (or is not known) is not.
 */
export default function ReactivateVesselsModal({
  vesselIds,
  title,
  onClose,
  onConfirm
}: {
  vesselIds: string[]
  title: string
  onClose: () => void
  onConfirm: (policyIds: string[]) => Promise<void>
}): React.JSX.Element {
  const { showError } = useToast()
  const [policies, setPolicies] = useState<InactiveVesselPolicy[] | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const key = vesselIds.join(',')

  useEffect(() => {
    let alive = true
    window.api
      .getInactiveVesselPolicies(key.split(','))
      .then((list) => {
        if (!alive) return
        if (!Array.isArray(list)) throw new Error('The policies could not be loaded')
        const today = localTodayISO()
        setPolicies(list)
        setTicked(list.filter((p) => p.endDate && p.endDate >= today).map((p) => p.id))
      })
      .catch((e) => {
        if (!alive) return
        showError((e instanceof Error && e.message) || 'The policies could not be loaded')
        onClose()
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const confirm = async (): Promise<void> => {
    setSaving(true)
    try {
      await onConfirm(ticked)
      onClose()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The status was not changed')
      setSaving(false)
    }
  }

  const several = vesselIds.length > 1
  const today = localTodayISO()
  return (
    <Modal
      title={title}
      icon={<ToggleRight size={18} />}
      onClose={() => !saving && onClose()}
      closeOnOverlay={false}
      width={600}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            className="btn-primary"
            onClick={() => void confirm()}
            disabled={saving || !policies}
            title={!policies ? 'Still loading, wait a moment' : undefined}
          >
            {saving ? 'Saving...' : 'Set active'}
          </button>
        </>
      }
    >
      {!policies ? (
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Loading the policies...</p>
      ) : policies.length === 0 ? (
        <p style={{ margin: 0 }}>
          {several ? 'These vessels have' : 'This vessel has'} no inactive policy.
        </p>
      ) : (
        <>
          <p style={{ marginTop: 0, fontSize: '0.88rem' }}>
            Tick the policies that are active again. Those still in force are ticked; the others
            stay inactive.
          </p>
          <CheckList
            aria-label="Policies to make active"
            options={policies}
            getKey={(p) => p.id}
            getLabel={(p) =>
              [several && p.vesselName, p.policyTypeName, p.policyNumber]
                .filter(Boolean)
                .join(' - ')
            }
            getDetail={(p) =>
              p.endDate
                ? `${p.endDate < today ? 'ended' : 'until'} ${formatDate(p.endDate)}`
                : 'no end date'
            }
            selected={ticked}
            onChange={setTicked}
            allNone
          />
        </>
      )}
    </Modal>
  )
}
