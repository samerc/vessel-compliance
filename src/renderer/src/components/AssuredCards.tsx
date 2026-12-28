import { X } from 'lucide-react'
import {
  removeAssured,
  updateAssureds,
  type AssuredDraft,
  type AssuredLists
} from '../utils/assuredDraft'
import AssuredFields from './AssuredFields'

/** The assureds of a form (Add vessel, details from a scan), a card each */
export default function AssuredCards({
  assureds,
  lists,
  saving,
  hideSaved,
  onChange
}: {
  assureds: AssuredDraft[]
  lists: AssuredLists
  saving: boolean
  /** A second try shows only those that failed */
  hideSaved: boolean
  onChange: (update: (list: AssuredDraft[]) => AssuredDraft[]) => void
}): React.JSX.Element {
  return (
    <>
      {assureds.map((d, i) =>
        hideSaved && d.saved.linkId && !d.error ? null : (
          <div key={d.key} className="assured-card">
            <div className="assured-card-head">
              <strong>Assured {i + 1}</strong>
              {!d.saved.linkId && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  aria-label={`Remove assured ${i + 1}`}
                  disabled={saving || d.reading}
                  onClick={() => onChange((list) => removeAssured(list, d.key))}
                >
                  <X size={14} /> Remove
                </button>
              )}
            </div>
            <AssuredFields
              draft={d}
              all={assureds}
              lists={lists}
              disabled={saving}
              onChange={(update) => onChange((list) => updateAssureds(list, d.key, update))}
            />
          </div>
        )
      )}
    </>
  )
}
