import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { OPEN_VESSEL_FOLDERS_EVENT } from '../utils/vesselFolders'

const AllVesselFolders = lazy(() => import('./AllVesselFolders'))

/** It sets the folder of both */
const NEEDS = ['policies:manage', 'documents:upload']

/** Opens the folders of all vessels from anywhere */
export default function GlobalVesselFolders(): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const { showError } = useToast()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onOpen = (): void => {
      const lacks = NEEDS.find((p) => !hasPermission(p))
      if (lacks) showError(`Permission required: ${lacks}`)
      else setOpen(true)
    }
    window.addEventListener(OPEN_VESSEL_FOLDERS_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_VESSEL_FOLDERS_EVENT, onOpen)
  }, [hasPermission, showError])
  if (!open) return null
  return (
    <Suspense fallback={null}>
      <AllVesselFolders onClose={() => setOpen(false)} />
    </Suspense>
  )
}
