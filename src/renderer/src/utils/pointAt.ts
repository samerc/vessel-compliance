const FOCUSABLE = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button'

/**
 * Takes the user to what has to be filled in: scrolls to the element marked `data-at="..."`,
 * marks it (class `needs-input`, until something is typed or clicked in it) and puts the cursor
 * there. Waits for the page to draw first: the step or tab may just have been opened.
 */
export function pointAt(at: string, tries = 10): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-at="${CSS.escape(at)}"]`)
      if (!el) {
        if (tries > 0) setTimeout(() => pointAt(at, tries - 1), 60)
        return
      }
      el.scrollIntoView({ block: 'center' })
      el.classList.add('needs-input')
      const target = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE)
      target?.focus({ preventScroll: true })
      const done = (): void => {
        el.classList.remove('needs-input')
        el.removeEventListener('input', done)
        el.removeEventListener('change', done)
        el.removeEventListener('click', done)
      }
      el.addEventListener('input', done)
      el.addEventListener('change', done)
      el.addEventListener('click', done)
    })
  )
}
