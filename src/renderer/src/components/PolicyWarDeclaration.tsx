import type { PolicyDeclaration } from '../utils/usePolicyDeclaration'
import WarDeclarations from './WarDeclarations'

/** The war declaration of a policy made in the app: the one of its quotation */
export default function PolicyWarDeclaration({
  policy,
  state,
  plain,
  onApproved
}: {
  policy: {
    id: string
    vesselId: string
    vesselName?: string | null
    inceptionDate?: string | null
    expiryDate?: string | null
    status: string
  }
  state: PolicyDeclaration
  /** Among the policy's details, once it has its number */
  plain?: boolean
  onApproved?: () => void
}): React.JSX.Element | null {
  const { declaration, loaded, waiting, reload } = state
  if (!loaded || (!declaration && policy.status !== 'active')) return null
  return (
    <WarDeclarations
      policyId={policy.id}
      needed={waiting}
      plain={plain}
      rows={[
        {
          vessel: { id: policy.vesselId, name: policy.vesselName || '' },
          declaration,
          start: policy.inceptionDate?.slice(0, 10),
          end: policy.expiryDate?.slice(0, 10)
        }
      ]}
      onChanged={() => void reload()}
      onApproved={onApproved}
    />
  )
}
