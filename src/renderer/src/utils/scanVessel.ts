import type { ClassificationSociety, FlagState, Vessel } from '../../../shared/types'
import type { ScanPageReading } from '../../../shared/scanReading'
import type { ScannedAssured, ScannedVessel } from '../../../shared/scanVessel'
import type { ParticularsLists, VesselParticulars } from '../../../shared/vesselParticulars'
import { sameRole } from '../../../shared/assuredAddress'
import { sameCompany } from '../../../shared/scanPolicies'
import { asArray } from './ipc'
import { matchFlag, matchType, norm } from './parseVesselText'
import {
  addressChoices,
  newAssuredDraft,
  withCompany,
  type AssuredDraft,
  type AssuredLists
} from './assuredDraft'

// What a scan says about its vessel, in the words of the app's lists, and what the vessel's
// record still lacks of it.

type Particulars = Partial<VesselParticulars>

export async function loadParticularsLists(): Promise<ParticularsLists> {
  const [flags, types, societies] = await Promise.all([
    window.api.getFlagStates(),
    window.api.getVesselTypes(),
    window.api.getClassificationSocieties()
  ])
  return { flags: asArray(flags), types: asArray(types), societies: asArray(societies) }
}

/** "Bulgarian Register of Shipping (BRS)": by its name, else by its letters */
function societyOf(
  text: string,
  societies: ClassificationSociety[]
): ClassificationSociety | undefined {
  const t = ` ${norm(text)} `
  const words = text.toUpperCase().split(/[^A-Z0-9]+/)
  return (
    societies
      .filter((s) => norm(s.name).length >= 4 && t.includes(` ${norm(s.name)} `))
      .sort((a, b) => b.name.length - a.name.length)[0] ||
    societies.find((s) => s.abbreviation && words.includes(s.abbreviation.toUpperCase()))
  )
}

/** The scan's particulars for a vessel form; what is in no list is kept as printed */
export function particularsOf(scan: ScannedVessel, lists: ParticularsLists): Particulars {
  const classes = scan.classText
    .split(/\s*\/\s*|(?<=\))\s*(?:and|&|,)\s+/i)
    .filter(Boolean)
    .map((c) => societyOf(c, lists.societies)?.name || c)
  const all: Particulars = {
    name: scan.name,
    imoNumber: scan.imo,
    registryNumber: scan.imo ? '' : scan.registryNumber,
    builtYear: scan.builtYear,
    rebuiltYear: scan.rebuiltYear,
    grossTonnage: scan.grossTonnage,
    callSign: scan.callSign,
    flag: (scan.flag && matchFlag(scan.flag, lists.flags)?.name) || scan.flag,
    vesselType: (scan.type && matchType(scan.type, lists.types)?.name) || scan.type,
    classification: [...new Set(classes)].join(' / ')
  }
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v))
}

/** "Example Shipping S.A., Panama": the country behind the name belongs to the address */
export function splitPlace(name: string, flags: FlagState[]): { name: string; place: string } {
  const m = /^(.{4,}?)(?:\s*,\s*|\s+[-–—~]\s+)([^,]{3,40})$/.exec(name)
  const place = m && norm(m[2]).replace(/^republic of (?:the )?/, '')
  return m && flags.some((f) => norm(f.name) === place)
    ? { name: m[1], place: m[2] }
    : { name, place: '' }
}

export const letters = (s: string): string => norm(s).replace(/ /g, '')

/** The assureds as cards of the form: a company that is in the Directory is that company */
export function assuredDraftsOf(
  found: ScannedAssured[],
  lists: AssuredLists,
  flags: FlagState[],
  /** The user may add addresses: without it the field is hidden, and saving would be refused */
  canAddress: boolean
): AssuredDraft[] {
  const out: AssuredDraft[] = []
  for (const a of found) {
    // The Directory may hold it with the place in its name
    const whole = lists.entities.filter((e) => letters(e.name) === letters(a.name))
    const { name, place } = whole.length ? { name: a.name, place: '' } : splitPlace(a.name, flags)
    const known = whole.length
      ? whole
      : lists.entities.filter((e) => letters(e.name) === letters(name))
    const draft: AssuredDraft = {
      ...newAssuredDraft(),
      role: lists.roles.find((r) => sameRole(r.name, a.role))?.name || a.role,
      addressText: canAddress ? a.address || place : ''
    }
    const d = withCompany(
      draft,
      name,
      lists,
      out,
      known.length === 1 ? { entityId: known[0].id } : undefined
    )
    // The address read is for a company without one
    out.push(
      addressChoices(d, undefined, lists).typing ? d : { ...d, addressText: '', addressLabel: '' }
    )
  }
  return out
}

/** The page to look at beside the form: the vessel's line, else a blue card */
export function vesselPageOf(pages: ScanPageReading[]): number {
  const line = pages.findIndex((p) => p.texts.some((t) => /^\W{0,3}INSURED\s+VESSEL/m.test(t)))
  const card = pages.findIndex((p) => p.texts.some((t) => /NAME\s+OF\s+SHIP/i.test(t)))
  return Math.max(0, line >= 0 ? line : card)
}

