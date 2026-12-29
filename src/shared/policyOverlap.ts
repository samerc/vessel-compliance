// Two policies of one type on a vessel for the same days (user 2026-12-29). Only said, never
// refused: a Section 2 war policy stands next to its primary one.

export interface CoverPeriod {
  /** yyyy-mm-dd, '' = not known */
  from: string
  to: string
}
export interface CoverRow extends CoverPeriod {
  id: string
  typeId: string
  number: string
  status: string
}

/** One starting the day the other ends is a renewal. A date not known has no limit */
export const periodsOverlap = (a: CoverPeriod, b: CoverPeriod): boolean =>
  (!a.from || !b.to || a.from < b.to) && (!b.from || !a.to || b.from < a.to)

export const overlapping = (
  rows: CoverRow[],
  cover: CoverPeriod & { typeId: string; exceptId?: string | null }
): CoverRow[] =>
  rows.filter(
    (r) =>
      r.status === 'active' &&
      r.typeId === cover.typeId &&
      r.id !== cover.exceptId &&
      periodsOverlap(r, cover)
  )
