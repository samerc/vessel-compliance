import { Eye, TriangleAlert } from 'lucide-react'
import { canJoin } from '../../../shared/documentFiling'
import type { SameTypeFile } from '../../../shared/documentFiling'
import { DateInput, DragHandle, moveInArray, useDragSort } from './ui'
import { formatDate } from '../utils/dateUtils'

export interface SameTypeChoice {
  mode?: 'join' | 'keep'
  /** Paths in the order they are joined */
  order?: string[]
  /** The file kept as the document */
  current?: string
  expiry?: string
}

/** Files dropped together with one document type (of one vessel) */
export interface SameType {
  key: string
  title: string
  files: (SameTypeFile & { name: string })[]
  mode: 'join' | 'keep' | null
  /** The app's choice, not the user's */
  suggested: boolean
  current: string | null
  /** Why they were not filed */
  error?: string
  /** Of the joined file */
  expiry: string
}

/** The choice for them: one PDF in the order shown, or the newest kept and the others in History */
export default function SameTypeFiles({
  same: s,
  undecided,
  onChange,
  onPreview
}: {
  same: SameType
  undecided: boolean
  onChange: (patch: SameTypeChoice) => void
  onPreview: (f: { path: string; name: string }) => void
}): React.JSX.Element {
  const paths = s.files.map((f) => f.path)
  const sort = useDragSort(paths.length, (from, to) =>
    onChange({ order: moveInArray(paths, from, to) })
  )
  const joinable = s.files.every((f) => canJoin(f.path))
  const reading = !s.mode && s.files.some((f) => f.reading)
  return (
    <section className={`same-type${undecided ? ' undecided' : ''}`}>
      <div className="same-type-head">
        {undecided && <TriangleAlert size={16} />}
        <strong>
          {s.title}: {s.files.length} files
        </strong>
        {s.suggested && <span className="muted">Suggested, change it if needed</span>}
        {reading && <span className="muted">Reading the dates...</span>}
      </div>
      {s.error && <p className="field-error">{s.error}</p>}
      <div className="same-type-modes">
        <label title={joinable ? undefined : 'Only PDF, JPG and PNG files can be joined'}>
          <input
            type="radio"
            name={`same-${s.key}`}
            checked={s.mode === 'join'}
            disabled={!joinable}
            onChange={() => onChange({ mode: 'join' })}
          />
          Join them into one PDF
        </label>
        <label>
          <input
            type="radio"
            name={`same-${s.key}`}
            checked={s.mode === 'keep'}
            onChange={() => onChange({ mode: 'keep' })}
          />
          Keep one, the others go to History
        </label>
      </div>
      {s.files.map((f, i) => (
        <div
          key={f.path}
          {...(s.mode === 'join' ? sort.rowProps(i) : {})}
          className={`same-type-file ${s.mode === 'join' ? sort.rowProps(i).className : ''}`}
        >
          {s.mode === 'join' && <DragHandle {...sort.handleProps(i, `Move ${f.name}`)} />}
          {s.mode === 'keep' && (
            <input
              type="radio"
              name={`keep-${s.key}`}
              aria-label={`Keep ${f.name}`}
              checked={s.current === f.path}
              onChange={() => onChange({ mode: 'keep', current: f.path })}
            />
          )}
          <span style={{ flex: 1, wordBreak: 'break-all' }}>{f.name}</span>
          {s.mode !== 'join' && (
            <span className="muted">
              {f.expiry
                ? `Expires ${formatDate(f.expiry)}`
                : f.reading
                  ? 'Reading the date...'
                  : 'No expiry date'}
            </span>
          )}
          <button
            type="button"
            className="btn-ghost btn-sm"
            title="Preview"
            aria-label={`Preview ${f.name}, same type`}
            onClick={() => onPreview(f)}
          >
            <Eye size={15} />
          </button>
        </div>
      ))}
      {s.mode === 'join' && (
        <div className="same-type-foot">
          <span className="muted" style={{ flex: 1 }}>
            Drag to change the order. The original files stay where they are.
          </span>
          <span>Expiry (optional)</span>
          <DateInput
            value={s.expiry}
            onChange={(e) => onChange({ expiry: e.target.value })}
            aria-label={`Expiry date of the joined ${s.title}`}
          />
        </div>
      )}
    </section>
  )
}
