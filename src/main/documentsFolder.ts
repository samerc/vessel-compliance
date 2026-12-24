import { existsSync, mkdirSync, readdirSync } from 'fs'
import { basename, dirname, join, normalize } from 'path'
import type { DocFilingPlace } from '../shared/types'
import { PDF_FOLDER } from './policyFolder'

/**
 * Where a vessel's documents go: {vessel}\{year}\Documents, the year being the one its active
 * policy started in (user 2026-12-24), not the calendar's. The folder kept for the vessel is a
 * full path; only its year changes when the policy does.
 */

/** Within this many days of a renewal the user says which policy a document is for */
export const RENEWAL_DAYS = 60

/** 2026, 2026-2 and as written by hand: "2026 -2", "2026 - 2" */
const YEAR_RE = /^((?:19|20)\d\d)(?:\s*-\s*\d+)?$/
const DOCUMENTS_RE = /^documents?$/i

/** An active policy of the vessel; dates yyyy-mm-dd */
export interface Cover {
  typeId: string
  start: string | null
  end: string | null
}

const yearOf = (iso: string): number => Number(iso.slice(0, 4))
const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The year documents go to, and the one of a renewal that is near when it is another year */
export function documentYears(
  covers: Cover[],
  today: string
): { year: number; renewal: { year: number; date: string } | null; inForce: boolean } {
  const dated = covers.flatMap((c) =>
    c.end
      ? [
          {
            typeId: c.typeId,
            end: c.end,
            start: c.start || `${yearOf(c.end) - 1}${c.end.slice(4)}`
          }
        ]
      : []
  )
  const inForce = dated.filter((c) => c.start <= today && c.end >= today)
  const newest = inForce.map((c) => c.start).sort()
  const year = newest.length ? yearOf(newest[newest.length - 1]) : yearOf(today)

  const limit = addDays(today, RENEWAL_DAYS)
  const near = [
    // Renewed already: the next policy is on the vessel
    ...dated
      .filter((c) => c.start > today && c.start <= limit)
      .map((c) => ({ year: yearOf(c.start), date: c.start })),
    ...inForce
      .filter(
        (c) => c.end <= limit && !dated.some((o) => o.typeId === c.typeId && o.start > c.start)
      )
      // To 31 Dec: the next one starts on 1 Jan
      .map((c) => ({
        year: yearOf(c.start.slice(5) === c.end.slice(5) ? c.end : addDays(c.end, 1)),
        date: c.end
      }))
  ]
    .filter((r) => r.year > year)
    .sort((a, b) => a.date.localeCompare(b.date))
  return { year, renewal: near[0] || null, inForce: inForce.length > 0 }
}

const clean = (dir: string): string => {
  const d = normalize(dir)
  return dirname(d) === d ? d : d.replace(/[\\/]+$/, '')
}

/** The year folder in a path: what is above it, its year, what is below it */
function splitYear(dir: string): { base: string; year: number; below: string[] } | null {
  const below: string[] = []
  for (let d = clean(dir); dirname(d) !== d; d = dirname(d)) {
    const m = YEAR_RE.exec(basename(d))
    if (m) {
      let base = dirname(d)
      while (YEAR_RE.test(basename(base))) base = dirname(base) // 2026\2026 -2
      return { base, year: Number(m[1]), below }
    }
    below.unshift(basename(d))
  }
  return null
}

const inYear = (vesselFolder: string, year: number, local: (p: string) => string): string => {
  const dir = join(vesselFolder, String(year))
  const single = join(dir, 'Document')
  return !existsSync(local(join(dir, 'Documents'))) && existsSync(local(single))
    ? single
    : join(dir, 'Documents')
}

const hasYearFolders = (dir: string): boolean => {
  try {
    return readdirSync(dir, { withFileTypes: true }).some(
      (e) => e.isDirectory() && YEAR_RE.test(e.name)
    )
  } catch {
    return false
  }
}

/** Does the vessel's folder have one for this year: 2026, 2026-2 or "2026 -2"? */
export function hasYearFolder(vesselFolder: string, year: number): boolean {
  try {
    return readdirSync(vesselFolder, { withFileTypes: true }).some(
      (e) => e.isDirectory() && Number(YEAR_RE.exec(e.name)?.[1]) === year
    )
  } catch {
    return false
  }
}

/**
 * In December a year's first folder is not made without asking (user 2026-12-24): the years to
 * choose from, null = no question (another month, the year has a folder, or the vessel's folder
 * cannot be reached)
 */
