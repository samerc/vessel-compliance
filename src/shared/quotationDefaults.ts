// What a quotation gets by itself when a choice is made: used by the editor tabs and by the
// local API (main/api/quotations.ts), so a draft sent by Claude matches one made by hand.

import { isOffered } from './settingsItems'

// 1: [0]  2: [0,180]  3: [0,120,240]  4: [0,90,180,270]  12: [0,30,60,...]
const KNOWN_DAYS: Record<number, number[]> = {
  1: [0],
  2: [0, 180],
  3: [0, 120, 240],
  4: [0, 90, 180, 270],
  12: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
}

/** Days from inception of one instalment (0-based): the settings first, else the usual ones */
export function instalmentDay(
  count: number,
  index: number,
  settingsDefaults: Record<string, number[] | undefined>
): number {
  return settingsDefaults[String(count)]?.[index] ?? KNOWN_DAYS[count]?.[index] ?? 0
}

export interface NonRefundable {
  type: 'first_instalment' | 'percentage'
  percent: number | null
}

/** The non-refundable choice after the number of instalments is set; null = keep it */
export function nonRefundableAfter(
  current: string | null | undefined,
  count: number
): NonRefundable | null {
  const first: NonRefundable = { type: 'first_instalment', percent: null }
  const quarter: NonRefundable = { type: 'percentage', percent: 25 }
  if (!current) return count > 1 ? first : quarter
  if (current === 'percentage' && count > 1) return first
  if (current === 'first_instalment' && count <= 1) return quarter
  return null
}

interface DefaultItem {
  id: string
  defaultSelected?: boolean
  isHidden?: boolean | number | null
}

/** Settings items ticked by default (conditions, agreed value texts): hidden ones never */
export function defaultItems<T extends DefaultItem>(list: T[]): T[] {
  return list.filter((i) => i.defaultSelected && isOffered(i))
}

/** Exclusions linked in settings to the type of one of the vessels */
export function vesselTypeExclusions<
  T extends { id: string; vesselTypeIds?: string[]; isHidden?: boolean | number | null }
>(exclusions: T[], vesselTypeNames: string[], types: { id: string; name: string }[]): T[] {
  const names = new Set(vesselTypeNames.map((n) => n.toLowerCase()))
  const ids = new Set(types.filter((t) => names.has(t.name.toLowerCase())).map((t) => t.id))
  return exclusions.filter((e) => isOffered(e) && (e.vesselTypeIds || []).some((v) => ids.has(v)))
}

interface AmountDefinition {
  id: string
  text: string
  hasAmount?: boolean
  amountPlaceholder?: string
}

interface SelectedAmount {
  textOverride?: string
  amount?: number | null
  vesselAmounts?: Record<string, number> | null
}

/** True when the wording still holds the placeholder and no row has an amount for it. */
export function amountIsMissing(def: AmountDefinition, rows: SelectedAmount[]): boolean {
  if (!def.hasAmount || !def.amountPlaceholder || rows.length === 0) return false
  if (!rows.some((r) => (r.textOverride || def.text).includes(def.amountPlaceholder!))) return false
  return !rows.some(
    (r) => r.amount != null || (r.vesselAmounts && Object.keys(r.vesselAmounts).length > 0)
  )
}
