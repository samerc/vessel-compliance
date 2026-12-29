import { useRef, useState } from 'react'
import type { SanctionsScreening, ScreeningPartyInput } from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { ok } from '../utils/ipc'
import { ScreeningPanel } from './ScreeningPanel'

/**
 * The sanctions check of a company a blue card is to name and the policy does not have yet. As for
 * an endorsement: a hit stops the card until Compliance clears it with a reason, a sanctioned
 * company stays blocked.
 */
export function useOwnerCheck(
  /** A policy of the app, or the vessel's record of one typed in Word */
  of: { policyId: string } | { recordId: string }
): {
  /** false = stopped: `panel` says why */
  cleared: (owners: { id?: string | null; name: string }[]) => Promise<boolean>
  panel: React.JSX.Element | null
  reset: () => void
} {
  const { showError } = useToast()
  const [hit, setHit] = useState<SanctionsScreening | null>(null)
  const [running, setRunning] = useState(false)
  const parties = useRef<ScreeningPartyInput[]>([])
  const passed = useRef('')

  const keyOf = (list: ScreeningPartyInput[]): string => JSON.stringify(list)
  const take = (s: SanctionsScreening): boolean => {
    const fine = s.outcome === 'CLEAR' || (!!s.overrideAt && s.outcome !== 'MATCH')
    passed.current = fine ? keyOf(parties.current) : ''
    setHit(fine && !s.overrideAt ? null : s)
    return fine
  }
  const run = async (): Promise<boolean> => {
    setRunning(true)
    try {
      return take(
        ok(
          await window.api.screeningCreate({
            trigger: 'endorsement',
            ...('recordId' in of
              ? { contextType: 'record' as const, contextId: of.recordId }
              : { contextType: 'policy' as const, contextId: of.policyId }),
            extraParties: parties.current
          })
        )
      )
    } finally {
      setRunning(false)
    }
  }

  return {
    cleared: async (owners) => {
      const list = owners
        .filter((o) => o.name.trim())
        .map((o): ScreeningPartyInput => ({
          kind: o.id ? 'entity' : 'name',
          id: o.id || null,
          name: o.name.trim(),
          role: 'Blue card owner'
        }))
      if (!list.length || passed.current === keyOf(list)) return true
      parties.current = list
      const fine = await run()
      if (!fine) showError('Not issued yet: see the sanctions check at the top of the window')
      return fine
    },
    panel: hit && (
      <ScreeningPanel
        screening={hit}
        running={running}
        blockingText="This blue card"
        onChange={(s) => void take(s)}
        onRun={() => void run()}
      />
    ),
    reset: () => {
      setHit(null)
      passed.current = ''
    }
  }
}
