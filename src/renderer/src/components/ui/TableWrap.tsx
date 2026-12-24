import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

interface TableWrapProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Keep the last column (the row's buttons) in view when the table still has to scroll */
  pinEnd?: boolean
}

/**
 * Rows of one cell (group titles, "nothing found") span what is shown: a longer span adds empty
 * columns to a fixed-layout table
 */
function spanFullRows(wrap: HTMLElement, columns: number): void {
  for (const cell of wrap.querySelectorAll<HTMLTableCellElement>(':scope > table td[colspan]')) {
    if (cell.parentElement?.children.length === 1 && cell.colSpan !== columns)
      cell.colSpan = columns
  }
}

/**
 * The frame of a list table (`.table-wrap`) that makes the table fit its width: headers marked
 * `data-drop="1"`, `"2"`... give the order in which columns are hidden, only as many as needed.
 * A line under the table names the hidden columns and can show them all (the table then scrolls).
 */
export default function TableWrap({
  className = '',
  pinEnd = true,
  children,
  ...rest
}: TableWrapProps): React.JSX.Element {
  const id = `tw${useId().replace(/[^\w-]/g, '')}`
  const wrapRef = useRef<HTMLDivElement>(null)
  const styleRef = useRef<HTMLStyleElement>(null)
  const fittedRef = useRef({ key: '', count: 0 })
  const [hidden, setHidden] = useState('')
  const [showAll, setShowAll] = useState(false)

  const fit = useCallback((): void => {
    const wrap = wrapRef.current
    const style = styleRef.current
    const heads = wrap?.querySelector('table > thead > tr:last-child')?.children
    // No width: the page is kept mounted but not shown
    if (!wrap || !style || !heads || !wrap.clientWidth) return
    const drops = [...heads]
      .map((th, i) => ({
        n: i + 1,
        order: Number((th as HTMLElement).dataset.drop || 0),
        label: (th as HTMLElement).dataset.label || (th.textContent || '').trim()
      }))
      .filter((c) => c.order > 0)
      .sort((a, b) => a.order - b.order)
    // A few px of scroll are only a badge or a focus ring peeking out of the last cell
    const table = wrap.querySelector('table')
    const over = (): boolean =>
      wrap.scrollWidth > wrap.clientWidth + 8 || (table?.offsetWidth || 0) > wrap.clientWidth + 1
    // Hidden by position, so the cells of each row need no marking (colSpan rows are left alone)
    const css = (count: number): string =>
      drops
        .slice(0, count)
        .flatMap(({ n }) => [
          `#${id} > table > * > tr > :nth-child(${n}):not([colspan])`,
          `#${id} > table > colgroup > col:nth-child(${n})`
        ])
        .join(',') + (count ? '{display:none}' : '')
    // Measuring lays the table out again (0.3 s on 600 rows), so only when a width can have
    // changed: not for new rows in a fixed-layout table
    const fixed = !!table && table.style.tableLayout === 'fixed'
    const key = [
      wrap.clientWidth,
      showAll,
      // Row density and theme are body classes
      document.body.className,
      ...[...heads].map((th) => `${(th as HTMLElement).style.width}${th.textContent}`),
      // Widths the user dragged may sit on the <col> instead of the header
      ...[...(table?.querySelectorAll<HTMLElement>(':scope > colgroup > col') || [])].map(
        (col) => col.style.width
      ),
      fixed ? '' : table?.tBodies[0]?.textContent
    ].join('|')
    if (key === fittedRef.current.key) {
      spanFullRows(wrap, heads.length - fittedRef.current.count)
      return
    }
    let count = 0
    style.textContent = ''
    wrap.classList.remove('is-over')
    if (!showAll) {
      while (count < drops.length && over()) {
        count++
        style.textContent = css(count)
      }
    }
    wrap.classList.toggle('is-over', over())
    spanFullRows(wrap, heads.length - count)
    fittedRef.current = { key, count }
    setHidden(
      drops
        .slice(0, count)
        .map((d) => d.label)
        .join(', ')
    )
  }, [id, showAll])

  // The rows or the chosen columns changed
  useLayoutEffect(fit)

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(wrap)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [fit])

  return (
    <>
      <style ref={styleRef} />
      <div
        {...rest}
        id={id}
        ref={wrapRef}
        className={`table-wrap${pinEnd ? ' pin-end' : ''}${className ? ` ${className}` : ''}`}
      >
        {children}
      </div>
      {(hidden || showAll) && (
        <div className="table-fit-note">
          {showAll ? 'All columns are shown, scroll sideways.' : `Hidden to fit: ${hidden}`}
          <button type="button" className="btn-ghost btn-sm" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Fit to the window' : 'Show all'}
          </button>
        </div>
      )}
    </>
  )
}
