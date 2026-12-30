import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode
} from 'react'
import { X, CheckCircle, AlertCircle, AlertTriangle, Info } from 'lucide-react'
import { askFor } from '../utils/askFor'
import { permissionLabel } from '../../../shared/requests'
import { ToastContext, type ToastAction, type ToastType } from './ToastContext'

interface Toast {
  id: string
  message: string
  type: ToastType
  action?: ToastAction
}

export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const [toasts, setToasts] = useState<Toast[]>([])
  const idCounter = useRef(0)

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', action?: ToastAction) => {
      // Unique id — Date.now() alone collides when several toasts fire in the same ms
      // (e.g. exporting multiple blue cards), producing duplicate React keys that leave
      // toasts stuck on screen.
      const id = `toast-${Date.now()}-${idCounter.current++}`
      // The same message again replaces the first one instead of piling up
      setToasts((prev) => [
        ...prev.filter((t) => t.message !== message || t.type !== type || t.action || action),
        { id, message, type, action }
      ])

      // Auto-dismiss after 5 seconds, 10 with a button to press
      setTimeout(
        () => {
          setToasts((prev) => prev.filter((t) => t.id !== id))
        },
        action ? 10000 : 5000
      )
    },
    []
  )

  const showError = useCallback(
    (message: string) => {
      const keys = /^Permission required: (.+)$/.exec(message)?.[1].split(' or ')
      if (!keys) return showToast(message, 'error')
      const names = keys.map((k) => `"${permissionLabel(k)}"`).join(' or ')
      showToast(`You need the permission ${names}`, 'error', {
        label: 'Ask for it',
        onClick: async () => {
          try {
            if (await askFor({ what: `give the permission ${names}` }))
              showToast('Your request was sent', 'success')
          } catch (e) {
            showToast((e instanceof Error && e.message) || 'The request was not sent', 'error')
          }
        }
      })
    },
    [showToast]
  )

  const showSuccess = useCallback(
    (message: string) => {
      showToast(message, 'success')
    },
    [showToast]
  )

  const showUndo = useCallback(
    (message: string, undo: () => Promise<void>) => {
      showToast(message, 'success', {
        label: 'Undo',
        onClick: async () => {
          try {
            await undo()
            showToast('Undone', 'success')
          } catch (e) {
            showToast((e instanceof Error && e.message) || 'Could not undo this', 'error')
          }
        }
      })
    },
    [showToast]
  )

  // Last line of defence: any promise rejection nobody handled (e.g. a failed save whose
  // caller has no catch) becomes an error toast instead of failing silently. Repeats of the
  // same message within 3 s are collapsed so a failing loop does not flood the screen.
  const lastUnhandled = useRef<{ msg: string; at: number }>({ msg: '', at: 0 })
  useEffect(() => {
    const onUnhandled = (e: PromiseRejectionEvent): void => {
      const reason: unknown = e.reason
      const msg =
        (reason instanceof Error && reason.message) ||
        (typeof reason === 'object' &&
        reason &&
        'message' in reason &&
        typeof reason.message === 'string'
          ? reason.message
          : '') ||
        (typeof reason === 'string' ? reason : '') ||
        'An unexpected error occurred'
      console.error('[unhandled rejection]', reason)
      const now = Date.now()
      if (lastUnhandled.current.msg === msg && now - lastUnhandled.current.at < 3000) return
      lastUnhandled.current = { msg, at: now }
      showError(msg)
    }
    window.addEventListener('unhandledrejection', onUnhandled)
    return () => window.removeEventListener('unhandledrejection', onUnhandled)
  }, [showError])

  const dismissToast = (id: string): void => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }

  const getIcon = (type: ToastType): ReactElement => {
    switch (type) {
      case 'success':
        return <CheckCircle size={20} />
      case 'error':
        return <AlertCircle size={20} />
      case 'warning':
        return <AlertTriangle size={20} />
      default:
        return <Info size={20} />
    }
  }

  const getStyles = (type: ToastType): CSSProperties & { color: string } => {
    switch (type) {
      case 'success':
        return {
          background: 'rgba(0, 255, 136, 0.15)',
          border: '1px solid rgba(0, 255, 136, 0.3)',
          color: 'var(--success)'
        }
      case 'error':
        return {
          background: 'rgba(255, 77, 77, 0.15)',
          border: '1px solid rgba(255, 77, 77, 0.3)',
          color: 'var(--danger)'
        }
      case 'warning':
        return {
          background: 'rgba(255, 193, 7, 0.15)',
          border: '1px solid rgba(255, 193, 7, 0.3)',
          color: '#ffc107'
        }
      default:
        return {
          background: 'rgba(var(--accent-primary-rgb), 0.15)',
          border: '1px solid rgba(var(--accent-primary-rgb), 0.3)',
          color: '#00d2ff'
        }
    }
  }

  return (
    <ToastContext.Provider value={{ showToast, showError, showSuccess, showUndo }}>
      {children}
      {/* Toast Container */}
      <div
        className="toast-container"
        style={{
          position: 'fixed',
          right: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          zIndex: 9999,
          pointerEvents: 'none'
        }}
      >
        {toasts.map((toast) => {
          const styles = getStyles(toast.type)
          return (
            <div
              key={toast.id}
              className="toast-enter"
              style={{
                ...styles,
                padding: '14px 20px',
                borderRadius: '12px',
                backdropFilter: 'blur(16px)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                minWidth: '300px',
                maxWidth: '450px',
                boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)',
                pointerEvents: 'auto'
              }}
            >
              {getIcon(toast.type)}
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflowWrap: 'anywhere',
                  fontSize: '0.9rem',
                  color: 'var(--text-primary)'
                }}
              >
                {toast.message}
              </span>
              {toast.action && (
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    dismissToast(toast.id)
                    void toast.action?.onClick()
                  }}
                >
                  {toast.action.label}
                </button>
              )}
              <button
                onClick={() => dismissToast(toast.id)}
                aria-label="Close this message"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '4px',
                  cursor: 'pointer',
                  color: styles.color,
                  opacity: 0.7,
                  display: 'flex',
                  alignItems: 'center'
                }}
              >
                <X size={16} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
