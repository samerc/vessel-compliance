import { FolderOpen, RefreshCw, ScanLine } from 'lucide-react'
import type { ScanFile } from '../../../shared/signedScan'
import { formatDateTime } from '../utils/dateUtils'
import { EmptyState } from './ui'

/** Which scan to open, when the folder holds several (or none) */
export function ScanPicker({
  folder,
  files,
  error,
  loading,
  onRefresh,
  onChooseFolder,
  onOpen
}: {
  folder: string | null
  files: ScanFile[]
  error: string
  loading: boolean
  onRefresh: () => void
  onChooseFolder: () => void
  onOpen: (f: ScanFile) => void
}): React.JSX.Element {
  if (!folder)
    return (
      <EmptyState
        icon={<FolderOpen size={40} />}
        title="Choose your scan folder"
        text="The folder your scanner saves to. The app remembers it for you; you can change it in My profile."
        action={
          <button className="btn-primary" onClick={onChooseFolder}>
            <FolderOpen size={16} /> Choose folder
          </button>
        }
      />
    )
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span className="muted" style={{ flex: 1, fontSize: '0.82rem', wordBreak: 'break-all' }}>
          {folder}
        </span>
        <button className="btn-ghost btn-sm" onClick={onChooseFolder}>
          <FolderOpen size={14} /> Change
        </button>
        <button className="btn-secondary btn-sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spin' : undefined} /> Refresh
        </button>
      </div>
      {error ? (
        <p className="field-error">{error}</p>
      ) : files.length === 0 ? (
        !loading && (
          <EmptyState
            icon={<ScanLine size={40} />}
            title="No scan in the folder"
            text="Scan the signed documents to PDF, then press Refresh."
          />
        )
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Scan</th>
                <th>Scanned</th>
                <th className="num">Size</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.name} className="clickable" onClick={() => onOpen(f)}>
                  <td>{f.name}</td>
                  <td>{formatDateTime(new Date(f.modified))}</td>
                  <td className="num">{(f.size / 1024 / 1024).toFixed(1)} MB</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="btn-secondary btn-sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpen(f)
                      }}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
