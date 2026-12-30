import { useEffect } from 'react'
import { useToast } from '../contexts/ToastContext'
import { askFor } from '../utils/askFor'

/**
 * A click on a greyed-out button says why it is off (its `title`), beside the tooltip that shows
 * on hover. One that needs a permission offers to ask for it. Mounted once, for the whole app.
 */
export default function DisabledReason(): null {
  const { showToast } = useToast()
  useEffect(() => {
    // Disabled controls get no click event, but the press itself is still seen
    const onPress = (e: PointerEvent): void => {
      const el = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button:disabled')
      const why = el?.title
      if (!why) return
      const permission = /^You need the permission "(.+)"$/.exec(why)?.[1]
      showToast(
        why,
        'info',
        permission
          ? {
              label: 'Ask for it',
              onClick: async () => {
                if (await askFor({ what: `give the permission "${permission}"` }))
                  showToast('Your request was sent', 'success')
              }
            }
          : undefined
      )
    }
    document.addEventListener('pointerdown', onPress, true)
    return () => document.removeEventListener('pointerdown', onPress, true)
  }, [showToast])
  return null
}
