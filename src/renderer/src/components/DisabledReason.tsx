import { useEffect } from 'react'
import { useToast } from '../contexts/ToastContext'
import { askFor } from '../utils/askFor'

/** Tooltips that only name the button: paging, refresh, icons */
const LABEL = /^(previous|next|first|last|refresh|open|delete|edit|save|remove)\b(\W*\w+){0,2}\W*$/i

/**
 * A click on something greyed out says why it is off: its own `title`, else the `data-why` of the
 * locked area it is in. One that needs a permission offers to ask for it. Mounted once.
 */
export default function DisabledReason(): null {
  const { showToast } = useToast()
  useEffect(() => {
    let last = { why: '', at: 0 }
    // Disabled controls get no click event, but the press itself is still seen
    const onPress = (e: PointerEvent): void => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(
        'button:disabled, input:disabled, select:disabled, textarea:disabled'
      )
      if (!el) return
      const own = el.hasAttribute('disabled') && !LABEL.test(el.title) ? el.title : ''
      const why = own || el.closest<HTMLElement>('fieldset:disabled[data-why]')?.dataset.why
      if (!why || (why === last.why && Date.now() - last.at < 4000)) return
      last = { why, at: Date.now() }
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
