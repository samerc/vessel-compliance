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
