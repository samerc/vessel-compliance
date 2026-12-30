import { useEffect, useState } from 'react'
import type { DocumentSigner } from '../../../shared/requests'
import { useAuth } from '../contexts/AuthContext'
import { askFor } from './askFor'
import { ok } from './ipc'

/** Who signs the documents, and the request to them. `canAsk` = this user is not the one who signs */
export function useSigner(): {
  signer: DocumentSigner | null
  canAsk: boolean
  askToSign: (what: string, policyId: string) => Promise<boolean>
} {
  const { user, hasPermission } = useAuth()
  const [signer, setSigner] = useState<DocumentSigner | null>(null)
  useEffect(() => {
    let alive = true
    window.api
      .policyGetSigner()
      .then((s) => alive && setSigner(ok(s)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return {
    signer,
    canAsk: signer ? signer.id !== user?.id : !hasPermission('policies:sign'),
    askToSign: (what, policyId) =>
      askFor(
        {
          what: `sign ${what}`,
          permission: 'policies:sign',
          toSigner: true,
          linkType: 'policy',
          linkId: policyId
        },
        signer?.name
      )
  }
}