export function yearsToAsk(vesselFolder: string, year: number, today: string): number[] | null {
  if (today.slice(5, 7) !== '12') return null
  if (!existsSync(vesselFolder) || hasYearFolder(vesselFolder, year)) return null
  const now = yearOf(today)
  return [...new Set([now, now + 1, year])].sort((a, b) => a - b)
}

/** The vessel's documents folder for a year; a folder without a year is the same every year */
export function documentsFolderFor(
  kept: string,
  year: number,
  local: (p: string) => string = (p) => p
): string {
  const at = splitYear(kept)
  if (at) return at.year === year ? clean(kept) : join(at.base, String(year), ...at.below)
  return !DOCUMENTS_RE.test(basename(clean(kept))) && hasYearFolders(local(kept))
    ? inYear(clean(kept), year, local)
    : clean(kept)
}

/**
 * A folder the user picks: a year folder's own Documents (or any folder in it) as it is, the
 * vessel's folder or a year folder = its Documents
 */
export function pickedDocumentsFolder(
  picked: string,
  year: number,
  local: (p: string) => string = (p) => p
): { folder: string; followsYear: boolean } {
  const dir = clean(picked)
  const at = splitYear(dir)
  if (at)
    return {
      folder: at.below.length ? dir : join(dir, 'Documents'),
      followsYear: false
    }
  if (DOCUMENTS_RE.test(basename(dir))) return { folder: dir, followsYear: false }
  return { folder: inYear(dir, year, local), followsYear: true }
}

const dmy = (iso: string): string => iso.split('-').reverse().join('/')

/** Where documents go today, and the question to ask first: a renewal is near, or it is December
 *  and the year has no folder yet */
export function documentsPlaceFor(
  kept: string,
  covers: Cover[],
  today: string,
  local: (p: string) => string = (p) => p
): DocFilingPlace {
  const { year, renewal, inForce } = documentYears(covers, today)
  const at = (y: number): string => documentsFolderFor(kept, y, local)
  const folder = at(year)
  if (renewal && at(renewal.year) !== folder)
    return {
      folder,
      choice: {
        note: `The policy ${inForce ? 'renews' : 'starts'} on ${dmy(renewal.date)}.`,
        options: [
          { label: inForce ? 'The current policy' : String(year), folder },
          { label: 'The new policy', folder: at(renewal.year) }
        ]
      }
    }
  const vesselFolder = vesselFolderOf(folder)
  const years = vesselFolder ? yearsToAsk(local(vesselFolder), year, today) : null
  if (!years) return { folder, choice: null }
  // No policy yet and next year's folder is there already: that is the one
  const next = yearOf(today) + 1
  if (!inForce && hasYearFolder(local(vesselFolder), next))
    return { folder: at(next), choice: null }
  return {
    folder,
    choice: {
      note: `There is no ${year} folder yet.`,
      options: years.map((y) => ({ label: String(y), folder: at(y) }))
    }
  }
}

/** Makes a year's documents folder; what is above the year must be there (share offline, moved) */
export function ensureDocumentsFolder(dir: string): void {
  if (existsSync(dir)) return
  const at = splitYear(dir)
  if (!at || !existsSync(at.base)) throw new Error(`The folder ${at?.base || dir} was not found`)
  mkdirSync(dir, { recursive: true })
}

/** Is the file in this documents folder, of any year? */
export function inDocumentsOfAnyYear(file: string, documentsFolder: string): boolean {
  const docs = splitYear(documentsFolder)
  const at = splitYear(dirname(file))
  const low = (s: string): string => s.toLowerCase()
  return (
    !!docs &&
    !!at &&
    docs.below.length > 0 &&
    low(at.base) === low(docs.base) &&
    docs.below.every((part, i) => low(at.below[i] || '') === low(part))
  )
}

/** The vessel's folder, when a year folder of it (or its PDF folder) was picked for the policies */
export function policyBaseFolder(dir: string): string {
  let d = clean(dir)
  if (basename(d).toLowerCase() === PDF_FOLDER.toLowerCase() && YEAR_RE.test(basename(dirname(d))))
    d = dirname(d)
  while (YEAR_RE.test(basename(d))) d = dirname(d)
  return d
}

/** The folder above the year of a documents folder ('' = none) */
export const vesselFolderOf = (documentsFolder: string): string =>
  splitYear(documentsFolder)?.base || ''
