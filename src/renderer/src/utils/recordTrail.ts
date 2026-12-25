import { useSyncExternalStore } from 'react'

// The list a record was opened from, so its page can go to the previous and next one without
// going back to the list. Module level, like useUnsavedGuard: the lists and the record pages are
// never on screen together.

export type VesselTab =
  'documents' | 'assureds' | 'surveys' | 'policies' | 'payments' | 'timeline' | 'quotations'

export interface TrailItem {
  type: 'vessel' | 'quotation' | 'policy'
  id: string
  /** The policy record to show on the vessel page */
  recordId?: string
  /** The tab of the vessel page; without it the tab open now is kept */
  section?: VesselTab
}

interface Trail {
  items: TrailItem[]
  index: number
  /** Where it was before the last step: the page still shows that one until the next is read */
  from: number
  /** The page of the list, for the Back button of the vessel page */
  back?: string
  /** Only the rows of the list's page */
  partial: boolean
}

let trail: Trail | null = null
const listeners = new Set<() => void>()
const put = (t: Trail | null): void => {
  trail = t
  listeners.forEach((f) => f())
}

const keyOf = (i: TrailItem): string => `${i.type}:${i.id}:${i.recordId || ''}`

/** Called when a row of a list is opened: the list as shown, and the row */
export function startTrail(
  items: TrailItem[],
  opened: TrailItem,
  { back, partial = false }: { back?: string; partial?: boolean } = {}
): void {
  const seen = new Set<string>()
  const list = items.filter((i) => {
    const k = keyOf(i)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const index = list.findIndex((i) => keyOf(i) === keyOf(opened))
  put(index < 0 ? null : { items: list, index, from: index, back, partial })
}

/** A record opened from anywhere else (search, Recent, a link) has no list behind it */
export const clearTrail = (): void => put(null)

/** Moves to an entry and returns it; called by the app once leaving the page is allowed */
export function moveTrail(index: number): (TrailItem & { back?: string }) | null {
  const item = trail?.items[index]
  if (!trail || !item) return null
  put({ ...trail, index, from: trail.index })
  return { ...item, back: trail.back }
}

/** The list behind the record on screen, null when it was not opened from one */
export function useTrail(type: TrailItem['type'], id: string): Trail | null {
  const t = useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => trail
  )
  if (!t || t.items.length < 2) return null
  const is = (i: TrailItem): boolean => i.type === type && i.id === id
  return is(t.items[t.index]) || is(t.items[t.from]) ? t : null
}
