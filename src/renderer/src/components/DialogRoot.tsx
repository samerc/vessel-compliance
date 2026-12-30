import { useState, useEffect, type ReactElement } from 'react'
import { AlertTriangle } from 'lucide-react'
import ConfirmationModal from './ConfirmationModal'
import { Modal } from './ui'
import { setDialogListener, type DialogRequest } from './DialogHost'

// Renders the in-app confirm / alert / prompt dialogs requested through DialogHost.tsx

export function DialogHost(): ReactElement | null {
  const [req, setReq] = useState<DialogRequest | null>(null)
  const [promptVal, setPromptVal] = useState('')

  useEffect(() => {
    setDialogListener((r) => {
      if (r.kind === 'prompt') setPromptVal(r.defaultValue)
      setReq(r)
    })
    return () => {
      setDialogListener(null)
    }
  }, [])

  if (!req) return null

  if (req.kind === 'confirm') {
    return (
      <ConfirmationModal
        title={req.opts.title || 'Please Confirm'}
        message={req.message}
        confirmLabel={req.opts.confirmLabel || 'Confirm'}
        cancelLabel={req.opts.cancelLabel || 'Cancel'}
        isDangerous={req.opts.isDangerous}
        onConfirm={() => {
          const r = req
          setReq(null)
          r.resolve(true)
        }}
        onCancel={() => {
          const r = req
          setReq(null)
          r.resolve(false)
        }}
      />
    )
  }

  if (req.kind === 'choice') {
    const answer = (value: string | null): void => {
      setReq(null)
      req.resolve(value)
    }
    return (
      <Modal
        title={req.opts.title}
        onClose={() => answer(null)}
        width={560}
        footer={
          <button type="button" className="btn-secondary" onClick={() => answer(null)}>
            Cancel
          </button>
        }
      >
        <p style={{ margin: '0 0 14px', lineHeight: 1.5 }}>{req.message}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {req.opts.options.map((o) => (
            <button
              key={o.value}
              type="button"
              className="btn-secondary"
              style={{
                display: 'block',
                height: 'auto',
                textAlign: 'left',
                whiteSpace: 'normal',
                padding: '10px 14px'
              }}
              onClick={() => answer(o.value)}
            >
              <strong>{o.label}</strong>
              {o.hint && (
                <div className="muted" style={{ fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                  {o.hint}
                </div>
              )}
            </button>
          ))}
        </div>
      </Modal>
    )
  }

  const close = (): void => setReq(null)

  if (req.kind === 'alert') {
    return (
      <div
        role="presentation"
        className="modal-overlay"
        style={{ zIndex: 1200 }}
        onClick={() => {
          const r = req
          close()
          r.resolve()
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          className="modal-dialog"
          style={{ width: 500 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-header">
            <h3>
              <AlertTriangle size={18} color="var(--warning)" />
              {req.opts.title || 'Notice'}
            </h3>
          </div>
          <div className="modal-body">
            <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {req.message}
            </p>
          </div>
          <div className="modal-footer">
            <button
              onClick={() => {
                const r = req
                close()
                r.resolve()
              }}
              className="btn-primary"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    )
  }

  // prompt
  return (
    <div
      role="presentation"
      className="modal-overlay"
      style={{ zIndex: 1200 }}
      onClick={() => {
        const r = req
        close()
        r.resolve(null)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="modal-dialog"
        style={{ width: 500 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{req.title || req.message}</h3>
        </div>
        <div className="modal-body">
          {req.title && <p style={{ margin: '0 0 12px', whiteSpace: 'pre-line' }}>{req.message}</p>}
          <input
            autoFocus
            type="text"
            value={promptVal}
            onChange={(e) => setPromptVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const r = req
                const v = promptVal
                close()
                r.resolve(v)
              }
            }}
            style={{ width: '100%' }}
          />
        </div>
        <div className="modal-footer">
          <button
            onClick={() => {
              const r = req
              close()
              r.resolve(null)
            }}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              const r = req
              const v = promptVal
              close()
              r.resolve(v)
            }}
            className="btn-primary"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  )
}
