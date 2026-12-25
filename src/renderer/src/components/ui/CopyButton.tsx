import { Copy } from 'lucide-react'
import { useToast } from '../../contexts/ToastContext'

/**
 * A small button beside a number that copies it.
 *
 *   <CopyButton text={vessel.imoNumber} what="IMO number" />
 */
export default function CopyButton({
  text,
  what,
  label
}: {
  text: string
  /** Said in the tooltip and the message: "IMO number" */
  what: string
  /** Words beside the icon */
  label?: string
}): React.JSX.Element {
  const { showSuccess, showError } = useToast()
  return (
    <button
      type="button"
      className={label ? 'copy-button with-label' : 'copy-button'}
      title={`Copy the ${what}`}
      aria-label={`Copy the ${what}`}
      onClick={(e) => {
        e.stopPropagation()
        navigator.clipboard.writeText(text).then(
          () => showSuccess(`Copied: ${text}`),
          () => showError('Could not copy')
        )
      }}
    >
      <Copy size={13} />
      {label}
    </button>
  )
}
