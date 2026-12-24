import { useCallback } from 'react'

/**
 * Ref for a `.sticky-bar` (a record's top bar that stays in view while the page scrolls). Its
 * height goes to `--sticky-top` on the parent, for what has to stop under it (section list).
 */
export function useStickyBar(): (el: HTMLElement | null) => (() => void) | undefined {
  return useCallback((el) => {
    const parent = el?.parentElement
    if (!el || !parent) return undefined
    const observer = new ResizeObserver(() =>
      parent.style.setProperty('--sticky-top', `${el.offsetHeight}px`)
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
}
