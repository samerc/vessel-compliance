import { formatDateTime } from '../utils/dateUtils'

/** Above a form that was closed before it was saved: what was typed is back (utils/keptWork.ts) */
export default function KeptNote({
  at,
  used = true,
  onUse,
  onAgain
}: {
  at: number
  /** False: something changed since, the user chooses */
  used?: boolean
  onUse?: () => void
  onAgain: () => void
}): React.JSX.Element {
  const when = formatDateTime(new Date(at))
  return (
    <div className="note-bar" role="status">
      <span>
        {used
          ? `What you entered on ${when} is back.`
          : `You started this on ${when}. Something changed since: go on with what you entered, or leave it.`}
      </span>
      {!used && (
        <button type="button" className="btn-secondary btn-sm" onClick={onUse}>
          Go on with what I entered
        </button>
      )}
      <button type="button" className="btn-secondary btn-sm" onClick={onAgain}>
        {used ? 'Start again' : 'Leave it'}
      </button>
    </div>
  )
}
