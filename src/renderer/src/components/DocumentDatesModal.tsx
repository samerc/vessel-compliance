import { useEffect, useRef, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { Field, Modal, DateInput } from './ui'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { localTodayISO } from '../../../shared/renewal'

export interface DocumentDatesRequest {
  vesselId: string
  documentTypeId: string
  documentName: string
  /** Annual documents follow the P&I end date for compliance */
  annualRenewal?: boolean
  piEndDate?: string
  /** The linked file: its expiry date is read from it when it is clear */
  filePath?: string
}

interface Props {
  request: DocumentDatesRequest
  onClose: () => void
  onSaved: () => void
}

/**
 * Asked right after a vessel document file is linked or replaced: when it was received and when
 * it expires. A new file never takes over the previous file's expiry, so this is where it is set
 */
export default function DocumentDatesModal({
  request,
  onClose,
  onSaved
}: Props): React.JSX.Element {
  const { showSuccess, showError } = useToast()
  const [received, setReceived] = useState(localTodayISO())
  const [expiry, setExpiry] = useState('')
  const [saving, setSaving] = useState(false)
  // Expiry read from the file, filled in unless the user was faster
  const toRead = request.annualRenewal ? undefined : request.filePath
  const [reading, setReading] = useState(!!toRead)
  const [read, setRead] = useState<{ date: string; words: string; scan: boolean } | null>(null)
  const touched = useRef(false)
  useEffect(() => {
    if (!toRead) return
    let alive = true
    window.api
      .docFilingReadExpiry(toRead)
      .then((r) => {
        if (!alive || !r?.date) return
        setRead(r)
        if (!touched.current) setExpiry(r.date)
      })
      .catch(() => {})
      .finally(() => alive && setReading(false))
    return () => {
      alive = false
    }
  }, [toRead])

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      if (received)
        await window.api.updateVesselDocumentReceivedDate(
          request.vesselId,
          request.documentTypeId,
          received
        )
      await window.api.updateVesselDocumentExpiry(
        request.vesselId,
        request.documentTypeId,
        expiry || null
      )
      showSuccess(
        expiry
          ? `${request.documentName}: expires ${formatDate(expiry)}`
          : `${request.documentName} saved`
      )
      onSaved()
      onClose()
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to save the dates')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Document dates"
      icon={<CalendarClock size={18} />}
      onClose={onClose}
      closeOnOverlay={false}
      width={460}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={saving}>
            Later
          </button>
          <button className="btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
        <strong style={{ color: 'var(--text-primary)' }}>{request.documentName}</strong> is linked.
        When was it received and when does it expire?
      </p>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Field label="Received" htmlFor="doc-dates-received">
          <DateInput
            id="doc-dates-received"
            value={received}
            onChange={(e) => setReceived(e.target.value)}
            min="1900-01-01"
            max="2100-12-31"
          />
        </Field>
        <Field
          label="Expires"
          htmlFor="doc-dates-expiry"
          hint={
            request.annualRenewal
              ? 'Annual: compliance follows the P&I end date'
              : read
                ? undefined
                : reading
                  ? 'Reading the date from the file...'
                  : 'Leave empty if it does not expire'
          }
        >
          <DateInput
            id="doc-dates-expiry"
            value={expiry}
            onChange={(e) => {
              touched.current = true
              setExpiry(e.target.value)
            }}
            min="1900-01-01"
            max="2100-12-31"
            autoFocus
          />
        </Field>
      </div>
      {read && (
        <div style={{ marginTop: '10px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {read.scan ? 'Read from the scan' : 'Read from the file'}: &quot;{read.words}&quot;.{' '}
          {expiry === read.date ? (
            'Please check it.'
          ) : (
            <button type="button" className="btn-ghost btn-sm" onClick={() => setExpiry(read.date)}>
              Use {formatDate(read.date)}
            </button>
          )}
        </div>
      )}
      {request.annualRenewal && request.piEndDate && (
        <div style={{ marginTop: '10px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
          P&I end date: {formatDate(request.piEndDate)}{' '}
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => setExpiry(request.piEndDate!.split('T')[0])}
          >
            Use it
          </button>
        </div>
      )}
    </Modal>
  )
}
