import { OPEN_SCAN_EVENT } from '../components/GlobalScan'

/** From a page that shows what was filed: it stays open and is told (else the vessel opens) */
export const openSignedScan = (onSaved?: () => void): void =>
  void window.dispatchEvent(new CustomEvent(OPEN_SCAN_EVENT, { detail: { onSaved } }))
