import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTrail, type TrailItem } from '../../utils/recordTrail'

/**
 * "3 of 52" with previous and next, in the header of a record opened from a list (the list calls
 * startTrail). Shows nothing for a record opened any other way.
 *
 *   <RecordNav type="vessel" id={vessel.id} section={tab} />
 */
export default function RecordNav({
  type,
  id,
  section
}: {
  type: TrailItem['type']
  id: string
  /** The tab open now, kept on the next vessel */
  section?: TrailItem['section']
}): React.JSX.Element | null {
  const trail = useTrail(type, id)
  if (!trail) return null
  const { index, items, partial } = trail
  const go = (to: number): void => {
    window.dispatchEvent(
      new CustomEvent('app-open-record', {
        detail: { type: items[to].type, id: items[to].id, section, trail: to }
      })
    )
  }
  const where = partial ? 'this page of the list' : 'the list'
  return (
    <span className="record-nav">
      <button
        type="button"
        disabled={index === 0}
        title={`Previous in ${where}`}
        aria-label="Previous"
        onClick={() => go(index - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span title={partial ? 'The rows of the page you came from' : undefined}>
        {index + 1} of {items.length}
        {partial && ' on this page'}
      </span>
      <button
        type="button"
        disabled={index === items.length - 1}
        title={`Next in ${where}`}
        aria-label="Next"
        onClick={() => go(index + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </span>
  )
}
