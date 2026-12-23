/** IMO and registry numbers: the check-digit test and how documents print a vessel's number. */

/** A real IMO number: 7 digits, the 7th is the check digit of the first six (weights 7..2) */
export function isValidImo(imo: string | null | undefined): boolean {
  const d = String(imo ?? '')
    .replace(/^\s*IMO\s*/i, '')
    .trim()
  if (!/^\d{7}$/.test(d)) return false
  let sum = 0
  for (let i = 0; i < 6; i++) sum += Number(d[i]) * (7 - i)
  return sum % 10 === Number(d[6])
}

/** Warning for a typed IMO ('' when it is empty or valid) */
export function imoWarning(imo: string | null | undefined): string {
  const t = String(imo ?? '').trim()
  if (!t || isValidImo(t)) return ''
  if (!/^\d{7}$/.test(t))
    return 'An IMO number has 7 digits. A registry / official number goes in Registry No.'
  return 'This IMO number fails the check digit: please check it.'
}

/**
 * The number a document prints for a vessel: its IMO, else its registry number.
 * `label` follows (IMO Number / Registry No.); `text` is the value for a column headed "IMO".
 */
export function vesselNumber(
  imo: string | null | undefined,
  registry: string | null | undefined,
  imoLabel = 'IMO Number',
  regLabel = 'Registry No.'
): { label: string; value: string; text: string } {
  const i = String(imo ?? '').trim()
  const r = String(registry ?? '').trim()
  if (i || !r) return { label: imoLabel, value: i, text: i }
  return { label: regLabel, value: r, text: `Reg. ${r}` }
}

/** An IMO as stored: without a typed "IMO" / "IMO No." and spaces inside the 7 digits */
export function normalizeImo(imo: string | null | undefined): string {
  const t = String(imo ?? '')
    .replace(/^\s*IMO\b\s*(?:No\b|Number\b)?[\s.:#-]*/i, '')
    .trim()
  const digits = t.replace(/\s+/g, '')
  return /^\d{7}$/.test(digits) ? digits : t
}

/** Why typed vessel particulars cannot be saved ('' = fine); empty fields are allowed */
export function particularsProblem(v: {
  built?: string
  rebuilt?: string
  grossTonnage?: string
}): string {
  const maxYear = new Date().getFullYear() + 5
  for (const [label, text] of [
    ['built', v.built],
    ['rebuilt', v.rebuilt]
  ] as const) {
    const y = Number(text)
    if (text && !(Number.isInteger(y) && y >= 1900 && y <= maxYear))
      return `Check the ${label} year: ${text}`
  }
  if (v.built && v.rebuilt && Number(v.rebuilt) < Number(v.built))
    return 'The rebuilt year is before the built year'
  if (v.grossTonnage && !(Number(v.grossTonnage) > 0))
    return `Check the gross tonnage: ${v.grossTonnage}`
  return ''
}

/** A document date typed with a wrong year (0202, 20027) is refused */
export function assertDocumentDate(date: string | null | undefined): void {
  if (!date) return
  const y = Number(String(date).match(/^(\d+)-/)?.[1])
  if (!(y >= 1950 && y <= 2100)) throw new Error(`Check the year of the date: ${date}`)
}
