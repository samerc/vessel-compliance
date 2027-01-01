import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { permissionLabel } from '../../../shared/requests'
import { useAuth } from '../contexts/AuthContext'
import { requestNavigate } from '../features'
import AskButton from './AskButton'
import { EmptyState } from './ui'

/** A page for those with one of these permissions, as in the menu. The others, who came by a link,
 *  are told what is missing and can ask for it */
export default function PageAccess({
  page,
  any,
  children
}: {
  page: string
  any: string[]
  children: ReactNode
}): React.JSX.Element {
  const { hasPermission } = useAuth()
  if (any.some((p) => hasPermission(p))) return <>{children}</>
  return (
    <EmptyState
      icon={<Lock size={34} />}
      title={`${page} is not open to you`}
      text={`It needs the permission "${permissionLabel(any[0])}".`}
      action={
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
          <button className="btn-primary" onClick={() => requestNavigate({ tab: 'dashboard' })}>
            Go to Home
          </button>
          <AskButton what={`give you the permission "${permissionLabel(any[0])}"`}>
            Ask an administrator
          </AskButton>
        </div>
      }
    />
  )
}
