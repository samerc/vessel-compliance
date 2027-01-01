import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, extname, join, normalize } from 'path'

/**
 * Policy folders: the converter asks for a vessel's folder and the policy's exports are saved in
 * one folder per year inside it ({base}\2026), shared by all its policies of that year (user
 * 2026-12-29). Files are never overwritten: an existing name gets " (2)".
 */

/** The office keeps a policy's PDFs in this folder of its year folder, next to the Word files */
export const PDF_FOLDER = 'PDF'

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

const YEAR_RE = /^((?:19|20)\d\d)(?:\s*-\s*\d+)?$/

/** The year folders in a folder; none when it cannot be read */
function yearNames(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && YEAR_RE.test(e.name))
      .map((e) => e.name)
  } catch {
    return []
  }
}

/**
 * Some clients are filed by year first: {client}\2026\{vessel} (user 2027-01-01). What is above
 * and below the year then; null = the usual {vessel}\2026, also when a vessel's folder in a year
 * folder has year folders of its own.
 */
function yearFirst(vesselFolder: string): { above: string; below: string } | null {
  let below = ''
  for (let d = normalize(vesselFolder); dirname(d) !== d; d = dirname(d)) {
    if (YEAR_RE.test(basename(d)))
      return below && yearNames(vesselFolder).length === 0 ? { above: dirname(d), below } : null
    below = join(basename(d), below)
  }
  return null
}

/** The vessel's folder for a year, whether it is there or not */
export function yearFolderIn(vesselFolder: string, year: number): string {
  const first = yearFirst(vesselFolder)
  return first ? join(first.above, String(year), first.below) : join(vesselFolder, String(year))
}

/** The vessel's year folders that are there, the newest first */
export function yearFoldersOf(vesselFolder: string): { name: string; year: number; dir: string }[] {
  const first = yearFirst(vesselFolder)
  return yearNames(first ? first.above : vesselFolder)
    .map((name) => ({
      name,
      year: Number(YEAR_RE.exec(name)![1]),
      dir: first ? join(first.above, name, first.below) : join(vesselFolder, name)
    }))
    .filter((y) => !first || isDir(y.dir))
    .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))
}

/** The year folder exports would go to */
export function findYearFolder(base: string, year: number): { folder: string; exists: boolean } {
  if (!isDir(base)) throw new Error(`The folder ${base} was not found`)
  const folder = yearFolderIn(base, year)
  if (existsSync(folder) && !isDir(folder)) throw new Error(`${folder} is a file, not a folder`)
  return { folder, exists: existsSync(folder) }
}

/** Finds the year folder and creates it when it is new */
export function prepareYearFolder(base: string, year: number): string {
  const { folder, exists } = findYearFolder(base, year)
  if (!exists) mkdirSync(folder, { recursive: true })
  return folder
}

/** Where an export goes: a PDF into the PDF folder of the policy's folder, the rest next to it */
export function exportFolderFor(folder: string, fileName: string): string {
  if (extname(fileName).toLowerCase() !== '.pdf') return folder
  if (basename(folder).toLowerCase() === PDF_FOLDER.toLowerCase()) return folder
  const pdfs = join(folder, PDF_FOLDER)
  mkdirSync(pdfs, { recursive: true })
  return pdfs
}

/** Writes the file into the folder without asking; an existing name gets " (2)", " (3)"... */
export function writeIntoFolder(folder: string, fileName: string, data: Uint8Array): string {
  const name = basename(fileName).replace(/[<>:"/\\|?*]/g, '_')
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let target = join(folder, name)
  for (let n = 2; existsSync(target); n++) target = join(folder, `${stem} (${n})${ext}`)
  writeFileSync(target, Buffer.from(data))
  return target
}
