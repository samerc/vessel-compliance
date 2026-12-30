import { useCallback, useEffect, useState } from 'react'
import type { WordCheckState } from '../../../shared/wordPolicy'
import { asArray } from './ipc'

/** The vessel's Word policies that are not signed yet, with where their check stands. Its folder
 *  out of reach says nothing: the check itself tells that */
export function useWordCheckStates(
  vesselId: string,
  on = true
): { states: WordCheckState[]; reload: () => Promise<void> } {
  const [found, setFound] = useState<{ vesselId: string; states: WordCheckState[] } | null>(null)
  const reload = useCallback(async (): Promise<void> => {
    if (!on) return
    try {
      const states = asArray<WordCheckState>(await window.api.wordPolicyStates(vesselId))
      setFound({ vesselId, states })
    } catch {
      setFound(null)
    }
  }, [vesselId, on])
  useEffect(() => {
    void Promise.resolve().then(reload)
  }, [reload])
  return { states: found?.vesselId === vesselId ? found.states : [], reload }
}
