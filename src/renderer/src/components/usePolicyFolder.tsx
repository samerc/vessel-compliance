import { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import type { EndorsementFolder } from '../../../shared/endorsementPage'
import type { SignedScanWhen } from '../../../shared/signedScan'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import VesselFolderAsk from './VesselFolderAsk'
import YearFolderChoice from './YearFolderChoice'

/** Where the Word files of a policy go: the folder of its year, asked when it is not known */
export function usePolicyFolder(
  /** The policy's record on the vessel, '' = none yet */
  recordId: string,
  vessel: { id: string; name: string } | undefined,
  /** Before the policy exists: the day it starts */
  start?: string
): {
  chosen: string | null
  when: SignedScanWhen
  /** What is still to be chosen, '' = nothing */
  problem: string
  block: React.JSX.Element | null
} {
  const { showError } = useToast()
  const [folder, setFolder] = useState<EndorsementFolder | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [years, setYears] = useState<Record<number, number>>({})
  const when = JSON.stringify(years)
  const vesselId = vessel?.id

  useEffect(() => {
    if (!recordId && !(vesselId && start)) return
    let live = true
    const years = { years: JSON.parse(when) }
    const read = recordId
      ? window.api.endorsementFolder(recordId, chosen, years)
      : window.api.warDeclarationFolder(vesselId!, start!, chosen, years)
    read
      .then((f) => live && setFolder(ok(f)))
      .catch(
        (e) => live && showError((e instanceof Error && e.message) || 'The folder was not found')
      )
    return () => {
      live = false
    }
  }, [recordId, vesselId, start, chosen, when, showError])

  const choose = async (): Promise<void> => {
    const dir = await window.api.dialogOpenFolder(
      folder?.folder || folder?.suggestedFolder || undefined
    )
    if (dir && typeof dir === 'string') setChosen(dir)
  }
  const yearMissing = !!folder?.askYears && !years[folder.startYear]
  return {
    chosen,
    when: { years },
    problem: !folder?.folder
      ? 'Choose the folder of the vessel first'
      : yearMissing
        ? 'Choose the year folder'
        : '',
    block:
      !folder || !vessel ? null : (
        <>
          {folder.folder ? (
            <div className="scan-folder" style={{ marginTop: 10 }}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                Saved in {yearMissing ? 'the year folder you choose' : folder.folder}
                {!folder.exists && <span className="muted"> (new folder)</span>}
              </span>
              <button
                type="button"
                className="btn-secondary btn-sm"
                title="Choose the vessel's folder (the year folder is found or created in it) or a year folder"
                onClick={() => void choose()}
              >
                <FolderOpen size={14} /> Change
              </button>
            </div>
          ) : (
            <VesselFolderAsk
              vessel={vessel}
              suggested={folder.suggestedFolder}
              error={folder.error}
              onChoose={() => void choose()}
              onUse={async (dir) => setChosen(dir)}
            />
          )}
          {folder.askYears && (
            <YearFolderChoice
              name={vessel.name}
              startYear={folder.startYear}
              years={folder.askYears}
              value={years[folder.startYear]}
              onChange={(y) => setYears((m) => ({ ...m, [folder.startYear]: y }))}
            />
          )}
        </>
      )
  }
}
