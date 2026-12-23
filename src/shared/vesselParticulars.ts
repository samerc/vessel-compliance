import type { ClassificationSociety, FlagState, VesselType } from './types'
import { particularsProblem } from './vesselNumbers'

/** Vessel particulars as typed in a form: flag, type and class are texts picked from the lists */
export const EMPTY_VESSEL_PARTICULARS = {
  name: '',
  imoNumber: '',
  registryNumber: '',
  builtYear: '',
  rebuiltYear: '',
  grossTonnage: '',
  flag: '',
  vesselType: '',
  classification: '',
  callSign: ''
}
export type VesselParticulars = typeof EMPTY_VESSEL_PARTICULARS

export interface ParticularsLists {
  flags: FlagState[]
  types: VesselType[]
  societies: ClassificationSociety[]
}

const low = (s: string | null | undefined): string => String(s || '').toLowerCase()

/** Flags whose name or 3-letter code contains the typed text (all when nothing is typed) */
export function filterFlags(flags: FlagState[], typed: string): FlagState[] {
  const q = low(typed.trim())
  return flags.filter((f) => low(f.name).includes(q) || low(f.iso3Code).includes(q)).slice(0, 50)
}

/** Types whose short name or description ("BC" / "Bulk Carrier") contains the typed text */
export function filterTypes(types: VesselType[], typed: string): VesselType[] {
  const q = low(typed.trim())
  if (!q) return types
  return types.filter((t) => low(t.name).includes(q) || low(t.description).includes(q))
}

export function matchSocieties(
  q: string,
  societies: ClassificationSociety[]
): ClassificationSociety[] {
  const t = low(q.trim())
  if (!t) return societies
  const rank = (c: ClassificationSociety): number => {
    const abbr = low(c.abbreviation)
    const name = low(c.name)
    if (abbr === t) return 0
    if (abbr.startsWith(t)) return 1
    if (name.startsWith(t)) return 2
    if (name.includes(t) || abbr.includes(t)) return 3
    return -1
  }
  return societies
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.c)
}

/** The flag whose name or code is exactly the typed text */
export function flagByText(flags: FlagState[], typed: string): FlagState | undefined {
  const t = low(typed.trim())
  if (!t) return undefined
  return flags.find((f) => low(f.name) === t || low(f.iso3Code) === t || low(f.displayName) === t)
}

/**
 * The list entries behind the typed flag, type and class ("NK / INTLREG" = two societies).
 * `unmatched` holds the texts that are in no list: a vessel record links to the lists, so those
 * have to be corrected or cleared before saving.
 */
export function resolveParticulars(
  v: Pick<VesselParticulars, 'flag' | 'vesselType' | 'classification'>,
  lists: ParticularsLists
): {
  flagStateId?: string
  vesselTypeId?: string
  classificationSocietyIds: string[]
  unmatched: { flag?: string; vesselType?: string; classification?: string }
} {
  const unmatched: { flag?: string; vesselType?: string; classification?: string } = {}
  const flag = flagByText(lists.flags, v.flag)
  if (v.flag.trim() && !flag) unmatched.flag = v.flag.trim()
  const t = low(v.vesselType.trim())
  const type = t
    ? lists.types.find((x) => low(x.name) === t) ||
      lists.types.find((x) => low(x.description) === t)
    : undefined
  if (t && !type) unmatched.vesselType = v.vesselType.trim()

  const society = (text: string): ClassificationSociety | undefined => {
    const c = low(text.trim())
    return lists.societies.find((s) => low(s.name) === c || low(s.abbreviation) === c)
  }
  const ids: string[] = []
  const missing: string[] = []
  // The whole text first: a society's own name may hold a "&" or a comma
  const whole = v.classification.trim() ? society(v.classification) : undefined
  const parts = whole ? [v.classification] : v.classification.split(/\s*[/+&,]\s*/)
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    if (['tba', 'to be advised'].includes(low(part))) continue
    const hit = society(part)
    if (!hit) missing.push(part)
    else if (!ids.includes(hit.id)) ids.push(hit.id)
  }
  if (missing.length) unmatched.classification = missing.join(', ')
  return {
    flagStateId: flag?.id,
    vesselTypeId: type?.id,
    classificationSocietyIds: ids,
    unmatched
  }
}

/**
 * Why a new vessel cannot be saved, and which field is at fault (null = it can). The Add vessel
 * form and the API (main/api) both use this, so they refuse the same things.
 */
export function newVesselProblem(
  v: VesselParticulars,
  lists: ParticularsLists,
  fleetText: string,
  fleets: { id: string; name: string }[]
): { field: string; message: string } | null {
  if (!v.name.trim()) return { field: 'name', message: 'Enter the vessel name' }
  if (!v.imoNumber.trim() && !v.registryNumber.trim())
    return {
      field: 'imoNumber',
      message: 'Enter the IMO number or, for a vessel without one, its registry number'
    }
  const particulars = particularsProblem({
    built: v.builtYear,
    rebuilt: v.rebuiltYear,
    grossTonnage: v.grossTonnage
  })
  if (particulars) {
    const field = /rebuilt/.test(particulars)
      ? 'rebuiltYear'
      : /built/.test(particulars)
        ? 'builtYear'
        : 'grossTonnage'
    return { field, message: particulars }
  }
  const { unmatched } = resolveParticulars(v, lists)
  if (unmatched.flag)
    return { field: 'flag', message: `The flag "${unmatched.flag}" is not in the list` }
  if (unmatched.vesselType)
    return {
      field: 'vesselType',
      message: `The vessel type "${unmatched.vesselType}" is not in the list`
    }
  if (unmatched.classification)
    return {
      field: 'classification',
      message: `The class "${unmatched.classification}" is not in the list`
    }
  if (fleetText.trim() && !fleetByName(fleets, fleetText))
    return { field: 'fleet', message: `The fleet "${fleetText.trim()}" is not in the list` }
  return null
}

export function fleetByName<F extends { name: string }>(fleets: F[], text: string): F | undefined {
  const t = low(text.trim())
  return fleets.find((f) => low(f.name.trim()) === t)
}
