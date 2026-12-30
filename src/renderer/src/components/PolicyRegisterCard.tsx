import { needsPermission } from '../../../shared/requests'
import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import type { PolicyRegisterCheck } from '../../../shared/policyNumber'

const errMessage = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

/** Policy Settings: where the register of policies is, and what the app reads in it */
export default function PolicyRegisterCard(): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission('admin:settings')
  const [path, setPath] = useState('')
  const [check, setCheck] = useState<PolicyRegisterCheck | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.api
      .policyRegistryGetPath()
      .then(ok)
      .then(setPath)
      .catch(() => {})
  }, [])

  const run = async (): Promise<void> => {
    setBusy(true)
    setCheck(null)
    try {
      setCheck(ok(await window.api.policyRegistryCheck(path.trim())))
    } catch (e) {
      showError(errMessage(e, 'The register could not be read'))
    } finally {
      setBusy(false)
    }
  }
  const save = async (): Promise<void> => {
    try {
      await window.api.policyRegistrySetPath(path.trim())
      showSuccess(path.trim() ? 'Register saved' : 'Register removed')
    } catch (e) {
      showError(errMessage(e, 'The register could not be saved'))
    }
  }

  return (
    <div style={{ marginTop: 28 }}>
      <h4 style={{ fontSize: '0.9rem', fontWeight: 700, marginBottom: 8 }}>Register of policies</h4>
      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
        The Excel file where every policy number is taken, for the policies of the app and those
        made in Word. The app takes the next number and fills its row.
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={path}
          disabled={!canEdit}
          title={canEdit ? undefined : needsPermission('admin:settings')}
          onChange={(e) => {
            setPath(e.target.value)
            setCheck(null)
          }}
          placeholder="e.g. C:\folder1\policies\Register of Policies.xlsx"
          aria-label="Register of policies"
          style={{ flex: 1 }}
        />
        {canEdit && (
          <>
            <button
              className="btn-secondary"
              onClick={() =>
                void window.api.quotationRegistryBrowse().then((p) => {
                  if (typeof p === 'string') setPath(p)
                })
              }
            >
              Browse
            </button>
            <button
              className="btn-secondary"
              disabled={!path.trim() || busy}
              title={
                !path.trim()
                  ? 'Choose the file of the register first'
                  : 'Only reads it: nothing is written'
              }
              onClick={() => void run()}
            >
              {busy ? 'Reading...' : 'Check'}
            </button>
            <button className="btn-primary" onClick={() => void save()}>
              Save
            </button>
          </>
        )}
      </div>
      {check && (
        <div style={{ marginTop: 10, fontSize: '0.82rem', lineHeight: 1.7 }}>
          Sheet <strong>{check.sheet}</strong>, last number <strong>{check.last || 'none'}</strong>,
          next <strong>{check.next}</strong> after the type letter.
          <br />
          Filled: {check.fills.join(', ')}.
          {check.leaves.length > 0 && (
            <>
              <br />
              Left empty: {check.leaves.join(', ')}.
            </>
          )}
        </div>
      )}
    </div>
  )
}
