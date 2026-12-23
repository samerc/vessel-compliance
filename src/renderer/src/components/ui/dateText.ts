/** 2026-12-03 -> 03/12/2026 ('' for none) */
export function dateToText(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** Slashes put in while digits are typed (0312 -> 03/12/); nothing is added when deleting */
export function formatTyped(text: string, before: string): string {
  const t = text.replace(/[^\d/.\-\s]/g, '')
  if (t.length < before.length || !/^[\d/]*$/.test(t)) return t
  if (/^\d{5,8}$/.test(t)) return `${t.slice(0, 2)}/${t.slice(2, 4)}/${t.slice(4)}`
  if (/^\d{2}$/.test(t) || /^\d{1,2}\/\d{2}$/.test(t)) return `${t}/`
  return t
    .replace(/^(\d{2})(\d)/, '$1/$2')
    .replace(/^(\d{1,2}\/\d{2})(\d)/, '$1/$2')
    .replace(/\/{2,}/g, '/')
    .slice(0, 10)
}

/**
 * Typed text -> yyyy-mm-dd, day first; also a pasted yyyy-mm-dd. '' when it is not a real date yet.
 * A two-digit year counts only when the field is left (`done`): 3/12/26 = 2026.
 */
export function textToDate(text: string, done = false): string {
  const t = text.trim()
  let y: number, m: number, d: number
  const isoM = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (isoM) [y, m, d] = [Number(isoM[1]), Number(isoM[2]), Number(isoM[3])]
  else {
    const p = t.match(/^(\d{1,2})[/.\-\s]+(\d{1,2})[/.\-\s]+(\d{4}|\d{2})$/)
    if (!p || (p[3].length === 2 && !done)) return ''
    ;[d, m, y] = [Number(p[1]), Number(p[2]), Number(p[3])]
    if (p[3].length === 2) y += 2000
  }
  const date = new Date(y, m - 1, d)
  if (y < 1000 || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d)
    return ''
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
