import { useState, type ReactNode } from 'react'
import type { HelpRequest } from '../../../shared/requests'
import { useToast } from '../contexts/ToastContext'
import { askFor } from '../utils/askFor'

/** A link beside what this user may not do: whoever can gets their message */
export default function AskButton({
  children,
  ...request
}: Omit<HelpRequest, 'note'> & { children: ReactNode }): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const [sent, setSent] = useState(false)
  const ask = async (): Promise<void> => {
    try {
      if (!(await askFor(request))) return
      setSent(true)
      showSuccess('Your request was sent')
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The request was not sent')
    }
  }
  return sent ? (
    <span className="muted">Asked</span>
  ) : (
    <button type="button" className="link-btn" onClick={() => void ask()}>
      {children}
    </button>
  )
}
