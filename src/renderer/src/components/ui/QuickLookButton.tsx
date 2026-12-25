import { PanelRightOpen } from 'lucide-react'

export interface QuickLookTarget {
  type: 'vessel' | 'quotation' | 'policy' | 'vesselPolicy'
  id: string
  /** The vessel of a policy record ('vesselPolicy') */
  vesselId?: string
}

/** In a list row: shows the record in the panel on the right, without leaving the list */
export default function QuickLookButton(target: QuickLookTarget): React.JSX.Element {
  return (
    <button
      type="button"
      data-quick-look
      className="btn-ghost btn-icon btn-sm"
      title="Quick look"
      aria-label="Quick look"
      onClick={(e) => {
        e.stopPropagation()
        window.dispatchEvent(new CustomEvent('app-quick-look', { detail: target }))
      }}
    >
      <PanelRightOpen size={15} />
    </button>
  )
}
