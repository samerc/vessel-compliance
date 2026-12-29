import type { PolicyStatusChange } from '../../../shared/types'
import type { UndoTarget } from '../../../shared/policyUndo'
import { useToast } from '../contexts/ToastContext'

const count = (n: number): string => `${n} ${n === 1 ? 'policy' : 'policies'}`

/** The status of policy records on vessels, changed at once with an Undo in the message */
export function usePolicyStatus(onChanged: () => void): {
  /** Resolves true when at least one changed */
  change: (changes: PolicyStatusChange[]) => Promise<boolean>
  /** The message after a cancellation: Undo puts back all it changed */
  cancelled: (target: UndoTarget) => void
} {
  const { showError, showUndo } = useToast()

  const undoOf =
    (back: PolicyStatusChange[]): (() => Promise<void>) =>
    async () => {
      const ids = await window.api.changeVesselPolicyStatuses(back, true)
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
    cancelled: (target) =>
      showUndo('Policy cancelled', async () => {
        await window.api.policyUndoRestore(target, { sent: {}, reason: '', quick: true })
        onChanged()
      })
  }
}
