import { useCallback, useState } from 'react'
import type { ScanFile } from '../../../shared/signedScan'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'

const errText = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback

/** The user's scan folder and the scans waiting in it */
export function useScanFolder(onOpen: (f: ScanFile) => Promise<void>): {
  folder: string | null
  files: ScanFile[]
  error: string
  /** The folder is being read (from the start on) */
  looking: boolean
  /** A single scan opens by itself with `autoOpen` */
  load: (autoOpen: boolean) => Promise<void>
  choose: () => Promise<void>
} {
  const { showError } = useToast()
  const [folder, setFolder] = useState<string | null>(null)
  const [files, setFiles] = useState<ScanFile[]>([])
  const [error, setError] = useState('')
  const [looking, setLooking] = useState(true)

  const load = useCallback(
    async (autoOpen: boolean): Promise<void> => {
      setLooking(true)
      setError('')
      try {
        const dir = ok(await window.api.scanGetFolder())
        setFolder(dir)
        const list = dir ? ok(await window.api.scanList()) : []
        setFiles(list)
        setLooking(false)
        if (autoOpen && list.length === 1) await onOpen(list[0])
      } catch (e) {
        setFiles([])
        setError(errText(e, 'Could not read the scan folder'))
        setLooking(false)
      }
    },
    [onOpen]
  )

  const choose = async (): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(folder || undefined)
    if (!dir || typeof dir !== 'string') return
    try {
      await window.api.scanSetFolder(dir)
      await load(true)
    } catch (e) {
      showError(errText(e, 'Could not save the scan folder'))
    }
  }

  return { folder, files, error, looking, load, choose }
}
