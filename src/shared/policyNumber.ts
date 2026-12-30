/**
 * The code after the type letter in a policy number (P 2620 0001): a pattern in Policy
 * Settings (app_settings `policy_number_code`) where {YY} is the year's last two digits.
 * Always 4 digits: the serial is read from the 6th character on (adapter) and the survey
 * warranty reference strips letter + 4 digits (WarrantyManager).
 */
export const POLICY_NUMBER_CODE_KEY = 'policy_number_code'
export const DEFAULT_POLICY_NUMBER_CODE = '{YY}20'

export function policyNumberCode(
  pattern: string | null | undefined,
  year: number | string
): string {
  const p = (pattern || '').trim()
  const yy = String(year).slice(-2)
  const code = (p || DEFAULT_POLICY_NUMBER_CODE).replace(/\{YY\}/gi, yy)
  return /^\d{4}$/.test(code) ? code : DEFAULT_POLICY_NUMBER_CODE.replace('{YY}', yy)
}

/** Why a pattern cannot be used ('' = fine) */
export function policyNumberCodeError(pattern: string): string {
  const code = pattern.trim().replace(/\{YY\}/gi, '26')
  if (!pattern.trim()) return 'Enter a code'
  if (!/^\d{4}$/.test(code)) return 'The code must be 4 digits ({YY} counts as 2)'
  return ''
}

/** P 26 21 0232 -> its 4-digit code and its serial; null = not a policy number */
export function parsePolicyNumber(
  n: unknown
): { letter: string; code: string; serial: number } | null {
  const m = /^([A-Z])(\d{4})(\d{4})(?!\d)/i.exec(String(n ?? '').trim())
  return m && { letter: m[1].toUpperCase(), code: m[2], serial: Number(m[3]) }
}

/**
 * The next serial: every cover shares one, and it runs on from one year to the next (2520 0500 ->
 * 2620 0501). Only the last two digits of the code start it again: they went from 20 to 21 after
 * 9999. A serial of `used` (numbers in the app that the register lacks) is passed over.
 */
export function nextPolicySerial(numbers: unknown[], used: unknown[], code: string): number {
  const serials = (list: unknown[]): number[] =>
    list.flatMap((n) => {
      const p = parsePolicyNumber(n)
      return p && p.code.slice(2) === code.slice(2) ? [p.serial] : []
    })
  const taken = new Set(serials(used))
  let next = serials(numbers).reduce((a, b) => Math.max(a, b), 0) + 1
  while (taken.has(next)) next++
  if (next > 9999)
    throw new Error(
      `The numbers of code ${code} are used up: change the code in Policy Settings, Policy Numbers`
    )
  return next
}

/** What the number window shows before a number is taken */
export interface PolicyNumberOptions {
  /** A register is set in Policy Settings */
  register: boolean
  /** The number typed on the vessel's record of this policy */
  typed: string | null
}

/** What the app found in the register (Policy Settings, Check) */
export interface PolicyRegisterCheck {
  sheet: string
  last: string
  next: string
  /** Column titles the app fills */
  fills: string[]
  /** Titles it does not know: left empty */
  leaves: string[]
}
