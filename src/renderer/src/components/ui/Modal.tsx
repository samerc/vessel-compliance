import { ReactNode, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { confirmDialog } from '../DialogHost'

const openModals: object[] = []

type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
const FIELDS = 'input, textarea, select, [contenteditable="true"]'

/** What a field holds now, to compare with what it held before the user touched it */
const contentOf = (el: HTMLElement): string =>
  el.isContentEditable
    ? el.innerHTML
    : el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
      ? String(el.checked)
      : (el as FormField).value

/** Search boxes and filters: closing loses nothing */
const isSearch = (el: HTMLElement): boolean =>
  (el instanceof HTMLInputElement && el.type === 'search') ||
  /search|filter/i.test(
    `${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''}`
  )

interface ModalProps {
  title: ReactNode
  icon?: ReactNode
  onClose: () => void
  children: ReactNode
  /** Buttons for the footer row (right-aligned) */
  footer?: ReactNode
  width?: number | string
  /** Set false for forms where a stray click must not lose input */
  closeOnOverlay?: boolean
  /** Escape and X ask first when something typed would be lost (default: every form, that is
   *  `closeOnOverlay={false}`). False for a dialog that asks by itself */
  guard?: boolean
}

/** Standard modal: solid themed surface, header with close button, optional footer */
export default function Modal({
  title,
  icon,
  onClose,
  children,
  footer,
  width = 520,
  closeOnOverlay = true,
  guard = !closeOnOverlay
}: ModalProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null)
  /** Fields of this dialog the user went into, with what they held then */
  const before = useRef(new Map<HTMLElement, string>())
  const asking = useRef(false)

  useEffect(() => {
    const el = dialogRef.current
    if (!el || !guard) return
    const seen = before.current
    const note = (e: Event): void => {
      const field = (e.target as HTMLElement).closest<HTMLElement>(FIELDS)
      // A dialog opened by this one keeps its own fields
      if (!field || field.closest('[role=dialog]') !== el || seen.has(field)) return
      if (!isSearch(field)) seen.set(field, contentOf(field))
    }
    // Before the value changes: focus for typed fields, the press for boxes and lists
    el.addEventListener('focusin', note)
    // A field focused as the dialog opened
    el.addEventListener('beforeinput', note, true)
    el.addEventListener('pointerdown', note, true)
    return () => {
      el.removeEventListener('focusin', note)
      el.removeEventListener('beforeinput', note, true)
      el.removeEventListener('pointerdown', note, true)
    }
  }, [guard])

  /** Escape and X. The Cancel button of the footer closes at once: it says what it does */
  const requestClose = async (): Promise<void> => {
    if (asking.current) return
    const typed = [...before.current].some(([el, was]) => el.isConnected && contentOf(el) !== was)
    if (guard && typed) {
      asking.current = true
      const leave = await confirmDialog('What you entered here is not saved.', {
        title: 'Close without saving?',
        confirmLabel: 'Close without saving',
        cancelLabel: 'Keep editing'
      })
      // After the key press that answered: it must not ask again
      setTimeout(() => (asking.current = false))
      if (!leave) return
    }
    onClose()
  }
  // Escape closes only the top dialog when one opens another
  const onCloseRef = useRef(requestClose)
  useEffect(() => {
    onCloseRef.current = requestClose
  })
  useEffect(() => {
    const token = {}
    openModals.push(token)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && openModals[openModals.length - 1] === token) {
        e.stopPropagation()
        void onCloseRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      openModals.splice(openModals.indexOf(token), 1)
    }
  }, [])

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (closeOnOverlay && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        style={{ width }}
      >
        <div className="modal-header">
          <h3>
            {icon}
            {title}
          </h3>
          <button
            type="button"
            className="btn-ghost btn-icon"
            title="Close"
            aria-label="Close"
            onClick={() => void requestClose()}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  )
}
