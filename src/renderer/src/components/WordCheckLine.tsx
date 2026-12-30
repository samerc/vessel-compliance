import { TriangleAlert } from 'lucide-react'
import { checkStateText, type WordCheckState } from '../../../shared/wordPolicy'

/** A Word policy that was not checked, or not since it changed. Only told, with the way to it */
export default function WordCheckLine({
  state,
  onCheck
}: {
  state: WordCheckState
  onCheck: () => void
}): React.JSX.Element {
  return (
    <p className="scan-differs" role="status" style={{ margin: '0 0 10px' }}>
      <TriangleAlert size={14} />
      <span>
        <b>{state.number}</b>: {checkStateText(state)}.{' '}
        <button type="button" className="link-btn" onClick={onCheck}>
          {state.state === 'never' ? 'Check it now' : 'Check it again'}
        </button>
      </span>
    </p>
  )
}
