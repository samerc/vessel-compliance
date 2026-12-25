import { createContext, useContext } from 'react'

// The provider (and the toast list it renders) lives in ToastProvider.tsx

export type ToastType = 'success' | 'error' | 'warning' | 'info'

/** A button in the message, e.g. Undo. The message stays longer with one */
export interface ToastAction {
  label: string
  onClick: () => void | Promise<void>
}

export interface ToastContextType {
  showToast: (message: string, type?: ToastType, action?: ToastAction) => void
  showError: (message: string) => void
  showSuccess: (message: string) => void
  /** "Policy cancelled   Undo": done at once, taken back with one click. `undo` resolves once
   *  everything is as it was; a failure is said */
  showUndo: (message: string, undo: () => Promise<void>) => void
}

export const ToastContext = createContext<ToastContextType | undefined>(undefined)

export function useToast(): ToastContextType {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider')
  }
  return context
}
