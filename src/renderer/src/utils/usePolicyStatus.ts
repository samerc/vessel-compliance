import type { PolicyStatusChange } from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'

const count = (n: number): string => `${n} ${n === 1 ? 'policy' : 'policies'}`

/** The status of policy records on vessels, changed at once with an Undo in the message */
export function usePolicyStatus(onChanged: () => void): {
  /** Resolves true when at least one changed */
  change: (changes: PolicyStatusChange[]) => Promise<boolean>
  /** The message after a cancellation (its window wrote `note` in the notes). `also` = what else
   *  is taken back with it */
  cancelled: (id: string, previousStatus: string, note: string, also?: () => Promise<void>) => void
} {
  const { showError, showUndo } = useToast()

  const undoOf =
    (back: PolicyStatusChange[], also?: () => Promise<void>): (() => Promise<void>) =>
    async () => {
      const ids = await window.api.changeVesselPolicyStatuses(back, true)
      if (ids.length) await also?.()
      onChanged()
      if (ids.length < back.length)
        throw new Error(
          back.length === 1
            ? 'Not undone: the policy was changed meanwhile'
            : `${count(back.length - ids.length)} not undone: changed meanwhile`
        )
    }

  return {
    change: async (changes) => {
      try {
        const ids = await window.api.changeVesselPolicyStatuses(changes)
        const done = changes.filter((c) => ids.includes(c.id))
        onChanged()
        if (!done.length) {
          showError('Nothing changed: the status was changed meanwhile')
          return false
        }
        showUndo(
          `${done.length === 1 ? 'Policy' : count(done.length)} set to ${done[0].to}`,
          undoOf(done.map((c) => ({ id: c.id, from: c.to, to: c.from })))
        )
        return true
      } catch (e) {
        showError((e instanceof Error && e.message) || 'Could not change the status')
        return false
      }
    },
    cancelled: (id, previousStatus, note, also) =>
      showUndo(
        'Policy cancelled',
        undoOf([{ id, from: 'cancelled', to: previousStatus, removeNote: note }], also)
      )
  }
}
