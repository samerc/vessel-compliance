import { useCallback, useEffect, useState } from 'react'
import { Check, FileText, FolderOpen, Inbox, RefreshCw, X } from 'lucide-react'
import type { ApiRequestItem, VesselNameChange } from '../../../shared/types'
import { displayDates } from '../../../shared/displayDates'
import { useToast } from '../contexts/ToastContext'
import { OfacService } from '../services/OfacService'
import { formatDateTime } from '../utils/dateUtils'
import { promptDialog } from './DialogHost'
import { DateInput, EmptyState, PageHeader } from './ui'
import { fillDefaultSubjectivities } from './quotation-tabs/subjectivityDefaults'

const KIND = {
  vessel: 'Vessel',
  survey: 'Survey',
  policy: 'Policy',
  file: 'File',
  vesselEdit: 'Vessel change',
  surveyEdit: 'Survey change',
  defectEdit: 'Defect change',
  quotation: 'Quotation'
}
// What a request may depend on comes first: a survey change may give the code a survey needs
const ORDER = {
  vessel: 0,
  vesselEdit: 1,
  surveyEdit: 1,
  survey: 2,
  policy: 2,
  defectEdit: 2,
  quotation: 2,
  file: 3
}
const DECIDED = { approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' }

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
  // Folders the approver picked, per survey file
  const [folders, setFolders] = useState<Record<string, string>>({})
  // For a new vessel name: rename or typo, per request
  const [names, setNames] = useState<Record<string, VesselNameChange>>({})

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
      const name =
        item.kind === 'vessel'
          ? String(JSON.parse(item.payload).name || '')
              .trim()
              .toUpperCase()
          : item.check?.newName
      if (name) {
        // As when a vessel is added by hand: a new name is checked first
        const scan = await OfacService.checkNewRecord(name)
        if (scan.warning) showError(scan.warning)
        else if (scan.result?.matchFound)
          showError('Possible sanctions match: review it on the vessel page')
        sanctions = scan.fields
      }
      const done = await window.api.approveApiRequest(
        item.id,
        item.checkHash || '',
        sanctions,
        folders[item.id],
        names[item.id]
      )
      if (done.quotation) {
        // As the Subjectivities tab does on its first open; if it fails here, the export does it
        await fillDefaultSubjectivities(done.quotation.id, done.quotation.typeCode).catch(() =>
          showError('The standard subjectivities are not filled yet: open the Subjectivities tab')
        )
        showSuccess(`Draft ${done.reference} created`)
      } else showSuccess('Approved and saved')
    } catch (err) {
      showError((err instanceof Error && err.message) || 'Failed to approve')
    } finally {
      setBusy('')
      void load()
    }
  }

  const openFile = async (item: ApiRequestItem): Promise<void> => {
    const result = await window.api.openApiRequestFile(item.id)
    if (typeof result === 'object') showError(result.message)
  }

  const chooseFolder = async (item: ApiRequestItem): Promise<void> => {
    const result = await window.api.chooseApiRequestFolder()
    if (!result) return
    if (typeof result === 'string') setFolders((f) => ({ ...f, [item.id]: result }))
    else showError(result.message)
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
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
  const decided = (items || []).filter((i) => i.status in DECIDED)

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
          text="Vessels, surveys, survey files, policies, draft quotations and changes sent by Claude appear here."
        />
      )}

      {waiting.map((item) => {
        const check = item.check
        const stuck = item.status === 'applying'
        const blocked =
          !check ||
          check.errors.length > 0 ||
          check.waitsForVessel ||
          !!check.waitsForSurvey ||
          (!!check.needsFolder && !folders[item.id]) ||
          (!!check.newName && !names[item.id])
        // An endorsement goes into the folder chosen itself, the others into its year\Survey
        const endorsement = item.kind === 'file' && JSON.parse(item.payload).type === 'endorsement'
        return (
          <div key={item.id} className="glass-card" style={{ padding: 16, marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge">{KIND[item.kind]}</span>
              <strong style={{ flex: 1, minWidth: 200 }}>{item.summary}</strong>
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                Sent {formatDateTime(item.createdAt)}
              </span>
              {item.kind === 'file' && (
                <>
                  <button className="btn-secondary btn-sm" onClick={() => void openFile(item)}>
                    <FileText size={14} /> Open
                  </button>
                  <button
                    className="btn-secondary btn-sm"
                    disabled={!!busy || stuck}
                    title={stuck ? 'It is being added now: wait, or refresh the page' : undefined}
                    onClick={() => void chooseFolder(item)}
                  >
                    <FolderOpen size={14} />{' '}
                    {endorsement ? 'Choose policy folder' : 'Choose vessel folder'}
                  </button>
                </>
              )}
              <button
                className="btn-primary btn-sm"
                disabled={!!busy || blocked || stuck}
                title={
                  stuck
                    ? 'It is being added now: wait, or refresh the page'
                    : blocked
                      ? 'Correct what is marked in this request first'
                      : undefined
                }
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
                {check.waitsForSurvey && (
                  <div style={{ marginTop: 10, color: 'var(--warning)' }}>
                    Approve the survey first: it is still waiting.
                  </div>
                )}
                {folders[item.id] && (
                  <div style={{ marginTop: 10 }}>
                    Chosen: {folders[item.id]}
                    {!endorsement && ' (it goes into the year\\Survey folder inside)'}. This choice
                    is used instead of the folder below.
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
                      gridTemplateColumns: 'max-content minmax(0, 1fr)',
                      gap: '2px 16px',
                      margin: '10px 0 0'
                    }}
                  >
                    {check.fields.map((f, i) => (
                      <div key={i} style={{ display: 'contents' }}>
                        <dt style={{ color: 'var(--text-secondary)' }}>{f.label}</dt>
                        <dd
                          style={{
                            margin: 0,
                            minWidth: 0,
                            whiteSpace: 'pre-wrap',
                            overflowWrap: 'anywhere'
                          }}
                        >
                          {displayDates(f.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {check.newName && (
                  <div
                    style={{
                      display: 'flex',
                      gap: 16,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      marginTop: 10
                    }}
                  >
                    <strong>The new name is:</strong>
                    {(['rename', 'typo'] as const).map((kind) => (
                      <label key={kind} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          type="radio"
                          name={`name-${item.id}`}
                          checked={names[item.id]?.kind === kind}
                          onChange={() => setNames((n) => ({ ...n, [item.id]: { kind } }))}
                        />
                        {kind === 'rename'
                          ? 'a rename (the old name is kept in the history)'
                          : 'a typo being corrected'}
                      </label>
                    ))}
                    {names[item.id]?.kind === 'rename' && (
                      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        Renamed on
                        <DateInput
                          value={names[item.id].date || ''}
                          onChange={(e) =>
                            setNames((n) => ({
                              ...n,
                              [item.id]: { kind: 'rename', date: e.target.value }
                            }))
                          }
                        />
                      </label>
                    )}
                  </div>
                )}
                <Lines title="Added" lines={check.additions} />
                <Lines
                  title="Changes to what is already there"
                  color="var(--warning)"
                  lines={check.changes}
                />
                <Lines title="From your settings" lines={check.fromSettings || []} />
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
                    <td>{DECIDED[item.status as keyof typeof DECIDED]}</td>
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
