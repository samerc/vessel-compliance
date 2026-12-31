// Putting back a cancelled policy, a sale recorded by mistake or a deleted policy (user
// 2026-12-29). A cancellation that was sent is not undone: it stays, and an endorsement puts the
// policy back in force.

/** Policy record on the vessel, a policy made in the app, or a logged action (a sale) */
export interface UndoTarget {
  recordId?: string
  docId?: string
  logId?: string
}

export interface UndoPolicy {
  /** Record id, else the policy's own id */
  key: string
  recordId: string | null
  docId: string | null
  label: string
  typeCode: string | null
  cancelledOn: string | null
  /** Its cancellation endorsement is signed: it was sent for sure */
  signed: boolean
}

export interface UndoPreview {
  vesselId: string
  vesselName: string
  kind: 'cancel' | 'sale'
  /** Who did it and when, '' = before the app kept it */
  by: string
  on: string
  /** An administrator, or who did it */
  allowed: boolean
  policies: UndoPolicy[]
  /** What goes back */
  lines: string[]
  /** What was changed since, and stays */
  kept: string[]
}

export interface UndoResult {
  vesselId: string
  /** Those whose cancellation was sent: their endorsement is written next */
  reinstate: {
    recordId: string
    date: string
    credit: { amount: number; commission: number | null } | null
  }[]
  /** Word files of the endorsement taken away that could not be deleted (open in Word) */
  filesLeft?: string[]
}

export interface DeletedPolicy {
  id: string
  label: string
  by: string
  /** yyyy-mm-dd */
  on: string
  period: string
}

export const isCancellation = (subject: string | null | undefined): boolean =>
  /cancel/i.test(subject || '')
export const isReinstatement = (subject: string | null | undefined): boolean =>
  /reinstat/i.test(subject || '')

/** The last of its cancellation endorsements that no reinstatement followed */
export function openCancellation<T extends { number: string | number; subject: string }>(
  list: T[]
): T | null {
  const n = (e: T): number => parseInt(String(e.number).replace(/^\D+/, ''), 10) || 0
  const last = (is: (s: string) => boolean): T | null =>
    list.filter((e) => is(e.subject)).sort((a, b) => n(b) - n(a))[0] || null
  const c = last(isCancellation)
  const r = last(isReinstatement)
  return c && (!r || n(r) < n(c)) ? c : null
}
