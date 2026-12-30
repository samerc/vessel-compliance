// What the user typed in a long form, kept on this PC so that closing it loses nothing. Per user
// and record; forgotten when the form is saved, started again, or after 30 days.

const PREFIX = 'vc-kept:'
const MAX_AGE = 30 * 86400_000

export interface Kept<T> {
  at: number
  value: T
}

/** Private: the user's id is part of the key (PCs and remote desktops are shared) */
export const keptKey = (form: string, userId: string | undefined, record: string): string =>
  `${PREFIX}${form}:${userId || '-'}:${record}`

export function readKept<T>(key: string): Kept<T> | null {
  try {
    const kept = JSON.parse(localStorage.getItem(key) || 'null') as Kept<T> | null
    if (!kept?.at) return null
    if (Date.now() - kept.at < MAX_AGE) return kept
    localStorage.removeItem(key)
  } catch {
    /* unreadable: nothing kept */
  }
  return null
}

export function keepWork<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), value }))
  } catch {
    /* storage full or off: the form still works */
  }
}

export function forgetWork(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* nothing kept */
  }
}
