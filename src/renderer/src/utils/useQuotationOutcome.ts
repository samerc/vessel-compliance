import { useEffect, useState } from 'react'
import { ok } from './ipc'
import type { QuotationOutcomeInfo } from '../../../shared/types'

/** The outcome of one quotation; `reload` reads it again */
export function useQuotationOutcome(quotationId: string | undefined): {
  info: QuotationOutcomeInfo | null
  reload: () => void
} {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<{ id: string; info: QuotationOutcomeInfo | null } | null>(null)
  useEffect(() => {
    if (!quotationId) return
    let alive = true
    window.api
      .quotationGetOutcome(quotationId)
      .then((r) => alive && setState({ id: quotationId, info: ok(r) }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [quotationId, nonce])
  return {
    info: state && state.id === quotationId ? state.info : null,
    reload: () => setNonce((n) => n + 1)
  }
}
