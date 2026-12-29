import { useEffect, useState } from 'react'
import { declarationFor } from '../../../shared/warDeclaration'
import { isIpcError } from '../utils/ipc'
import { useWarDeclarations } from '../utils/useWarDeclarations'
import WarDeclarations from './WarDeclarations'

/** The war declaration of a policy made in the app: the one of its quotation */
export default function PolicyWarDeclaration({
  policy
}: {
  policy: {
    id: string
    quotationId: string
    vesselId: string
    vesselName?: string | null
    inceptionDate?: string | null
    status: string
  }
}): React.JSX.Element | null {
  const { list, reload } = useWarDeclarations([policy.vesselId])
  const [group, setGroup] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    window.api
      .getQuotation(policy.quotationId)
      .then((q) => {
        if (live && q && !isIpcError(q)) setGroup(q.revisionGroupId || q.id)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [policy.quotationId])
  if (!list || !group) return null
  const start = policy.inceptionDate || undefined
  const declaration = declarationFor(list, policy.vesselId, group, start)
  if (!declaration && policy.status !== 'active') return null
  return (
    <WarDeclarations
      policyId={policy.id}
      rows={[
        { vessel: { id: policy.vesselId, name: policy.vesselName || '' }, declaration, start }
      ]}
      onChanged={() => void reload()}
    />
  )
}
