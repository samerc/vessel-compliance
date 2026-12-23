import { useCallback, useEffect, useState } from 'react'
import { Check, Inbox, RefreshCw, X } from 'lucide-react'
import type { ApiRequestItem } from '../../../shared/types'
import { displayDates } from '../../../shared/displayDates'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { formatDateTime } from '../utils/dateUtils'
import { promptDialog } from './DialogHost'
import { EmptyState, PageHeader } from './ui'

const KIND = { vessel: 'Vessel', survey: 'Survey', policy: 'Policy' }

/** One list of the preview: what would be added, changed, or should be noticed */
function Lines({
  title,
  lines,
  color
}: {
  title: string
  lines: string[]
  color?: string
}): React.JSX.Element | null {
  if (lines.length === 0) return null
  return (
    <div style={{ marginTop: 10, color }}>
      <strong>
        {title} ({lines.length})
      </strong>
      <ul style={{ margin: '4px 0 0', paddingLeft: 18, maxHeight: 220, overflowY: 'auto' }}>
        {lines.map((line, i) => (
          <li key={i} style={{ whiteSpace: 'pre-wrap' }}>
            {displayDates(line)}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** What Claude sent through the API: nothing of it is saved until it is approved here */
export default function ApiRequests(): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [items, setItems] = useState<ApiRequestItem[] | null>(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(
    (): Promise<void> =>
      window.api.getApiRequests().then((result) => {
        if (Array.isArray(result)) setItems(result)
        else {
          setItems([])
          showError(result.message)
        }
      }),
    [showError]
  )

  useEffect(() => {
    void load()
  }, [load])

  const approve = async (item: ApiRequestItem): Promise<void> => {
    setBusy(item.id)
    try {
      let sanctions
      if (item.kind === 'vessel') {
        // As when a vessel is added by hand: its name is checked first
        const scan = await OfacService.checkNewRecord(
          String(JSON.parse(item.payload).name || '')
            .trim()
            .toUpperCase()
        )
        if (scan.warning) showError(scan.warning)
        else if (scan.result?.matchFound)
          showError('Possible sanctions match: review it on the vessel page')
        sanctions = scan.fields
      }
      await window.api.approveApiRequest(item.id, item.checkHash || '', sanctions)
      showSuccess('Approved and saved')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to approve')
    } finally {
      setBusy('')
      void load()
    }
  }

  const reject = async (item: ApiRequestItem): Promise<void> => {
    const note = await promptDialog(`Reject "${item.summary}"? Reason (Claude can read it):`)
    if (note === null) return
    setBusy(item.id)
    try {
      await window.api.rejectApiRequest(item.id, note)
      showSuccess('Rejected')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to reject')
    } finally {
      setBusy('')
      void load()
    }
  }

  // Vessels first: a survey or policy may be waiting for one of them
  const waiting = (items || [])
    .filter((i) => i.status === 'pending' || i.status === 'applying')
    .sort((a, b) => Number(b.kind === 'vessel') - Number(a.kind === 'vessel'))
  const decided = (items || []).filter((i) => i.status === 'approved' || i.status === 'rejected')

  return (
    <div className="fade-in page">
      <PageHeader
        icon={<Inbox size={26} />}
        title="Claude Requests"
        subtitle="Nothing is saved until you approve it"
        actions={
          <button className="btn-secondary" onClick={() => void load()}>
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      {items && waiting.length === 0 && (
        <EmptyState
          icon={<Inbox size={32} />}
          title="Nothing is waiting"
          text="Vessels, surveys and policies sent by Claude appear here."
        />
      )}

      {waiting.map((item) => {
        const check = item.check
        const stuck = item.status === 'applying'
        const blocked = !check || check.errors.length > 0 || check.waitsForVessel
        return (
          <div key={item.id} className="glass-card" style={{ padding: 16, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge">{KIND[item.kind]}</span>
              <strong style={{ flex: 1, minWidth: 200 }}>{item.summary}</strong>
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                Sent {formatDateTime(item.createdAt)}
              </span>
              <button
                className="btn-primary btn-sm"
                disabled={!!busy || blocked || stuck}
                onClick={() => void approve(item)}
              >
                <Check size={14} /> Approve
              </button>
              <button
                className="btn-secondary btn-sm"
                disabled={!!busy}
                onClick={() => void reject(item)}
              >
                <X size={14} /> Reject
              </button>
            </div>

            {stuck && (
              <div style={{ marginTop: 10, color: 'var(--warning)' }}>
                An approval did not finish. Check whether it was saved, then reject this entry.
              </div>
            )}
            {item.decisionNote && !stuck && (
              <div style={{ marginTop: 10, color: 'var(--warning)' }}>{item.decisionNote}</div>
            )}
            {check && (
              <>
                {check.waitsForVessel && (
                  <div style={{ marginTop: 10, color: 'var(--warning)' }}>
                    Approve the vessel first: it is still waiting.
                  </div>
                )}
                <Lines
                  title="Cannot be saved"
                  color="var(--danger)"
                  lines={check.errors.map((e) => e.message)}
                />
                {check.fields.length > 0 && (
                  <dl
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'max-content 1fr',
                      gap: '2px 16px',
                      margin: '10px 0 0'
                    }}
                  >
                    {check.fields.map((f, i) => (
                      <div key={i} style={{ display: 'contents' }}>
                        <dt style={{ color: 'var(--text-secondary)' }}>{f.label}</dt>
                        <dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                          {displayDates(f.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                <Lines title="Added" lines={check.additions} />
                <Lines
                  title="Changes to what is already there"
                  color="var(--warning)"
                  lines={check.changes}
                />
                <Lines title="To notice" lines={check.warnings} />
              </>
            )}
          </div>
        )
      })}

      {decided.length > 0 && (
        <>
          <h3 style={{ marginTop: 24 }}>Decided</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Request</th>
                  <th>Decision</th>
                  <th>By</th>
                  <th>When</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {decided.map((item) => (
                  <tr key={item.id}>
                    <td>{KIND[item.kind]}</td>
                    <td>{item.summary}</td>
                    <td>{item.status === 'approved' ? 'Approved' : 'Rejected'}</td>
                    <td>{item.decidedBy}</td>
                    <td>{item.decidedAt ? formatDateTime(item.decidedAt) : ''}</td>
                    <td>{item.decisionNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
