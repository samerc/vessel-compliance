/**
 * Dates inside a stored text (activity, notifications): 2027-06-06 is shown as 06/06/2027.
 * The date in a file name (BARON - COR - 2026-12-23.pdf) stays as the file is called.
 */
export function displayDates(text: string): string
export function displayDates(text: string | null | undefined): string | null | undefined
export function displayDates(text: string | null | undefined): string | null | undefined {
  if (!text) return text
  return text.replace(
    /(?<![\w./\\-])(\d{4})-(\d{2})-(\d{2})(?:[T ]00:00(?::00(?:\.\d+)?)?Z?)?(?![\w-]|:\d)(?!\s*(?:earlier\s*)?(?:\(\d+\)\s*)?\.[a-z]{3,4}\b)/gi,
    '$3/$2/$1'
  )
}