/** A vessel's record against which a scan is held */
export interface VesselRecord {
  vessel: Vessel
  now: VesselParticulars
  hasAssureds: boolean
  assuredNames: string[]
  lists: ParticularsLists
}

export async function loadVesselRecord(vesselId: string): Promise<VesselRecord | null> {
  const [vessels, links, assureds, lists] = await Promise.all([
    window.api.getVessels([vesselId]),
    window.api.getVesselClassifications(vesselId),
    window.api.getVesselAssureds(vesselId),
    loadParticularsLists()
  ])
  const vessel = asArray<Vessel>(vessels).find((v) => v.id === vesselId)
  // A list that did not load must not look like an empty one
  if (!vessel || !Array.isArray(links) || !Array.isArray(assureds)) return null
  const classes = links.flatMap((l) => {
    const s = lists.societies.find((x) => x.id === l.classificationSocietyId)
    return s && s.abbreviation !== 'TBA' ? [s.name] : []
  })
  return {
    vessel,
    lists,
    hasAssureds: assureds.length > 0,
    assuredNames: assureds.map((a) => a.entityName || ''),
    now: {
      name: vessel.name,
      imoNumber: vessel.imoNumber || '',
      registryNumber: vessel.registryNumber || '',
      builtYear: String(vessel.builtYear || ''),
      rebuiltYear: String(vessel.rebuiltYear || ''),
      grossTonnage: String(Number(vessel.grossTonnage) || ''),
      callSign: vessel.callSign || '',
      flag: lists.flags.find((f) => f.id === vessel.flagStateId)?.name || '',
      vesselType:
        lists.types.find((t) => t.id === vessel.vesselTypeId)?.name || vessel.vesselType || '',
      classification: classes.join(' / ')
    }
  }
}

/** Assureds on the scan that the vessel does not have: said only, an older policy may name a
 *  former owner */
export const assuredsNotOn = (record: VesselRecord, scan: ScannedVessel): ScannedAssured[] =>
  record.hasAssureds
    ? scan.assureds.filter((a) => {
        const names = [a.name, splitPlace(a.name, record.lists.flags).name]
        return !record.assuredNames.some((n) =>
          names.some((x) => letters(x) === letters(n) || sameCompany(x, n))
        )
      })
    : []

export const PARTICULAR_LABELS: Record<keyof VesselParticulars, string> = {
  name: 'Name',
  imoNumber: 'IMO number',
  registryNumber: 'Registry No.',
  builtYear: 'Built year',
  rebuiltYear: 'Rebuilt year',
  grossTonnage: 'Gross tonnage',
  callSign: 'Call sign',
  flag: 'Flag',
  vesselType: 'Vessel type',
  classification: 'Classification'
}

/** Whether the record lacks something the pages may say (they are then read with more care) */
export const lacksDetails = (r: VesselRecord): boolean =>
  !r.now.callSign ||
  !r.now.grossTonnage ||
  !r.now.builtYear ||
  !r.now.flag ||
  !r.now.vesselType ||
  !r.now.classification ||
  !(r.now.imoNumber || r.now.registryNumber)

/** What the scan adds to the record's empty fields, and where the two differ */
export function compareWithScan(
  record: VesselRecord,
  scan: ScannedVessel
): { fill: Particulars; different: { label: string; scan: string; now: string }[] } {
  const { now, lists } = record
  const read = particularsOf(scan, lists)
  const same = (a: string, b: string): boolean => letters(a) === letters(b)
  const inList: Partial<Record<keyof VesselParticulars, boolean>> = {
    flag: lists.flags.some((f) => f.name === read.flag),
    vesselType: lists.types.some((t) => t.name === read.vesselType),
    classification: (read.classification || '')
      .split(' / ')
      .every((c) => lists.societies.some((s) => s.name === c))
  }
  const fill: Particulars = {}
  const different: { label: string; scan: string; now: string }[] = []
  for (const [key, value] of Object.entries(read) as [keyof VesselParticulars, string][]) {
    if (key === 'name' || inList[key] === false) continue
    if (!now[key]) {
      // A registry number stands in for a missing IMO number only
      if (key !== 'registryNumber' || !now.imoNumber) fill[key] = value
      continue
    }
    // The type is often worded in another way, another IMO number has its own warning
    if (key === 'vesselType' || key === 'imoNumber' || key === 'registryNumber') continue
    if (key === 'grossTonnage' && Math.abs(Number(now[key]) - Number(value)) < 1) continue
    if (
      key === 'classification' &&
      value.split(' / ').some((c) => now[key].split(' / ').some((n) => same(c, n)))
    )
      continue
    if (!same(now[key], value))
      different.push({ label: PARTICULAR_LABELS[key], scan: value, now: now[key] })
  }
  return { fill, different }
}
