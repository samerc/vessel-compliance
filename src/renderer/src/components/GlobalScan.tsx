import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'

/** Opens a signed scan from anywhere: the vessel is found from its pages */
export const OPEN_SCAN_EVENT = 'vc-open-signed-scan'

// Loaded when opened: it brings the PDF reader
const ScanStart = lazy(() => import('./ScanStart'))

export default function GlobalScan(): React.JSX.Element | null {
  const { hasPermission } = useAuth()
  const [open, setOpen] = useState<{ onSaved?: () => void } | null>(null)
  useEffect(() => {
    const onOpen = (e: Event): void => {
      const { onSaved } = (e as CustomEvent<{ onSaved?: () => void } | null>).detail || {}
      setOpen({ onSaved })
    }
    window.addEventListener(OPEN_SCAN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SCAN_EVENT, onOpen)
  }, [])
  if (!open || !hasPermission('policies:manage')) return null
  return (
    <Suspense fallback={null}>
      <ScanStart onSaved={open.onSaved} onClose={() => setOpen(null)} />
    </Suspense>
  )
}
